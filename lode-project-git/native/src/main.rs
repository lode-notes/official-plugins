use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

mod conflict;
mod sync;
use sync::{Direction, SyncOutcome, SyncTarget};

type Result<T> = std::result::Result<T, String>;
const OUTPUT_LIMIT: u64 = 4 * 1024 * 1024;
const DIFF_LIMIT: u64 = 512 * 1024;
const PAGE_SIZE: usize = 50;

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Status,
    Init,
    History {
        skip: u32,
        anchor: Option<String>,
        path: Option<String>,
    },
    CommitFiles {
        id: String,
    },
    Diff {
        source: DiffSource,
        path: String,
        #[serde(default)]
        include_revision: bool,
    },
    Conflict {
        path: String,
    },
    ResolveConflict {
        path: String,
        key: String,
        resolution: conflict::Resolution,
    },
    CommitMerge {
        index_key: String,
    },
    Stage {
        path: String,
    },
    Unstage {
        path: String,
    },
    Commit {
        message: String,
        index_key: String,
    },
    AutoCommit {
        branch: String,
        notes: Vec<SavedNote>,
    },
    RemoteBranches,
    ConnectUpstream { branch: String, tracking_ref: String },
    ReviewBranches,
    RecoveredRefs,
    PublishPreview,
    MergeReviewed { target: SyncTarget, local_head: String, remote_head: String },
    FirstPublishPreview { url: String },
    FirstPublish { url: String, branch: String, head: String },
    Publish { target: SyncTarget, local_head: String, remote_head: String },
    SyncTarget,
    ScheduleTarget,
    Sync {
        target: SyncTarget,
    },
    ScheduledSync {
        target: SyncTarget,
        direction: Direction,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SavedNote {
    path: String,
    digest: String,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum DiffSource {
    Staged,
    Working,
    Untracked,
    Commit { id: String },
    Compare {
        from: String,
        to: String,
        #[serde(rename = "fromPath")]
        from_path: Option<String>,
        #[serde(rename = "toPath")]
        to_path: Option<String>,
    },
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    branch: String,
    detached: bool,
    head: Option<String>,
    upstream: Option<String>,
    upstream_missing: bool,
    ahead: u32,
    behind: u32,
    in_progress: bool,
    merging: bool,
    index_key: String,
    changes: Vec<Change>,
}

#[derive(Serialize)]
struct Change {
    path: String,
    index: char,
    worktree: char,
    conflict: bool,
    submodule: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Commit {
    id: String,
    short_id: String,
    author: String,
    date: String,
    subject: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    deleted: bool,
}

#[derive(Serialize)]
struct RecoveredRef {
    id: String,
    label: String,
    snapshot: String,
    reference: String,
}

#[derive(Serialize)]
struct CommitFile {
    path: String,
    status: String,
}

#[derive(Serialize)]
struct Diff {
    text: String,
    truncated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<String>,
}

fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args_os().skip(1);
    let root = PathBuf::from(args.next().ok_or("Missing project path.")?);
    let request = File::open(args.next().ok_or("Missing request path.")?)?;
    let action = serde_json::from_reader(request)?;
    let result = if root.is_absolute()
        && root.is_dir()
        && dunce::canonicalize(&root).ok().as_ref() == Some(&root)
    {
        dispatch(&root, action)
    } else {
        Err("Choose an open project folder before using Git.".into())
    };
    let reply = match result {
        Ok(result) => serde_json::json!({ "result": result }),
        Err(error) => serde_json::json!({ "error": error }),
    };
    serde_json::to_writer(io::stdout().lock(), &reply)?;
    Ok(())
}

fn dispatch(root: &Path, action: Action) -> Result<serde_json::Value> {
    let repo = match Repo::open(root)? {
        Some(repo) => repo,
        None if matches!(action, Action::Status) => return Ok(serde_json::Value::Null),
        None if matches!(action, Action::ScheduledSync { .. }) => {
            return serde_json::to_value(SyncOutcome::paused("This project no longer has a Git repository."))
                .map_err(|error| error.to_string());
        }
        None if matches!(action, Action::Init) => {
            Repo::new(root)?.read(&["init", "--template="])?;
            return Ok(serde_json::Value::Null);
        }
        None => return Err("The project folder has no Git repository.".into()),
    };
    let value = match action {
        Action::Status => serde_json::to_value(repo.status()?),
        Action::Init => return Err("The project already has a Git repository.".into()),
        Action::History { skip, anchor, path } => {
            serde_json::to_value(repo.history(skip, anchor.as_deref(), path.as_deref())?)
        }
        Action::CommitFiles { id } => serde_json::to_value(repo.commit_files(&id)?),
        Action::Diff {
            source,
            path,
            include_revision,
        } => {
            let revision = if include_revision {
                let DiffSource::Commit { id } = &source else {
                    return Err("Select a commit to read a note revision.".into());
                };
                Some(repo.note_revision(id, &path)?)
            } else {
                None
            };
            let mut diff = repo.diff(source, &path)?;
            diff.revision = revision;
            serde_json::to_value(diff)
        }
        Action::Conflict { path } => serde_json::to_value(repo.conflict(&path)?),
        Action::ResolveConflict { path, key, resolution } => {
            serde_json::to_value(repo.resolve_conflict(&path, &key, resolution)?)
        }
        Action::CommitMerge { index_key } => serde_json::to_value(repo.commit_merge(&index_key)?),
        Action::Stage { path } => serde_json::to_value(repo.stage(&path, true)?),
        Action::Unstage { path } => serde_json::to_value(repo.stage(&path, false)?),
        Action::Commit { message, index_key } => {
            serde_json::to_value(repo.commit(&message, &index_key)?)
        }
        Action::AutoCommit { branch, notes } => serde_json::to_value(repo.auto_commit(&branch, &notes)?),
        Action::RemoteBranches => serde_json::to_value(repo.remote_branches()?),
        Action::ConnectUpstream { branch, tracking_ref } => serde_json::to_value(repo.connect_upstream(&branch, &tracking_ref)?),
        Action::FirstPublishPreview { url } => serde_json::to_value(repo.first_publish_preview(&url)?),
        Action::FirstPublish { url, branch, head } => serde_json::to_value(repo.first_publish(&url, &branch, &head)?),
        Action::MergeReviewed { target, local_head, remote_head } => serde_json::to_value(repo.merge_reviewed(&target, &local_head, &remote_head)?),
        Action::PublishPreview => serde_json::to_value(repo.publish_preview()?),
        Action::Publish { target, local_head, remote_head } => serde_json::to_value(repo.publish(&target, &local_head, &remote_head)?),
        Action::RecoveredRefs => serde_json::to_value(repo.recovered_refs()?),
        Action::ReviewBranches => serde_json::to_value(repo.review_branches()?),
        Action::SyncTarget | Action::ScheduleTarget => serde_json::to_value(repo.sync_target()?),
        Action::Sync { target } => serde_json::to_value(repo.sync_outcome(&target)?),
        Action::ScheduledSync { target, direction } => serde_json::to_value(repo.transfer(&target, direction)?),
    };
    value.map_err(|error| error.to_string())
}

struct Repo<'a> {
    root: &'a Path,
    executable: PathBuf,
    #[cfg(test)]
    allow_file_remote: bool,
}

impl<'a> Repo<'a> {
    fn new(root: &'a Path) -> Result<Self> {
        Ok(Self {
            root,
            executable: git_executable(root)?,
            #[cfg(test)]
            allow_file_remote: false,
        })
    }

    fn open(root: &'a Path) -> Result<Option<Self>> {
        let metadata = root.join(".git");
        match fs::symlink_metadata(&metadata) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Ok(info) if info.is_dir() && dunce::canonicalize(&metadata).ok().as_ref() == Some(&metadata) => {}
            Ok(_) => return Err("Git needs a .git directory inside the project root. Linked worktrees and submodules are unavailable.".into()),
            Err(error) => return Err(error.to_string()),
        }
        for entry in fs::read_dir(&metadata).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            if dunce::canonicalize(entry.path()).ok().as_ref() != Some(&entry.path()) {
                return Err("Git metadata must stay inside the project’s .git directory.".into());
            }
        }
        if ["commondir", "objects/info/alternates"]
            .iter()
            .any(|name| metadata.join(name).exists())
        {
            return Err("Git repositories that share metadata or objects are unavailable.".into());
        }
        if metadata.join("config.worktree").exists() {
            return Err("This repository uses a separate worktree configuration. Use Git outside Lode for this project.".into());
        }
        let repo = Self::new(root)?;
        repo.check_config()?;
        Ok(Some(repo))
    }

    fn check_config(&self) -> Result<()> {
        // Inspect local settings without following includes. Keep project configuration from
        // invoking helpers outside the Git operations exposed by the panel.
        let text = utf8(self.read(&["config", "--local", "--no-includes", "--null", "--list"])?)?;
        for record in text.split_terminator('\0') {
            let (key, _) = record.split_once('\n').unwrap_or((record, ""));
            let key = key.to_ascii_lowercase();
            if key.starts_with("include.")
                || key.starts_with("includeif.")
                || key.starts_with("filter.")
                || key.starts_with("credential.")
                || key.starts_with("url.")
                || key.starts_with("http.")
                || key == "core.sshcommand"
                || key == "core.askpass"
                || key == "core.alternaterefscommand"
                || (key.starts_with("remote.")
                    && [".uploadpack", ".receivepack", ".proxy", ".vcs"]
                        .iter()
                        .any(|suffix| key.ends_with(suffix)))
            {
                return Err(format!("Repository-local Git setting {key} is unsupported. Use Git outside Lode for this project."));
            }
        }
        Ok(())
    }

    fn command(&self) -> Command {
        let mut command = Command::new(&self.executable);
        command.current_dir(self.root).stdin(Stdio::null());
        for (key, _) in env::vars_os() {
            if key
                .to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("GIT_")
            {
                command.env_remove(key);
            }
        }
        command
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_ALLOW_PROTOCOL", "https:ssh")
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_NO_REPLACE_OBJECTS", "1")
            .env("LC_ALL", "C")
            .args([
                "--no-pager",
                "--literal-pathspecs",
                "--git-dir=.git",
                "--work-tree=.",
                "-c",
                "color.ui=false",
                "-c",
                "core.fsmonitor=false",
                "-c",
                "core.protectNTFS=true",
                "-c",
                "core.protectHFS=true",
                "-c",
                "submodule.recurse=false",
                "-c",
                "maintenance.auto=false",
                "-c",
                "gc.auto=0",
            ]);
        // An empty hooks path in the platform device namespace cannot hold hooks.
        command.args([
            "-c",
            if cfg!(windows) {
                "core.hooksPath=NUL"
            } else {
                "core.hooksPath=/dev/null"
            },
        ]);
        #[cfg(test)]
        if self.allow_file_remote {
            command.env("GIT_ALLOW_PROTOCOL", "file");
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        command
    }

    fn read(&self, args: &[&str]) -> Result<Vec<u8>> {
        let (bytes, truncated) = run(self.command().args(args), OUTPUT_LIMIT, false)?;
        if truncated {
            return Err("Git returned too many results for the panel.".into());
        }
        Ok(bytes)
    }

    fn status(&self) -> Result<Status> {
        let text = utf8(self.read(&[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "--branch",
            "--ahead-behind",
            "-z",
            "--no-renames",
            "--untracked-files=all",
            "--ignore-submodules=dirty",
        ])?)?;
        let mut status = Status::default();
        let mut index = Sha256::new();
        for record in text.split_terminator('\0') {
            if let Some(value) = record.strip_prefix("# branch.oid ") {
                status.head = (value != "(initial)").then(|| value.into());
                index.update(record.as_bytes());
                index.update([0]);
            } else if let Some(value) = record.strip_prefix("# branch.head ") {
                status.detached = value == "(detached)";
                status.branch = value.to_owned();
                index.update(record.as_bytes());
                index.update([0]);
            } else if let Some(value) = record.strip_prefix("# branch.upstream ") {
                status.upstream = Some(value.to_owned());
                status.upstream_missing = true;
            } else if let Some(value) = record.strip_prefix("# branch.ab ") {
                if let Some((ahead, behind)) = value
                    .strip_prefix('+')
                    .and_then(|counts| counts.split_once(" -"))
                {
                    status.ahead = ahead.parse().unwrap_or_default();
                    status.behind = behind.parse().unwrap_or_default();
                    status.upstream_missing = false;
                }
            } else if let Some(path) = record.strip_prefix("? ") {
                status.changes.push(Change {
                    path: path.into(),
                    index: '.',
                    worktree: '?',
                    conflict: false,
                    submodule: false,
                });
            } else if record.starts_with("1 ") || record.starts_with("u ") {
                let conflict = record.starts_with("u ");
                let count = if conflict { 11 } else { 9 };
                let fields: Vec<_> = record.splitn(count, ' ').collect();
                if fields.len() != count {
                    return Err("Could not read Git status.".into());
                }
                let mut flags = fields[1].chars();
                let staged = flags.next().ok_or("Could not read Git status.")?;
                let worktree = flags.next().ok_or("Could not read Git status.")?;
                let submodule = fields[2].starts_with('S');
                let path = fields.last().ok_or("Could not read Git status.")?;
                if !conflict && staged != '.' {
                    for field in [fields[4], fields[7], path] {
                        index.update(field.as_bytes());
                        index.update([0]);
                    }
                }
                status.changes.push(Change {
                    path: (*path).into(),
                    index: staged,
                    worktree,
                    conflict,
                    submodule,
                });
            }
        }
        let merge_head = self.root.join(".git/MERGE_HEAD");
        if merge_head.is_file() {
            let mut file = File::open(merge_head).map_err(|error| error.to_string())?;
            let (heads, truncated) = read_output(&mut file, 64 * 1024)?;
            if truncated {
                return Err("Git returned too many merge heads for the panel.".into());
            }
            status.merging = true;
            index.update(heads);
        }
        status.index_key = format!("{:x}", index.finalize());
        status.in_progress = status.merging || [
            "CHERRY_PICK_HEAD",
            "REVERT_HEAD",
            "rebase-merge",
            "rebase-apply",
            "sequencer",
        ]
        .iter()
        .any(|name| self.root.join(".git").join(name).exists());
        Ok(status)
    }

    fn recovered_refs(&self) -> Result<Vec<RecoveredRef>> {
        let text = utf8(self.read(&[
            "for-each-ref", "--sort=-committerdate", "--format=%(objectname)%09%(objecttype)%09%(refname)",
            "refs/lode-recovery/",
        ])?)?;
        let mut refs = Vec::new();
        for line in text.lines() {
            let mut parts = line.splitn(3, '\t');
            let (Some(id), Some("commit"), Some(reference)) = (parts.next(), parts.next(), parts.next()) else { continue };
            let Some((snapshot, name)) = reference.strip_prefix("refs/lode-recovery/").and_then(|name| name.split_once('/')) else { continue };
            check_oid(id)?;
            if snapshot.len() != 64 || !snapshot.bytes().all(|byte| byte.is_ascii_hexdigit()) { continue; }
            let label = if name == "current" { "Original checkout" } else if let Some(branch) = name.strip_prefix("heads/") { branch } else { continue };
            refs.push(RecoveredRef { id: id.into(), label: label.into(), snapshot: snapshot.into(), reference: reference.into() });
        }
        Ok(refs)
    }

    fn history(&self, skip: u32, anchor: Option<&str>, path: Option<&str>) -> Result<Vec<Commit>> {
        if let Some(path) = path {
            check_path(path)?;
        }
        let head = match anchor {
            Some(id) => {
                check_oid(id)?;
                id.to_owned()
            }
            None => match self.status()?.head {
                Some(id) => id,
                None => return Ok(Vec::new()),
            },
        };
        if let Some(path) = path {
            self.note_history(&head, skip, path)
        } else {
            self.log(&head, skip, None)
        }
    }

    fn note_history(&self, head: &str, skip: u32, path: &str) -> Result<Vec<Commit>> {
        let text = utf8(self.read(&[
            "log", "--follow", "--find-renames", "--name-status", "-z", "--no-show-signature", "--encoding=UTF-8",
            "--format=%x00%H%x00%h%x00%an%x00%aI%x00%s",
            &format!("--max-count={}", skip.saturating_add(PAGE_SIZE as u32)),
            head, "--", path,
        ])?)?;
        let mut records = text.split_terminator('\0');
        let invalid = "Could not read note history.";
        let mut commits = Vec::new();
        while let Some(separator) = records.next() {
            if !separator.is_empty() { return Err(invalid.into()); }
            let mut field = || records.next().map(str::to_owned).ok_or(invalid);
            let mut commit = Commit {
                id: field()?, short_id: field()?, author: field()?, date: field()?,
                subject: field()?, path: None, deleted: false,
            };
            let status = field()?;
            commit.deleted = status.trim_start() == "D";
            let first_path = field()?;
            let path = if status.trim_start().starts_with('R') {
                field()?
            } else {
                first_path
            };
            check_path(&path)?;
            commit.path = Some(path);
            commits.push(commit);
        }
        Ok(commits.into_iter().skip(skip as usize).collect())
    }

    fn log(&self, revisions: &str, skip: u32, path: Option<&str>) -> Result<Vec<Commit>> {
        let count = format!("--max-count={PAGE_SIZE}");
        let skip = format!("--skip={skip}");
        let mut args = vec![
            "log",
            "-z",
            "--topo-order",
            "--no-show-signature",
            "--encoding=UTF-8",
            "--format=%H%x00%h%x00%an%x00%aI%x00%s",
            &count,
            &skip,
            revisions,
            "--",
        ];
        args.extend(path);
        let text = utf8(self.read(&args)?)?;
        let mut records = text.split_terminator('\0');
        let mut commits = Vec::new();
        while let Some(id) = records.next() {
            let mut field = || {
                records
                    .next()
                    .map(str::to_owned)
                    .ok_or("Could not read Git history.")
            };
            commits.push(Commit {
                id: id.into(),
                short_id: field()?,
                author: field()?,
                date: field()?,
                subject: field()?,
                path: None,
                deleted: false,
            });
        }
        Ok(commits)
    }

    fn stage(&self, path: &str, add: bool) -> Result<()> {
        check_path(path)?;
        let status = self.status()?;
        check_writable(&status)?;
        if !status.changes.iter().any(|file| {
            file.path == path
                && !file.submodule
                && if add {
                    file.worktree != '.'
                } else {
                    file.index != '.'
                }
        }) {
            return Err(
                "This file is no longer available for staging or unstaging. Refresh Git status."
                    .into(),
            );
        }
        let args = if add {
            vec!["add", "-A", "--", path]
        } else if status.head.is_some() {
            vec!["restore", "--staged", "--", path]
        } else {
            vec!["rm", "--cached", "-f", "--", path]
        };
        self.read(&args)?;
        Ok(())
    }

    fn commit(&self, message: &str, index_key: &str) -> Result<String> {
        let message = message.trim();
        if message.is_empty() || message.len() > 16 * 1024 || message.contains('\0') {
            return Err("Enter a Git commit message up to 16 KB.".into());
        }
        let status = self.status()?;
        check_writable(&status)?;
        if index_key != status.index_key {
            return Err(
                "The staged changes or branch changed. Refresh and review before committing."
                    .into(),
            );
        }
        if !status.changes.iter().any(|file| file.index != '.') {
            return Err("Stage at least one change before committing.".into());
        }
        self.read(&[
            "commit",
            "--no-verify",
            "--no-gpg-sign",
            "--cleanup=whitespace",
            "-m",
            message,
        ])?;
        Ok(utf8(self.read(&["rev-parse", "--short", "HEAD"])?)?
            .trim()
            .into())
    }

    fn auto_commit(&self, branch: &str, notes: &[SavedNote]) -> Result<Option<String>> {
        let status = self.status()?;
        check_writable(&status)?;
        if status.branch != branch {
            return Err("Switch back to the branch selected for automatic commits.".into());
        }
        if status.changes.iter().any(|file| file.index != '.') {
            return Err("Automatic commits are paused while changes are staged.".into());
        }
        let mut paths = Vec::new();
        for SavedNote { path, digest } in notes {
            check_path(path)?;
            if !status.changes.iter().any(|file| {
                file.path == *path && !file.submodule && file.worktree == 'M'
            }) {
                continue;
            }
            let file = self.root.join(path);
            if !file.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                || dunce::canonicalize(&file).ok().as_ref() != Some(&file)
                || !file.is_file()
            {
                continue;
            }
            let mut hash = Sha256::new();
            io::copy(&mut File::open(&file).map_err(|error| error.to_string())?, &mut hash)
                .map_err(|error| error.to_string())?;
            if format!("{:x}", hash.finalize()) == *digest {
                paths.push(path.as_str());
            }
        }
        if paths.is_empty() {
            return Ok(None);
        }
        // Use a path-limited commit so unrelated changes never enter the commit.
        let mut list = tempfile::NamedTempFile::new().map_err(|error| error.to_string())?;
        for path in paths {
            list.write_all(path.as_bytes()).and_then(|_| list.write_all(b"\0"))
                .map_err(|error| error.to_string())?;
        }
        let list_path = list.path().to_str().ok_or("Could not open the Git path list.")?;
        self.read(&[
            "commit", "--only", "--no-verify", "--no-gpg-sign", "-m", "Save notes in Lode",
            "--pathspec-from-file", list_path, "--pathspec-file-nul",
        ])?;
        Ok(Some(utf8(self.read(&["rev-parse", "--short", "HEAD"])?)?.trim().into()))
    }

    fn commit_files(&self, id: &str) -> Result<Vec<CommitFile>> {
        check_oid(id)?;
        let text = utf8(self.read(&[
            "show",
            "--format=",
            "--diff-merges=first-parent",
            "--no-show-signature",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--name-status",
            "-z",
            &format!("{id}^{{commit}}"),
            "--",
        ])?)?;
        let mut records = text.split_terminator('\0');
        let mut files = Vec::new();
        while let Some(status) = records.next() {
            let path = records
                .next()
                .ok_or("Could not read the files in this commit.")?;
            files.push(CommitFile {
                status: status.into(),
                path: path.into(),
            });
        }
        Ok(files)
    }

    fn note_blob(&self, id: &str, path: &str) -> Result<Option<String>> {
        check_oid(id)?;
        check_path(path)?;
        if !path.to_ascii_lowercase().ends_with(".md") {
            return Err("Select a Markdown note to restore.".into());
        }
        let entry =
            utf8(self.read(&["ls-tree", "-z", &format!("{id}^{{commit}}"), "--", path])?)?;
        if entry.is_empty() {
            return Ok(None);
        }
        let missing = "This commit does not contain a regular Markdown note at that path.";
        let (object, name) = entry
            .trim_end_matches('\0')
            .split_once('\t')
            .ok_or(missing)?;
        let blob = object
            .strip_prefix("100644 blob ")
            .or_else(|| object.strip_prefix("100755 blob "))
            .filter(|_| name == path)
            .ok_or(missing)?;
        check_oid(blob)?;
        Ok(Some(blob.into()))
    }

    fn note_revision(&self, id: &str, path: &str) -> Result<String> {
        let blob = self.note_blob(id, path)?.ok_or("This commit does not contain a Markdown note at that path.")?;
        let bytes = self.read(&["cat-file", "blob", &blob])?;
        String::from_utf8(bytes)
            .ok()
            .filter(|text| !text.contains('\0'))
            .ok_or_else(|| "This revision does not contain UTF-8 Markdown text.".into())
    }

    fn compare_note_paths(&self, from: &str, from_path: &str, to: &str, to_path: &str) -> Result<Diff> {
        let from_blob = self.note_blob(from, from_path)?;
        let to_blob = self.note_blob(to, to_path)?;
        let (bytes, truncated) = match (from_blob, to_blob) {
            (Some(from), Some(to)) => run(self.command().args([
                "diff", "--no-ext-diff", "--no-textconv", "--no-color", &from, &to, "--",
            ]), DIFF_LIMIT, false)?,
            (Some(blob), None) => self.diff_missing_revision(&blob, true)?,
            (None, Some(blob)) => self.diff_missing_revision(&blob, false)?,
            (None, None) => (Vec::new(), false),
        };
        Ok(Diff { text: String::from_utf8_lossy(&bytes).into_owned(), truncated, revision: None })
    }

    fn diff_missing_revision(&self, blob: &str, removed: bool) -> Result<(Vec<u8>, bool)> {
        let folder = tempfile::tempdir().map_err(|error| error.to_string())?;
        let file = folder.path().join("Revision.md");
        fs::write(&file, self.read(&["cat-file", "blob", blob])?).map_err(|error| error.to_string())?;
        let file = file.as_os_str();
        let empty = std::ffi::OsStr::new("/dev/null");
        let paths = if removed { [file, empty] } else { [empty, file] };
        run(self.command().args([
            "diff", "--no-index", "--no-ext-diff", "--no-textconv", "--no-color", "--",
        ]).args(paths), DIFF_LIMIT, true)
    }

    fn diff(&self, source: DiffSource, path: &str) -> Result<Diff> {
        check_path(path)?;
        let revision;
        let from_revision;
        let to_revision;
        let mut args = match &source {
            DiffSource::Staged => vec!["diff", "--cached"],
            DiffSource::Working => vec!["diff"],
            DiffSource::Untracked => vec!["diff", "--no-index"],
            DiffSource::Compare { from, to, from_path, to_path } => {
                if let (Some(from_path), Some(to_path)) = (from_path, to_path) {
                    return self.compare_note_paths(from, from_path, to, to_path);
                }
                if from_path.is_some() || to_path.is_some() {
                    return Err("Choose a path for both revisions.".into());
                }
                check_oid(from)?;
                check_oid(to)?;
                from_revision = format!("{from}^{{commit}}");
                to_revision = format!("{to}^{{commit}}");
                vec!["diff", &from_revision, &to_revision]
            }
            DiffSource::Commit { id } => {
                check_oid(id)?;
                revision = format!("{id}^{{commit}}");
                vec![
                    "show",
                    "--format=",
                    "--first-parent",
                    "--diff-merges=first-parent",
                    "--no-show-signature",
                    &revision,
                ]
            }
        };
        args.extend([
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--submodule=short",
            "--ignore-submodules=dirty",
            "--",
        ]);
        let untracked = matches!(source, DiffSource::Untracked);
        if untracked {
            let file = self.root.join(path);
            if !file.is_file() || dunce::canonicalize(&file).ok().as_ref() != Some(&file) {
                return Err("This untracked path is unavailable for diff preview.".into());
            }
            args.push("/dev/null");
        }
        args.push(path);
        let (bytes, truncated) = run(self.command().args(args), DIFF_LIMIT, untracked)?;
        Ok(Diff {
            text: String::from_utf8_lossy(&bytes).into_owned(),
            truncated,
            revision: None,
        })
    }
}

