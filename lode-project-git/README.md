# Project Git

Review Git history and working or staged diffs, stage changes, commit, and sync an open Lode project. The plugin uses the Git installed on your desktop.

Install from **Settings → Official plugins → Browse official**. Enable Project Git for the project and allow project changes to restore note revisions, stage, commit, and sync. Open the repository root and run **Open Project Git**. The palette also offers note-specific diff and history commands.

In the plugin's settings, choose whether **Open Project Git** starts in **Changes** or **History** and whether long diff lines wrap. Note-specific commands still open the view they name.

In project or note history, select a commit and choose **Copy commit ID** to copy its full ID to the clipboard.

To restore an existing note, select a commit in **Open Git history for current note** and choose **Restore this revision**. Review the changes from the current note to the selected revision, then confirm **Restore note**. In **Compare two commits**, inspect both paths and commit IDs and choose which revision to restore. In project-wide **History**, select the Markdown file in the commit first. Lode saves the previous note content in File Recovery. The restore applies to the working copy. Stage and commit it when you want to record it in Git.

In **Changes**, choose **Resolve** beside a conflicted Markdown note. Compare **Ours** and **Theirs**, then edit **Result**, use one version, or accept a deletion when a side deleted the note. **Save and stage resolution** stages the result and keeps the previous working text in File Recovery. After resolving all files in a merge, review the staged list and select **Commit merge**. Continue rebases, cherry-picks, and reverts in Git after staging their resolutions. In-app editing requires a Lode build with conflict resolution support and accepts regular UTF-8 Markdown versions up to 512 KiB each.

Lode authorizes the native helper for the current project and official release. The helper exposes the panel’s Git operations and keeps Git’s repository validation, path checks, and fast-forward rules. Confirm the upstream branch and URL before syncing.

Use **Review and push…** to fetch the upstream and inspect outgoing commits, file changes, possible collisions, and ignored paths. Use **Changes** to stage and commit the files you want to send. A reviewed push sends the displayed commit and leaves uncommitted files local.

For a new remote, choose **Publish to an empty remote…** and review the destination before publishing. To recover a remote copy, clone it into a separate folder from Lode’s desktop project picker. See [clone, recovery, and sync status in Lode Docs](https://docs.lodenotes.com/workflows/git/).

## Commit after editing pauses

On a compatible desktop build, open **Project Git** and enable **Commit saved notes after editing pauses**. With project write access, Lode groups saved editor changes into a local commit after 30 seconds without a save. It only commits tracked notes you edited while the project was open. Give new notes a first manual commit. Attachments, deletions, and changes made outside the editor are left for manual review.

The setting is off by default and is saved on this device for the project and the branch where you turned it on. Automatic commits pause while files are staged, during another Git operation such as a merge, and on other branches. If an attempt pauses or fails, the panel shows why and lets you retry. Closing the project cancels the pending attempt; saved edits remain on disk. Use the separate backup schedule if you also want commits pushed to a remote.

## Schedule free Git backups

Open **Project Git → Automatic sync** in a compatible Lode desktop build. Choose **Push only** to back up commits to your Git remote, **Pull only** to receive upstream commits, or **Two-way** to fast-forward either branch. Choose an interval, select **Enable schedule**, and confirm the branch, upstream, and remote URL. The panel shows the next run, last attempt, last successful run, last pushed commit, and last checked remote commit. **Run now** uses your saved direction.

The free schedule runs on your device while the project is open and uses Git and credentials you provide. Commit the files you want included, either manually or with automatic commits for tracked notes. Runs skip uncommitted changes and pause on diverged branches or a changed destination. Reconcile divergent histories in Git before reviewing and resuming the schedule. Projects linked to Lode Sync use a separate folder for Git backups.

## Build and verify

Run `npm ci` and `npm test`. Run `cargo test --manifest-path native/Cargo.toml --locked` with Git on your PATH to test real Git operations in disposable repositories. Build each native helper in release mode and name it as shown in the release workflow. Run `npm run build -- helpers` to generate the package and catalog entry. Use `node build.mjs helpers --local` for a single-platform test package.

The plugin requires a Lode build with the official Project Git bridge. To exercise the installed panel with Lode’s browser fixture, set `LODE_TEST_PROJECT_GIT_PACKAGE` to the built package and `LODE_TEST_PROJECT_GIT_ONLY=1`, then run `npm run check:bases-browser` from the Lode checkout. Repeat with `LODE_TEST_PROJECT_GIT_READ_ONLY=1` to check the panel with write access denied.
