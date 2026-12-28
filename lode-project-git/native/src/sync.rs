use super::{check_oid, check_writable, utf8, Change, Commit, Repo, Result, Status};
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SyncTarget {
    branch: String,
    upstream: String,
    remote: String,
    remote_ref: String,
    tracking_ref: String,
    url: String,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Direction {
    PullOnly,
    PushOnly,
    TwoWay,
}

#[derive(Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(super) enum SyncOutcome {
    Complete {
        message: &'static str,
        remote_head: String,
        pushed: bool,
    },
    Skipped {
        message: String,
        changed_files: usize,
        remote_head: Option<String>,
    },
    Paused {
        message: &'static str,
        ahead: Option<u32>,
        behind: Option<u32>,
        remote_head: Option<String>,
    },
}

impl SyncOutcome {
    pub(super) fn paused(message: &'static str) -> Self {
        Self::Paused {
            message,
            ahead: None,
            behind: None,
            remote_head: None,
        }
    }

    fn complete(message: &'static str, remote_head: &str, pushed: bool) -> Self {
        Self::Complete {
            message,
            remote_head: remote_head.into(),
            pushed,
        }
    }

    fn skipped(message: String, status: &Status) -> Self {
        Self::Skipped {
            message,
            changed_files: status.changes.len(),
            remote_head: None,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BranchReview {
    local: Vec<Commit>,
    upstream: Vec<Commit>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PublishPreview {
    target: SyncTarget,
    local_head: String,
    remote_head: String,
    changes: String,
    pending: Vec<Change>,
    collisions: Vec<String>,
    ignored: Vec<String>,
    review: BranchReview,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FirstPublishPreview {
    branch: String,
    head: String,
    url: String,
    files: Vec<String>,
    ignored: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FirstPublishResult {
    status: &'static str,
    pub(super) message: String,
    target: SyncTarget,
    remote_head: String,
    pub(super) pushed: bool,
}

impl Repo<'_> {
    pub(super) fn first_publish_preview(&self, url: &str) -> Result<FirstPublishPreview> {
        let status = self.status()?;
        let head = publish_head(&status)?.to_owned();
        if status.upstream.is_some() {
            return Err("This branch already has an upstream.".into());
        }
        self.check_first_destination(url, &format!("refs/heads/{}", status.branch), &head)?;
        let paths = utf8(self.read(&["ls-tree", "-r", "--name-only", "-z", &head])?)?;
        Ok(FirstPublishPreview {
            branch: status.branch,
            head,
            url: url.into(),
            files: paths.split_terminator('\0').map(str::to_owned).collect(),
            ignored: self.ignored_paths()?,
        })
    }

    fn check_first_destination(&self, url: &str, remote_ref: &str, head: &str) -> Result<bool> {
        #[cfg(test)]
        let file_remote = self.allow_file_remote;
        #[cfg(not(test))]
        let file_remote = false;
        if !file_remote && !is_sync_url(url) {
            return Err("Enter an HTTPS or SSH remote without credentials in the URL.".into());
        }
        let resolved = utf8(self.read(&["ls-remote", "--get-url", "--", url])?)?;
        if resolved.trim_end_matches(['\r', '\n']) != url {
            return Err("Enter the destination URL after applying your Git URL aliases.".into());
        }
        let refs = utf8(self.read(&["ls-remote", "--heads", "--", url])?)?;
        if refs.lines().any(|line| line.split_once('\t') == Some((head, remote_ref))) {
            return Ok(true);
        }
        if !refs.trim().is_empty() {
            return Err("This remote already has branches. Clone the destination branch and review local files there.".into());
        }
        Ok(false)
    }

    pub(super) fn first_publish(
        &self,
        url: &str,
        branch: &str,
        head: &str,
    ) -> Result<FirstPublishResult> {
        const REMOTE: &str = "lode-backup";
        check_oid(head)?;
        let status = self.status()?;
        if status.branch != branch || status.upstream.is_some() || publish_head(&status)? != head {
            return Err("The branch changed. Open a new preview.".into());
        }
        let remote_ref = format!("refs/heads/{branch}");
        self.read(&["check-ref-format", &remote_ref])?;
        let remotes = utf8(self.read(&["remote"])?)?;
        let configured = remotes.lines().any(|name| name == REMOTE);
        if configured
            && (self.remote_url(REMOTE, false)? != url || self.remote_url(REMOTE, true)? != url)
        {
            return Err("A different remote already uses the name lode-backup.".into());
        }
        let already_published = self.check_first_destination(url, &remote_ref, head)?;
        if !configured {
            self.read(&["remote", "add", "--", REMOTE, url])?;
        }
        if self.remote_url(REMOTE, false)? != url || self.remote_url(REMOTE, true)? != url {
            return Err("The configured Git destination does not match the reviewed URL.".into());
        }
        let pushed = if already_published {
            false
        } else {
            // An empty lease means the destination branch must still be absent.
            let report = self.read(&[
                "push",
                "--porcelain",
                "--no-follow-tags",
                "--no-signed",
                "--recurse-submodules=no",
                &format!("--force-with-lease={remote_ref}:"),
                "--",
                REMOTE,
                &format!("{head}:{remote_ref}"),
            ])?;
            push_updated_ref(&report)
        };
        let target = SyncTarget {
            branch: branch.into(),
            upstream: format!("{REMOTE}/{branch}"),
            remote: REMOTE.into(),
            remote_ref,
            tracking_ref: format!("refs/remotes/{REMOTE}/{branch}"),
            url: url.into(),
        };
        let connect = (|| -> Result<()> {
            self.fetch_target(&target)?;
            self.connect_upstream(branch, &target.tracking_ref)?;
            Ok(())
        })();
        let message = match connect {
            Ok(()) => format!("Published to {REMOTE}/{branch}."),
            Err(error) => {
                format!("The commit reached the remote. Connecting the upstream failed. {error}")
            }
        };
        Ok(FirstPublishResult {
            status: "complete",
            message,
            target,
            remote_head: head.into(),
            pushed,
        })
    }

    fn ignored_paths(&self) -> Result<Vec<String>> {
        let paths = utf8(self.read(&[
            "ls-files",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
            "-z",
        ])?)?;
        Ok(paths.split_terminator('\0').map(str::to_owned).collect())
    }

    pub(super) fn publish_preview(&self) -> Result<PublishPreview> {
        let before = self.status()?;
        let local_head = publish_head(&before)?.to_string();
        let target = self.target(&before)?;
        self.fetch_target(&target)?;
        self.check_config()?;
        let current = self.status()?;
        if self.target(&current)? != target || publish_head(&current)? != local_head {
            return Err("The branch changed. Open a new preview.".into());
        }
        let remote_head = self.remote_head(&target)?;
        let review = self.branch_review(&local_head, &remote_head)?;
        let collisions = if review.upstream.is_empty() {
            Vec::new()
        } else {
            self.publish_collisions(&local_head, &remote_head, &current.changes)?
        };
        let changes = utf8(self.read(&[
            "diff",
            "--name-status",
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            &remote_head,
            &local_head,
            "--",
        ])?)?;
        Ok(PublishPreview {
            target,
            changes,
            review,
            local_head,
            remote_head,
            pending: current.changes,
            collisions,
            ignored: self.ignored_paths()?,
        })
    }

    fn publish_collisions(&self, local: &str, remote: &str, pending: &[Change]) -> Result<Vec<String>> {
        let (base, _) = super::run(self.command().args(["merge-base", local, remote]), 1024, true)?;
        let base = utf8(base)?;
        let paths = |head: &str| -> Result<String> {
            if base.is_empty() {
                utf8(self.read(&["ls-tree", "-r", "--name-only", "-z", head])?)
            } else {
                utf8(self.read(&["diff", "--name-only", "--no-renames", "-z", base.trim(), head, "--"])?)
            }
        };
        let local = paths(local)?;
        let remote = paths(remote)?;
        let remote: std::collections::BTreeSet<_> = remote.split_terminator('\0').map(str::to_lowercase).collect();
        let mut collisions: Vec<_> = local
            .split_terminator('\0')
            .chain(pending.iter().map(|file| file.path.as_str()))
            .filter(|path| {
                let path = path.to_lowercase();
                let prefix = format!("{path}/");
                remote.contains(&path)
                    || path.match_indices('/').any(|(end, _)| remote.contains(&path[..end]))
                    || remote.range(prefix.clone()..).next().is_some_and(|entry| entry.starts_with(&prefix))
            })
            .map(str::to_owned)
            .collect();
        collisions.sort();
        collisions.dedup();
        Ok(collisions)
    }

    pub(super) fn merge_reviewed(
        &self,
        expected: &SyncTarget,
        local: &str,
        upstream: &str,
    ) -> Result<&'static str> {
        check_oid(local)?;
        check_oid(upstream)?;
        let before = self.status()?;
        if self.target(&before)? != *expected || clean_head(&before)? != local {
            return Err("The branch changed. Open a new preview.".into());
        }
        self.fetch_target(expected)?;
        self.check_config()?;
        let current = self.status()?;
        if self.target(&current)? != *expected
            || clean_head(&current)? != local
            || self.remote_head(expected)? != upstream
        {
            return Err("The branch changed. Open a new preview.".into());
        }
        let review = self.branch_review(local, upstream)?;
        if review.local.is_empty() || review.upstream.is_empty() {
            return Err("The branches can sync without a merge.".into());
        }
        let (base, _) = super::run(
            self.command().args(["merge-base", local, upstream]),
            1024,
            true,
        )?;
        if base.is_empty() {
            return Err(
                "These histories are unrelated. Clone the remote and bring in your local files."
                    .into(),
            );
        }
        let result = self.read(&[
            "merge",
            "--no-ff",
            "--no-commit",
            "--no-edit",
            "--no-autostash",
            "--no-verify-signatures",
            "--no-overwrite-ignore",
            upstream,
        ]);
        if self.status()?.merging {
            return Ok(if result.is_ok() {
                "Merge ready. Review the staged files and commit."
            } else {
                "Review the merge conflicts."
            });
        }
        result?;
        Err("Git did not start a merge. Refresh the project and check its status.".into())
    }

    pub(super) fn publish(
        &self,
        target: &SyncTarget,
        local_head: &str,
        remote_head: &str,
    ) -> Result<SyncOutcome> {
        check_oid(local_head)?;
        check_oid(remote_head)?;
        self.transfer_checked(target, Direction::PushOnly, Some((local_head, remote_head)))
    }

    pub(super) fn remote_branches(&self) -> Result<Vec<String>> {
        let text = utf8(self.read(&[
            "for-each-ref",
            "--format=%(symref)%09%(refname)",
            "refs/remotes/",
        ])?)?;
        Ok(text
            .lines()
            .filter_map(|line| line.strip_prefix('\t'))
            .map(str::to_owned)
            .collect())
    }

    pub(super) fn connect_upstream(&self, branch: &str, tracking_ref: &str) -> Result<()> {
        let status = self.status()?;
        check_writable(&status)?;
        if status.branch != branch {
            return Err("The local branch changed. Refresh and try again.".into());
        }
        if !self
            .remote_branches()?
            .iter()
            .any(|candidate| candidate == tracking_ref)
        {
            return Err("That remote branch is unavailable. Refresh and try again.".into());
        }
        self.read(&["branch", &format!("--set-upstream-to={tracking_ref}"), "--", branch])?;
        Ok(())
    }

    pub(super) fn review_branches(&self) -> Result<BranchReview> {
        let status = self.status()?;
        let target = self.target(&status)?;
        let head = status.head.ok_or("Create a commit first.")?;
        check_oid(&head)?;
        self.branch_review(&head, &self.remote_head(&target)?)
    }

    fn branch_review(&self, head: &str, upstream: &str) -> Result<BranchReview> {
        Ok(BranchReview {
            local: self.log(&format!("{upstream}..{head}"), 0, None)?,
            upstream: self.log(&format!("{head}..{upstream}"), 0, None)?,
        })
    }

    fn remote_head(&self, target: &SyncTarget) -> Result<String> {
        let tracking_commit = format!("{}^{{commit}}", target.tracking_ref);
        let upstream = utf8(self.read(&["rev-parse", "--verify", &tracking_commit])?)?;
        let upstream = upstream.trim();
        check_oid(upstream)?;
        Ok(upstream.into())
    }

    fn fetch_target(&self, target: &SyncTarget) -> Result<()> {
        self.read(&[
            "fetch",
            "--no-tags",
            "--no-prune",
            "--no-recurse-submodules",
            "--no-write-fetch-head",
            "--refmap=",
            "--",
            &target.remote,
            &format!("{}:{}", target.remote_ref, target.tracking_ref),
        ])?;
        Ok(())
    }

    pub(super) fn sync_target(&self) -> Result<SyncTarget> {
        let status = self.status()?;
        check_writable(&status)?;
        self.target(&status)
    }

    fn target(&self, status: &Status) -> Result<SyncTarget> {
        let upstream = status
            .upstream
            .clone()
            .ok_or("Configure a remote upstream for this branch in Git before syncing.")?;
        let branch_ref = format!("refs/heads/{}", status.branch);
        let fields = utf8(self.read(&[
            "for-each-ref",
            "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)",
            "--",
            &branch_ref,
        ])?)?;
        let [current, remote, remote_ref, tracking_ref] = fields
            .trim_end_matches(['\r', '\n'])
            .split('\0')
            .collect::<Vec<_>>()[..]
        else {
            return Err("Could not read the branch’s upstream configuration.".into());
        };
        if status.upstream_missing
            || current != branch_ref
            || remote.is_empty()
            || remote == "."
            || remote.starts_with('-')
            || !remote_ref.starts_with("refs/heads/")
            || !tracking_ref.starts_with("refs/remotes/")
        {
            return Err("Configure a remote branch as the upstream before syncing.".into());
        }
        let url = self.remote_url(remote, false)?;
        if self.remote_url(remote, true)? != url {
            return Err(
                "Sync requires the upstream remote to use the same URL for fetch and push.".into(),
            );
        }
        #[cfg(test)]
        let file_remote = self.allow_file_remote;
        #[cfg(not(test))]
        let file_remote = false;
        if !file_remote && !is_sync_url(&url) {
            return Err("Sync requires an HTTPS or SSH remote. Store credentials in Git’s credential manager or SSH configuration.".into());
        }
        Ok(SyncTarget {
            branch: status.branch.clone(),
            upstream,
            remote: remote.into(),
            remote_ref: remote_ref.into(),
            tracking_ref: tracking_ref.into(),
            url,
        })
    }

    fn remote_url(&self, remote: &str, push: bool) -> Result<String> {
        let mut args = vec!["remote", "get-url", "--all"];
        if push {
            args.push("--push");
        }
        args.extend(["--", remote]);
        let urls = utf8(self.read(&args)?)?;
        let url = urls.trim_end_matches(['\r', '\n']);
        if url.is_empty() || url.contains(['\r', '\n']) {
            return Err(
                "Sync requires exactly one fetch URL and one push URL for the upstream remote."
                    .into(),
            );
        }
        Ok(url.into())
    }

    pub(super) fn sync_outcome(&self, expected: &SyncTarget) -> Result<SyncOutcome> {
        match self.transfer(expected, Direction::TwoWay)? {
            outcome @ SyncOutcome::Complete { .. } => Ok(outcome),
            SyncOutcome::Skipped { message, .. } => Err(message),
            SyncOutcome::Paused { message, .. } => Err(message.into()),
        }
    }

    #[cfg(test)]
    pub(super) fn sync(&self, expected: &SyncTarget) -> Result<&'static str> {
        Ok(match self.sync_outcome(expected)? {
            SyncOutcome::Complete { message, .. } => message,
            _ => unreachable!(),
        })
    }

    pub(super) fn transfer(
        &self,
        expected: &SyncTarget,
        direction: Direction,
    ) -> Result<SyncOutcome> {
        self.transfer_checked(expected, direction, None)
    }

    fn transfer_checked(
        &self,
        expected: &SyncTarget,
        direction: Direction,
        preview: Option<(&str, &str)>,
    ) -> Result<SyncOutcome> {
        use SyncOutcome as Outcome;
        const TARGET_CHANGED: &str =
            "The branch or remote changed. Review the Git destination before syncing again.";
        let before = self.status()?;
        let target = match self.target(&before) {
            Ok(target) if &target == expected => target,
            _ => return Ok(Outcome::paused(TARGET_CHANGED)),
        };
        let local = match publish_head(&before) {
            Ok(head) => head,
            Err(message) => return Ok(Outcome::skipped(message, &before)),
        };
        if let Err(error) = self.fetch_target(&target) {
            let refs = self.read(&["ls-remote", "--heads", "--", &target.remote, &target.remote_ref]);
            if matches!(refs, Ok(refs) if refs.is_empty()) {
                return Ok(Outcome::paused("The remote branch no longer exists. Connect another upstream."));
            }
            return Err(error);
        }
        self.check_config()?;
        let current = self.status()?;
        if self.target(&current).as_ref() != Ok(&target) {
            return Ok(Outcome::paused(TARGET_CHANGED));
        }
        match publish_head(&current) {
            Ok(head) if head == local => {}
            Ok(_) => {
                return Ok(Outcome::skipped(
                    "The local commit changed during fetch. Try again.".into(),
                    &current,
                ))
            }
            Err(message) => return Ok(Outcome::skipped(message, &current)),
        }
        let remote = self.remote_head(&target)?;
        if let Some((expected_local, expected_remote)) = preview {
            if local != expected_local || remote != expected_remote {
                return Err("The branch changed. Open a new preview.".into());
            }
        }
        let remote = remote.as_str();
        let counts = utf8(self.read(&[
            "rev-list",
            "--left-right",
            "--count",
            &format!("{local}...{remote}"),
            "--",
        ])?)?;
        match counts.trim().split_once('\t') {
            Some((ahead, behind)) if ahead != "0" && behind != "0" => Ok(Outcome::Paused {
                message: "Branches diverged.",
                ahead: Some(ahead.parse().map_err(|_| "Could not read commits ahead.")?),
                behind: Some(behind.parse().map_err(|_| "Could not read commits behind.")?),
                remote_head: Some(remote.into()),
            }),
            Some(_) if preview.is_none() && !current.changes.is_empty() => Ok(Outcome::Skipped {
                message: "Commit or set aside all project changes before syncing.".into(),
                changed_files: current.changes.len(),
                remote_head: Some(remote.into()),
            }),
            Some(("0", "0")) => Ok(Outcome::complete("Already up to date.", remote, false)),
            Some(("0", _)) if direction == Direction::PushOnly => Ok(Outcome::complete(
                "Upstream is ahead. No commits pushed.",
                remote,
                false,
            )),
            Some(("0", _)) => {
                self.read(&[
                    "merge",
                    "--ff-only",
                    "--no-edit",
                    "--no-autostash",
                    "--no-verify-signatures",
                    "--no-overwrite-ignore",
                    remote,
                ])?;
                Ok(Outcome::complete("Pulled upstream changes.", remote, false))
            }
            Some((_, "0")) if direction == Direction::PullOnly => Ok(Outcome::complete(
                "Local branch is ahead. No changes pulled.",
                remote,
                false,
            )),
            Some((_, "0")) => {
                let pushed = self.push_commit(&target, local, remote)?;
                let message = if pushed { "Pushed local commits." } else { "Already up to date." };
                Ok(Outcome::complete(message, local, pushed))
            }
            _ => Err("Could not compare local and upstream history.".into()),
        }
    }
    pub(super) fn push_commit(
        &self,
        target: &SyncTarget,
        local: &str,
        reviewed: &str,
    ) -> Result<bool> {
        let mut args = vec![
            "push",
            "--porcelain",
            "--no-follow-tags",
            "--no-signed",
            "--recurse-submodules=no",
        ];
        check_oid(local)?;
        check_oid(reviewed)?;
        self.read(&["merge-base", "--is-ancestor", reviewed, local])?;
        // Only allow the fast-forward while the remote still points at the fetched tip.
        let lease = format!("--force-with-lease={}:{}", target.remote_ref, reviewed);
        args.push(&lease);
        let refspec = format!("{local}:{}", target.remote_ref);
        args.extend(["--", &target.remote, &refspec]);
        Ok(push_updated_ref(&self.read(&args)?))
    }
}

fn push_updated_ref(report: &[u8]) -> bool {
    report.split(|byte| *byte == b'\n').any(|line| line.starts_with(b" \t") || line.starts_with(b"*\t"))
}

fn clean_head(status: &Status) -> Result<&str> {
    let head = publish_head(status)?;
    if !status.changes.is_empty() {
        return Err("Commit or set aside all project changes before syncing.".into());
    }
    Ok(head)
}

fn publish_head(status: &Status) -> Result<&str> {
    check_writable(status)?;
    status
        .head
        .as_deref()
        .ok_or_else(|| "Create a commit before syncing.".into())
}

fn is_sync_url(url: &str) -> bool {
    if url.len() > 4096 || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    if let Some((scheme, _)) = url.split_once("://") {
        return url::Url::parse(url).is_ok_and(|parsed| {
            parsed.host_str().is_some()
                && parsed.password().is_none()
                && parsed.query().is_none()
                && parsed.fragment().is_none()
                && (scheme == "ssh" || (scheme == "https" && parsed.username().is_empty()))
        });
    }
    // Git also accepts SSH remotes in scp syntax, such as git@example.org:notes.git.
    url.split_once(':').is_some_and(|(host, path)| {
        host.len() > 1
            && !host.starts_with('-')
            && !host.contains(['/', '\\', ' '])
            && !url.contains("::")
            && !path.is_empty()
    })
}
