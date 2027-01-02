# Note Remote

Link one Markdown note to an existing file in a GitHub repository, without syncing or publishing the entire project. This optional desktop plugin uses Plugin API 15 and has no native helper or runtime dependencies.

## Use

1. Open a note and choose **Note Remote** in the command palette or note context menu.
2. Enter the repository (`owner/name`), branch, and existing Markdown file path. Enter a GitHub personal access token scoped to that repository (fine-grained **Contents: Read and write** for push; read access for checking and pulling). Save the destination.
3. Choose **Check revisions** to see both full note revisions. **Push local revision** replaces the remote file; **Pull remote revision** replaces the local note. **Sync** chooses the direction only when one revision has changed since the last agreement. When both differ or no baseline exists, review and choose a direction explicitly.
4. Open the dialog again to check future revisions. **Unlink** only removes the remembered destination; **Forget token** removes the project’s device credential.

To exchange a note with another Lode workspace, link a note in each workspace to the same existing GitHub file and establish a matching baseline. Check and sync on demand from either workspace. Bindings are device-local and tied to the project and note path; re-link after moving or renaming a note or moving to another device. Tokens stay in the device secret store and may need to be entered again after plugin updates.

No automatic uploads, background jobs, or attachment transfers occur. Markdown (including frontmatter and links) is transferred unchanged. Only existing UTF-8 `.md` files up to 512 KiB on github.com are supported; Gists, new remote files, and direct workspace-to-workspace connections are not supported. GitHub's file SHA guards remote updates, and the Lode note update API guards local overwrites. If a revision changes after inspection, check again instead of overwriting it.

## Development

Run `npm ci`, `npm test`, and `npm run build`. The package is written under `dist/`. Smoke-test in a disposable desktop project with a test repository before publishing.