fn check_writable(status: &Status) -> Result<()> {
    if status.detached {
        return Err("Switch to a branch in Git before changing the repository.".into());
    }
    if status.in_progress || status.changes.iter().any(|file| file.conflict) {
        return Err(
            "Finish the current Git operation before staging, committing, or syncing other changes.".into(),
        );
    }
    Ok(())
}

fn check_path(path: &str) -> Result<()> {
    if path.contains('\0')
        || (cfg!(windows) && path.contains('\\'))
        || path.split('/').any(|part| {
            part.is_empty()
                || part == "."
                || part == ".."
                || part.eq_ignore_ascii_case(".git")
                || (cfg!(windows) && part.contains(':'))
        })
    {
        return Err("Select a file inside the project.".into());
    }
    Ok(())
}

fn check_oid(id: &str) -> Result<()> {
    if matches!(id.len(), 40 | 64) && id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err("Select a valid Git commit.".into())
    }
}

fn git_executable(root: &Path) -> Result<PathBuf> {
    let path = env::var_os("PATH").unwrap_or_default();
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    env::split_paths(&path)
        .filter(|directory| directory.is_absolute())
        .filter_map(|directory| dunce::canonicalize(directory.join(name)).ok())
        .find(|candidate| candidate.is_file() && !candidate.starts_with(root))
        .ok_or_else(|| "Install Git and make it available on PATH, then reopen Lode.".into())
}

