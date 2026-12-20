use super::{check_oid, check_path, read_output, run, utf8, Repo, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, Permissions},
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};

const TEXT_LIMIT: u64 = 512 * 1024;
const STALE: &str =
    "This conflict changed on disk or in Git. Reopen it to review the current versions.";

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Resolution {
    Text { markdown: String },
    Delete,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Conflict<'a> {
    path: &'a str,
    key: String,
    base: Option<String>,
    ours: Option<String>,
    theirs: Option<String>,
    working: Option<String>,
    marker_size: usize,
}

#[derive(Default)]
struct Stages {
    raw: String,
    base: Option<String>,
    ours: Option<String>,
    theirs: Option<String>,
}

fn markdown(bytes: Vec<u8>, truncated: bool) -> Result<String> {
    if truncated {
        return Err("In-app conflict resolution supports Markdown versions up to 512 KiB.".into());
    }
    String::from_utf8(bytes)
        .ok()
        .filter(|text| !text.contains('\0'))
        .ok_or_else(|| "This conflict does not contain UTF-8 Markdown text.".into())
}

fn working_note(file: &Path) -> Result<Option<(String, Permissions)>> {
    let parent = file.parent().ok_or("Select a note inside the project.")?;
    if !parent.is_dir() || dunce::canonicalize(parent).ok().as_deref() != Some(parent) {
        return Err("The conflict needs a regular project folder.".into());
    }
    let metadata = match fs::symlink_metadata(file) {
        Ok(info) if info.is_file() && dunce::canonicalize(file).ok().as_deref() == Some(file) => {
            info
        }
        Ok(_) => return Err("The working copy must be a regular Markdown file.".into()),
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    let mut source = File::open(file).map_err(|error| error.to_string())?;
    let (bytes, truncated) = read_output(&mut source, TEXT_LIMIT)?;
    Ok(Some((markdown(bytes, truncated)?, metadata.permissions())))
}

fn conflict_key(stages: &Stages, working: Option<&str>) -> String {
    let mut digest = Sha256::new();
    digest.update(stages.raw.as_bytes());
    digest.update([u8::from(working.is_some())]);
    digest.update(working.unwrap_or_default().as_bytes());
    format!("{:x}", digest.finalize())
}

fn has_markers(text: &str, size: usize) -> bool {
    text.split(['\r', '\n']).any(|line| {
        ['<', '>', '|'].iter().any(|&marker| {
            let tail = line.trim_start_matches(marker);
            line.len() - tail.len() == size && (tail.is_empty() || tail.starts_with(' '))
        })
    })
}

impl Repo<'_> {
    fn conflict_stages(&self, path: &str) -> Result<Stages> {
        check_path(path)?;
        if !path.to_ascii_lowercase().ends_with(".md") {
            return Err("Select a conflicted Markdown note.".into());
        }
        let raw = utf8(self.read(&["ls-files", "--unmerged", "-z", "--", path])?)?;
        if raw.is_empty() {
            return Err("This note no longer has a Git conflict. Refresh Git status.".into());
        }
        let mut stages = Stages::default();
        let invalid = "This conflict does not contain regular Markdown files at that path.";
        for record in raw.split_terminator('\0') {
            let (fields, name) = record.split_once('\t').ok_or(invalid)?;
            let mut fields = fields.split(' ');
            let mode = fields.next().ok_or(invalid)?;
            let id = fields.next().ok_or(invalid)?;
            let stage = match fields.next() {
                Some("1") => &mut stages.base,
                Some("2") => &mut stages.ours,
                Some("3") => &mut stages.theirs,
                _ => return Err(invalid.into()),
            };
            if name != path
                || !matches!(mode, "100644" | "100755")
                || stage.is_some()
                || fields.next().is_some()
            {
                return Err(invalid.into());
            }
            check_oid(id)?;
            *stage = Some(id.into());
        }
        stages.raw = raw;
        Ok(stages)
    }

    fn conflict_marker_size(&self, path: &str) -> Result<usize> {
        let attributes =
            utf8(self.read(&["check-attr", "-z", "conflict-marker-size", "--", path])?)?;
        Ok(attributes
            .split('\0')
            .nth(2)
            .and_then(|value| value.parse::<usize>().ok())
            .filter(|&size| size > 0)
            .unwrap_or(7))
    }

    pub(super) fn conflict<'a>(&self, path: &'a str) -> Result<Conflict<'a>> {
        let stages = self.conflict_stages(path)?;
        let working = working_note(&self.root.join(path))?.map(|(text, _)| text);
        let read_blob = |id: Option<&str>| -> Result<Option<String>> {
            id.map(|oid| {
                let (bytes, truncated) = run(
                    self.command().args(["cat-file", "blob", oid]),
                    TEXT_LIMIT,
                    false,
                )?;
                markdown(bytes, truncated)
            })
            .transpose()
        };
        Ok(Conflict {
            path,
            key: conflict_key(&stages, working.as_deref()),
            base: read_blob(stages.base.as_deref())?,
            ours: read_blob(stages.ours.as_deref())?,
            theirs: read_blob(stages.theirs.as_deref())?,
            working,
            marker_size: self.conflict_marker_size(path)?,
        })
    }

    pub(super) fn resolve_conflict(
        &self,
        path: &str,
        key: &str,
        resolution: Resolution,
    ) -> Result<()> {
        let stages = self.conflict_stages(path)?;
        let file = self.root.join(path);
        let working = working_note(&file)?;
        let before = working.as_ref().map(|(text, _)| text.as_str());
        if key != conflict_key(&stages, before) {
            return Err(STALE.into());
        }
        let next = match &resolution {
            Resolution::Text { markdown } => {
                if markdown.len() as u64 > TEXT_LIMIT || markdown.contains('\0') {
                    return Err("Use UTF-8 Markdown up to 512 KiB for the result.".into());
                }
                if has_markers(markdown, self.conflict_marker_size(path)?) {
                    return Err("Remove the remaining conflict markers before saving.".into());
                }
                Some(markdown.as_str())
            }
            Resolution::Delete if stages.ours.is_none() || stages.theirs.is_none() => None,
            Resolution::Delete => return Err("Neither version deleted this note.".into()),
        };
        if next != before {
            let temp = next
                .map(|text| {
                    write_result(&file, text, working.as_ref().map(|(_, mode)| mode.clone()))
                })
                .transpose()?;
            if self.conflict_stages(path)?.raw != stages.raw
                || working_note(&file)?.as_ref().map(|(text, _)| text.as_str()) != before
            {
                return Err(STALE.into());
            }
            match temp {
                Some(temp) => {
                    temp.persist(&file).map_err(|error| error.to_string())?;
                }
                None => fs::remove_file(&file).map_err(|error| error.to_string())?,
            }
        }
        if self.conflict_stages(path)?.raw != stages.raw
            || working_note(&file)?.as_ref().map(|(text, _)| text.as_str()) != next
        {
            return Err(STALE.into());
        }
        self.read(&["add", "-A", "--", path]).map_err(|error|
            format!("The result is in the working tree, but Git could not stage it. Reopen the conflict to retry.\n{error}"))?;
        Ok(())
    }

    pub(super) fn commit_merge(&self, index_key: &str) -> Result<String> {
        let status = self.status()?;
        if !status.merging || status.detached {
            return Err("There is no merge to commit on this branch.".into());
        }
        if status.changes.iter().any(|file| file.conflict) {
            return Err("Resolve all conflicts before committing the merge.".into());
        }
        if status.index_key != index_key {
            return Err(
                "The staged changes or merge changed. Refresh Git status before committing.".into(),
            );
        }
        self.read(&["commit", "--no-edit", "--no-verify", "--no-gpg-sign"])?;
        Ok(utf8(self.read(&["rev-parse", "--short", "HEAD"])?)?
            .trim()
            .into())
    }
}

fn write_result(
    file: &Path,
    text: &str,
    permissions: Option<Permissions>,
) -> Result<tempfile::NamedTempFile> {
    let parent: PathBuf = file
        .parent()
        .ok_or("Select a note inside the project.")?
        .into();
    let mut temp = tempfile::Builder::new()
        .prefix(".lode-git-")
        .tempfile_in(parent)
        .map_err(|error| error.to_string())?;
    temp.write_all(text.as_bytes())
        .map_err(|error| error.to_string())?;
    if let Some(permissions) = permissions {
        temp.as_file()
            .set_permissions(permissions)
            .map_err(|error| error.to_string())?;
    }
    temp.as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    Ok(temp)
}
