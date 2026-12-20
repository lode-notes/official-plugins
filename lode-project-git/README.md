# Project Git

Review Git history and working or staged diffs, stage changes, commit, and sync an open Lode project. The plugin uses the Git installed on your desktop.

Install from **Settings → Official plugins → Browse official**. Enable Project Git for the project and allow the project changes permissions for staging, committing, and syncing. Open the repository root and run **Open Project Git**. The palette also offers note-specific diff and history commands.

Lode authorizes the native helper for the current project and official release. The helper exposes the panel’s Git operations and keeps Git’s repository validation, path checks, and fast-forward rules. Confirm the upstream branch and URL before syncing.

## Schedule free Git backups

Open **Project Git → Automatic sync** in a compatible Lode desktop build. Choose **Push only** to back up commits to your Git remote, **Pull only** to receive upstream commits, or **Two-way** to fast-forward either branch. Choose an interval, select **Enable schedule**, and confirm the branch, upstream, and remote URL. The panel shows the next run and last result. **Run now** uses your saved direction.

The free schedule runs on your device while the project is open and uses Git and credentials you provide. Stage and commit the files you want included. Runs skip uncommitted changes and pause on diverged branches or a changed destination. Reconcile divergent histories in Git before reviewing and resuming the schedule. Projects linked to Lode Sync use a separate folder for Git backups.

## Build and verify

Run `npm ci` and `npm test`. Run `cargo test --manifest-path native/Cargo.toml --locked` with Git on your PATH to test real Git operations in disposable repositories. Build each native helper in release mode and name it as shown in the release workflow. Run `npm run build -- helpers` to generate the package and catalog entry. Append `--local` for a single-platform test package.

The plugin requires a Lode build with the official Project Git bridge. To exercise the installed panel with Lode’s browser fixture, set `LODE_TEST_PROJECT_GIT_PACKAGE` to the built package and run `npm run check:bases-browser` from the Lode checkout.