fn utf8(bytes: Vec<u8>) -> Result<String> {
    String::from_utf8(bytes).map_err(|_| "Git returned metadata that is not valid UTF-8.".into())
}

fn run(command: &mut Command, limit: u64, diff_exit: bool) -> Result<(Vec<u8>, bool)> {
    // File-backed streams let the timeout expire even when a child keeps a stream open.
    let mut output = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut errors = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut child = command
        .stdout(output.try_clone().map_err(|error| error.to_string())?)
        .stderr(errors.try_clone().map_err(|error| error.to_string())?)
        .spawn()
        .map_err(|error| format!("Could not start Git: {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(45);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result.err().map_or_else(
                    || "Git timed out. Refresh to check the result.".into(),
                    |error| error.to_string(),
                ));
            }
        }
    };
    if !(status.success() || (diff_exit && status.code() == Some(1))) {
        let (bytes, _) = read_output(&mut errors, 4096)?;
        let details = String::from_utf8_lossy(&bytes);
        return Err(if details.trim().is_empty() {
            format!("Git failed ({status}).")
        } else {
            details.trim().into()
        });
    }
    read_output(&mut output, limit)
}

fn read_output(file: &mut File, limit: u64) -> Result<(Vec<u8>, bool)> {
    file.rewind().map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    let truncated = bytes.len() as u64 > limit;
    bytes.truncate(limit as usize);
    Ok((bytes, truncated))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(root: &Path, args: &[&str]) -> Vec<u8> {
        run(
            Command::new(git_executable(root).unwrap())
                .current_dir(root)
                .args(args),
            OUTPUT_LIMIT,
            false,
        )
        .unwrap()
        .0
    }

    #[test]
    fn git_integration_automatically_commits_only_recent_tracked_saves() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        dispatch(&root, Action::Init).unwrap();
        git(&root, &["config", "user.name", "Lode Test"]);
        git(&root, &["config", "user.email", "lode@example.test"]);
        let repo = Repo::open(&root).unwrap().unwrap();
        let tracked = ["Daily ü.md", "Outdated.md", "Other.md"];
        for path in tracked {
            fs::write(root.join(path), "Original\n").unwrap();
            repo.stage(path, true).unwrap();
        }
        let initial = repo.status().unwrap();
        repo.commit("Initial notes", &initial.index_key).unwrap();
        let saved = "Edited in Lode\n";
        for path in ["Daily ü.md", "New.md", "Other.md"] {
            fs::write(root.join(path), saved).unwrap();
        }
        fs::write(root.join("Outdated.md"), "External edit\n").unwrap();
        let notes = ["Daily ü.md", "Outdated.md", "New.md"].map(|path| SavedNote {
            path: path.into(),
            digest: format!("{:x}", Sha256::digest(saved)),
        });

        assert!(repo.auto_commit("another-branch", &notes).is_err());
        repo.stage("Other.md", true).unwrap();
        let staged = repo.status().unwrap();
        assert!(repo.auto_commit(&initial.branch, &notes).unwrap_err().contains("staged"));
        assert_eq!(repo.status().unwrap().index_key, staged.index_key);
        repo.stage("Other.md", false).unwrap();

        assert!(repo.auto_commit(&initial.branch, &notes).unwrap().is_some());
        let after = repo.status().unwrap();
        let files = repo.commit_files(after.head.as_deref().unwrap()).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "Daily ü.md");
        assert_eq!(after.changes.len(), 3);
        assert!(after.changes.iter().all(|file| file.index == '.'));
        assert!(repo.auto_commit(&initial.branch, &notes).unwrap().is_none());
    }

    #[test]
    fn git_integration_history_and_diffs() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        assert!(Repo::open(&root).unwrap().is_none());
        dispatch(&root, Action::Init).unwrap();
        git(&root, &["config", "user.name", "Lode Test"]);
        git(&root, &["config", "user.email", "lode@example.test"]);
        let repo = Repo::open(&root).unwrap().unwrap();
        let path = "A note ü.md";
        fs::write(root.join(path), "# First draft\n").unwrap();
        let status = repo.status().unwrap();
        assert!(status.head.is_none());
        assert_eq!(status.changes[0].path, path);
        assert_eq!(status.changes[0].worktree, '?');
        assert!(repo.history(0, None, None).unwrap().is_empty());
        assert!(repo
            .diff(DiffSource::Untracked, path)
            .unwrap()
            .text
            .contains("+# First draft"));
        repo.stage(path, true).unwrap();
        assert!(repo
            .diff(DiffSource::Staged, path)
            .unwrap()
            .text
            .contains("+# First draft"));
        let first_index = repo.status().unwrap().index_key;
        repo.stage(path, false).unwrap();
        assert!(repo.commit("Start writing", &first_index).is_err());
        repo.stage(path, true).unwrap();
        repo.commit("Start writing", &first_index).unwrap();
        fs::write(root.join(path), "# Second draft\n").unwrap();
        assert!(repo
            .diff(DiffSource::Working, path)
            .unwrap()
            .text
            .contains("+# Second draft"));
        let status = repo.status().unwrap();
        assert_eq!(status.changes[0].worktree, 'M');
        let history = repo.history(0, None, None).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].subject, "Start writing");
        assert_eq!(repo.commit_files(&history[0].id).unwrap()[0].path, path);
        assert!(repo
            .diff(
                DiffSource::Commit {
                    id: history[0].id.clone()
                },
                path
            )
            .unwrap()
            .text
            .contains("+# First draft"));
        assert!(repo.diff(DiffSource::Working, "../outside.md").is_err());
        repo.stage(path, true).unwrap();
        let staged_before = repo.status().unwrap().index_key;
        fs::write(root.join(path), "# Unsaved to Git\n").unwrap();
        let request = serde_json::from_value(serde_json::json!({
            "kind": "diff", "source": { "kind": "commit", "id": history[0].id },
            "path": path, "includeRevision": true,
        }))
        .unwrap();
        let revision = dispatch(&root, request).unwrap();
        assert_eq!(revision["revision"], "# First draft\n");
        assert_eq!(repo.status().unwrap().index_key, staged_before);
        assert_eq!(
            fs::read_to_string(root.join(path)).unwrap(),
            "# Unsaved to Git\n"
        );
        assert!(repo.note_revision(&history[0].id, "Missing.md").is_err());
        assert!(repo.note_revision(&history[0].id, "../outside.md").is_err());
        fs::write(root.join(path), "# Second draft\n").unwrap();
        repo.stage(path, false).unwrap();
        assert_eq!(
            fs::read_to_string(root.join(path)).unwrap(),
            "# Second draft\n"
        );
        repo.stage(path, true).unwrap();
        repo.commit("Continue writing", &repo.status().unwrap().index_key)
            .unwrap();
        assert_eq!(
            repo.history(0, Some(&history[0].id), None).unwrap().len(),
            1
        );

        let branch = repo.status().unwrap().branch;
        git(&root, &["switch", "-c", "side", &history[0].id]);
        let added = "Side note.md";
        fs::write(root.join(added), "From the side branch\n").unwrap();
        repo.stage(added, true).unwrap();
        repo.commit("Add side note", &repo.status().unwrap().index_key)
            .unwrap();
        git(&root, &["switch", &branch]);
        git(
            &root,
            &["merge", "--no-ff", "--no-edit", "--no-gpg-sign", "side"],
        );
        let snapshot = "a".repeat(64);
        let recovered = format!("refs/lode-recovery/{snapshot}/heads/old-notes");
        git(&root, &["update-ref", &recovered, &history[0].id]);
        let refs = repo.recovered_refs().unwrap();
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].label, "old-notes");
        assert_eq!(refs[0].id, history[0].id);
        let merge = repo.history(0, None, None).unwrap().remove(0);
        let note_history = repo.history(0, None, Some(path)).unwrap();
        assert_eq!(note_history.len(), 2);
        assert_eq!(note_history[0].subject, "Continue writing");
        assert_eq!(
            repo.history(1, None, Some(path)).unwrap()[0].id,
            history[0].id
        );
        assert!(repo.history(0, None, Some("../outside.md")).is_err());
        let files = repo.commit_files(&merge.id).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, added);
        assert!(repo
            .diff(DiffSource::Commit { id: merge.id }, added)
            .unwrap()
            .text
            .contains("+From the side branch"));
    }

    #[test]
    fn git_integration_resolves_markdown_conflicts_and_commits_the_merge() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        git(&root, &["init", "-b", "main"]);
        git(&root, &["config", "user.name", "Lode Test"]);
        git(&root, &["config", "user.email", "lode@example.test"]);
        git(&root, &["config", "core.autocrlf", "false"]);
        let repo = Repo::open(&root).unwrap().unwrap();
        let plan = "Plan ü.md";
        let removed = "Removed.md";
        fs::write(root.join(plan), "# Base\n").unwrap();
        fs::write(root.join(removed), "Original\n").unwrap();
        fs::write(root.join(".gitattributes"), "*.md conflict-marker-size=9\n").unwrap();
        repo.read(&["add", "-A"]).unwrap();
        repo.commit("Initial notes", &repo.status().unwrap().index_key).unwrap();
        git(&root, &["switch", "-c", "incoming"]);
        fs::write(root.join(plan), "# Theirs\n").unwrap();
        fs::write(root.join("Added.md"), "Incoming\n").unwrap();
        fs::remove_file(root.join(removed)).unwrap();
        repo.read(&["add", "-A"]).unwrap();
        repo.commit("Incoming edits", &repo.status().unwrap().index_key).unwrap();
        git(&root, &["switch", "main"]);
        fs::write(root.join(plan), "# Ours\n").unwrap();
        fs::write(root.join("Added.md"), "Local\n").unwrap();
        fs::write(root.join(removed), "Local edits\n").unwrap();
        repo.read(&["add", "-A"]).unwrap();
        repo.commit("Local edits", &repo.status().unwrap().index_key).unwrap();
        assert!(repo.read(&["merge", "--no-edit", "incoming"]).is_err());

        let request = |action| dispatch(&root, serde_json::from_value(action).unwrap());
        let conflict = |path| request(serde_json::json!({"kind": "conflict", "path": path})).unwrap();
        let resolve = |path: &str, snapshot: &serde_json::Value, resolution| request(serde_json::json!({
            "kind": "resolveConflict", "path": path, "key": snapshot["key"], "resolution": resolution
        }));
        let text = |markdown| serde_json::json!({"kind": "text", "markdown": markdown});

        let status = repo.status().unwrap();
        assert!(status.merging && status.in_progress);
        assert_eq!(status.changes.iter().filter(|item| item.conflict).count(), 3);
        assert!(repo.commit_merge(&status.index_key).unwrap_err().contains("Resolve all conflicts"));
        assert!(repo.conflict("../Outside.md").is_err());
        assert!(repo.conflict(".gitattributes").is_err());
        let snapshot = conflict(plan);
        assert_eq!(snapshot["base"], "# Base\n");
        assert_eq!(snapshot["ours"], "# Ours\n");
        assert_eq!(snapshot["theirs"], "# Theirs\n");
        assert_eq!(snapshot["markerSize"], 9);
        let marked = snapshot["working"].as_str().unwrap();
        assert!(resolve(plan, &snapshot, text(marked)).unwrap_err().contains("markers"));
        assert!(resolve(plan, &snapshot, serde_json::json!({"kind": "delete"})).is_err());

        fs::write(root.join(plan), "# External edit\n").unwrap();
        assert!(resolve(plan, &snapshot, text("# Combined\n")).unwrap_err().contains("changed"));
        assert_eq!(fs::read_to_string(root.join(plan)).unwrap(), "# External edit\n");
        let snapshot = conflict(plan);
        let index_lock = root.join(".git/index.lock");
        fs::write(&index_lock, "").unwrap();
        let combined = "# Combined\n\nA note ending without a newline";
        assert!(resolve(plan, &snapshot, text(combined)).unwrap_err().contains("could not stage"));
        assert_eq!(fs::read_to_string(root.join(plan)).unwrap(), combined);
        assert!(conflict(plan)["working"] == combined);
        fs::remove_file(index_lock).unwrap();
        resolve(plan, &conflict(plan), text(combined)).unwrap();
        assert_eq!(git(&root, &["show", &format!(":{plan}")]), combined.as_bytes());

        let added = conflict("Added.md");
        assert!(added["base"].is_null());
        resolve("Added.md", &added, text(added["theirs"].as_str().unwrap())).unwrap();
        let deletion = conflict(removed);
        assert!(deletion["theirs"].is_null());
        resolve(removed, &deletion, serde_json::json!({"kind": "delete"})).unwrap();
        assert!(!root.join(removed).exists());

        let ready = repo.status().unwrap();
        assert!(ready.merging && ready.changes.iter().all(|item| !item.conflict));
        assert!(repo.commit_merge(&status.index_key).unwrap_err().contains("changed"));
        let id = repo.commit_merge(&ready.index_key).unwrap();
        assert!(!repo.status().unwrap().in_progress);
        assert_eq!(utf8(git(&root, &["rev-list", "--parents", "-n", "1", &id])).unwrap().split_whitespace().count(), 3);
    }

    #[test]
    fn git_integration_compares_renamed_notes() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        git(&root, &["init"]);
        git(&root, &["config", "user.name", "Lode Test"]);
        git(&root, &["config", "user.email", "lode@example.test"]);
        let repo = Repo::open(&root).unwrap().unwrap();
        fs::write(root.join("Old.md"), "one\ntwo\nthree\n").unwrap();
        repo.stage("Old.md", true).unwrap();
        repo.commit("Add note", &repo.status().unwrap().index_key).unwrap();
        let old = repo.status().unwrap().head.unwrap();
        git(&root, &["mv", "Old.md", "New.md"]);
        repo.commit("Rename note", &repo.status().unwrap().index_key).unwrap();
        fs::write(root.join("New.md"), "one\ntwo\nchanged\n").unwrap();
        repo.stage("New.md", true).unwrap();
        repo.commit("Edit note", &repo.status().unwrap().index_key).unwrap();
        let new = repo.status().unwrap().head.unwrap();
        let history = repo.history(0, None, Some("New.md")).unwrap();
        assert_eq!(history.iter().map(|commit| commit.path.as_deref().unwrap()).collect::<Vec<_>>(),
            ["New.md", "New.md", "Old.md"]);
        assert_eq!(repo.history(2, None, Some("New.md")).unwrap()[0].id, old);
        let diff = repo.compare_note_paths(&old, "Old.md", &new, "New.md").unwrap();
        assert!(diff.text.contains("-three"));
        assert!(diff.text.contains("+changed"));
        assert!(repo.compare_note_paths(&old, "../Old.md", &new, "New.md").is_err());
        git(&root, &["rm", "New.md"]);
        repo.commit("Delete note", &repo.status().unwrap().index_key).unwrap();
        let deleted = repo.history(0, None, Some("New.md")).unwrap().remove(0);
        assert!(deleted.deleted);
        let diff = repo.compare_note_paths(&old, "Old.md", &deleted.id, "New.md").unwrap();
        assert!(diff.text.contains("-three"));
    }

    #[test]
    fn git_integration_first_publish() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        git(&root, &["init", "--bare", "-b", "main", "remote.git"]);
        git(&root, &["init", "-b", "main", "notes"]);
        let checkout = root.join("notes");
        git(&checkout, &["config", "user.name", "Lode Test"]);
        git(&checkout, &["config", "user.email", "lode@example.test"]);
        let mut repo = Repo::open(&checkout).unwrap().unwrap();
        repo.allow_file_remote = true;
        fs::write(checkout.join("Note.md"), "First backup\n").unwrap();
        repo.stage("Note.md", true).unwrap();
        repo.commit("First backup", &repo.status().unwrap().index_key).unwrap();
        let head = repo.status().unwrap().head.unwrap();
        let remote = root.join("remote.git");
        let url = remote.to_str().unwrap();
        let preview = serde_json::to_value(repo.first_publish_preview(url).unwrap()).unwrap();
        assert_eq!(preview["head"], head);
        assert_eq!(preview["files"][0], "Note.md");
        let first = repo.first_publish(url, "main", &head).unwrap();
        assert_eq!(first.message, "Published to lode-backup/main.");
        assert!(first.pushed);
        assert_eq!(repo.status().unwrap().upstream.as_deref(), Some("lode-backup/main"));

        git(&checkout, &["branch", "--unset-upstream"]);
        assert!(!repo.first_publish(url, "main", &head).unwrap().pushed);
        git(&checkout, &["branch", "--unset-upstream"]);
        fs::write(checkout.join("Note.md"), "Different commit\n").unwrap();
        repo.stage("Note.md", true).unwrap();
        repo.commit("Different commit", &repo.status().unwrap().index_key).unwrap();
        let different = repo.status().unwrap().head.unwrap();
        assert!(repo.first_publish(url, "main", &different).unwrap_err().contains("already has branches"));
        let remote_head = utf8(git(&remote, &["rev-parse", "main"])).unwrap();
        assert_eq!(remote_head.trim(), head);
    }

    #[test]
    fn git_integration_sync_fast_forwards_and_rejects_unsafe_updates() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        let first = root.join("first");
        let second = root.join("second");
        let remote = root.join("remote.git");
        git(&root, &["init", "--bare", "-b", "main", "remote.git"]);
        git(&root, &["init", "-b", "main", "first"]);
        git(
            &first,
            &["remote", "add", "origin", remote.to_str().unwrap()],
        );

        let author = |root: &Path| {
            git(root, &["config", "user.name", "Lode Test"]);
            git(root, &["config", "user.email", "lode@example.test"]);
        };
        let write_commit = |repo: &Repo<'_>, text: &str| {
            fs::write(repo.root.join("Note.md"), text).unwrap();
            repo.stage("Note.md", true).unwrap();
            repo.commit(text, &repo.status().unwrap().index_key)
                .unwrap();
        };
        author(&first);
        let mut first_repo = Repo::open(&first).unwrap().unwrap();
        write_commit(&first_repo, "Initial\n");
        git(
            &first,
            &[
                "-c",
                "protocol.file.allow=always",
                "push",
                "-u",
                "origin",
                "main",
            ],
        );
        git(
            &root,
            &[
                "-c",
                "protocol.file.allow=always",
                "clone",
                "--",
                remote.to_str().unwrap(),
                "second",
            ],
        );
        author(&second);
        let mut second_repo = Repo::open(&second).unwrap().unwrap();
        assert!(first_repo
            .sync_target()
            .unwrap_err()
            .contains("HTTPS or SSH"));
        first_repo.allow_file_remote = true;
        second_repo.allow_file_remote = true;
        let first_target = first_repo.sync_target().unwrap();
        let second_target = second_repo.sync_target().unwrap();
        assert_eq!(
            second_repo.sync(&second_target).unwrap(),
            "Already up to date."
        );
        write_commit(&first_repo, "Updated upstream\n");
        assert!(matches!(
            first_repo.transfer(&first_target, Direction::PullOnly).unwrap(),
            SyncOutcome::Complete { message: "Local branch is ahead. No changes pulled.", .. }
        ));
        assert_eq!(first_repo.status().unwrap().ahead, 1);
        fs::write(first.join("Private draft.md"), "Leave this uncommitted").unwrap();
        let preview = serde_json::to_value(first_repo.publish_preview().unwrap()).unwrap();
        assert!(preview["changes"].as_str().unwrap().contains("Note.md"));
        assert_eq!(preview["pending"][0]["path"], "Private draft.md");
        let local = preview["localHead"].as_str().unwrap();
        let remote_path = remote;
        let remote = preview["remoteHead"].as_str().unwrap();
        assert!(matches!(first_repo.publish(&first_target, remote, remote), Err(error) if error.contains("branch changed")));
        git(&remote_path, &["update-ref", "-d", "refs/heads/main"]);
        assert!(first_repo.push_commit(&first_target, local, remote).is_err());
        let refs = utf8(git(&remote_path, &["for-each-ref", "refs/heads/main"])).unwrap();
        assert!(refs.is_empty());
        git(&remote_path, &["update-ref", "refs/heads/main", remote]);
        let comparison = first_repo.diff(DiffSource::Compare { from: remote.into(), to: local.into(), from_path: None, to_path: None }, "Note.md").unwrap();
        assert!(comparison.text.contains("+Updated upstream"));
        assert!(comparison.text.contains("-Initial"));
        assert!(matches!(
            first_repo.publish(&first_target, local, remote).unwrap(),
            SyncOutcome::Complete { message: "Pushed local commits.", pushed: true, .. }
        ));
        assert_eq!(first_repo.status().unwrap().ahead, 0);
        assert!(first.join("Private draft.md").is_file());
        fs::remove_file(first.join("Private draft.md")).unwrap();
        assert!(matches!(
            second_repo.transfer(&second_target, Direction::PushOnly).unwrap(),
            SyncOutcome::Complete { message: "Upstream is ahead. No commits pushed.", .. }
        ));
        assert_eq!(second_repo.status().unwrap().behind, 1);
        let review = serde_json::to_value(second_repo.review_branches().unwrap()).unwrap();
        assert_eq!(review["upstream"].as_array().unwrap().len(), 1);
        assert!(review["local"].as_array().unwrap().is_empty());
        git(&second, &["config", "branch.main.merge", "refs/heads/deleted"]);
        assert!(second_repo.status().unwrap().upstream_missing);
        assert_eq!(second_repo.remote_branches().unwrap(), ["refs/remotes/origin/main"]);
        second_repo.connect_upstream("main", "refs/remotes/origin/main").unwrap();
        assert_eq!(second_repo.sync_target().unwrap(), second_target);
        fs::write(second.join("Scratch.md"), "Leave this local").unwrap();
        assert!(matches!(
            second_repo.transfer(&second_target, Direction::PullOnly).unwrap(),
            SyncOutcome::Skipped { changed_files: 1, .. }
        ));
        assert!(second_repo
            .sync(&second_target)
            .unwrap_err()
            .contains("project changes"));
        fs::remove_file(second.join("Scratch.md")).unwrap();
        assert!(matches!(
            second_repo.transfer(&second_target, Direction::PullOnly).unwrap(),
            SyncOutcome::Complete { message: "Pulled upstream changes.", .. }
        ));
        assert_eq!(
            fs::read_to_string(second.join("Note.md")).unwrap().trim(),
            "Updated upstream"
        );
        write_commit(&first_repo, "First edit\n");
        write_commit(&second_repo, "Second edit\n");
        first_repo.sync(&first_target).unwrap();
        let second_head = second_repo.status().unwrap().head;
        for direction in [Direction::PullOnly, Direction::PushOnly, Direction::TwoWay] {
            assert!(matches!(
                second_repo.transfer(&second_target, direction).unwrap(),
                SyncOutcome::Paused { ahead: Some(1), behind: Some(1), .. }
            ));
        }
        assert!(second_repo
            .sync(&second_target)
            .unwrap_err()
            .contains("diverged"));
        let status = second_repo.status().unwrap();
        assert_eq!(status.head, second_head);
        assert_eq!((status.ahead, status.behind), (1, 1));
        assert_eq!(
            fs::read_to_string(second.join("Note.md")).unwrap().trim(),
            "Second edit"
        );
        let preview = serde_json::to_value(second_repo.publish_preview().unwrap()).unwrap();
        assert_eq!(preview["collisions"][0], "Note.md");
        let local = preview["localHead"].as_str().unwrap();
        let upstream = preview["remoteHead"].as_str().unwrap();
        assert!(second_repo.merge_reviewed(&second_target, upstream, upstream).unwrap_err().contains("branch changed"));
        assert_eq!(second_repo.merge_reviewed(&second_target, local, upstream).unwrap(), "Review the merge conflicts.");
        assert!(second_repo.status().unwrap().merging);
        assert!(second_repo.status().unwrap().changes.iter().any(|file| file.conflict));
        git(&second, &["merge", "--abort"]);
        git(&second, &["remote", "set-url", "origin", "https://example.test/other.git"]);
        assert!(matches!(
            second_repo.transfer(&second_target, Direction::PushOnly).unwrap(),
            SyncOutcome::Paused { message, .. } if message.contains("branch or remote changed")
        ));
    }
}
