# Project Git

Review Git history and working or staged diffs, stage changes, commit, and sync an open Lode project. The plugin uses the Git installed on your desktop.

Install from **Settings → Official plugins → Browse official**. Enable Project Git for the project and allow the project changes permissions for staging, committing, and syncing. Open the repository root and run **Open Project Git**. The palette also offers note-specific diff and history commands.

Lode authorizes the native helper for the current project and official release. The helper exposes the panel’s Git operations and keeps Git’s repository validation, path checks, and fast-forward rules. Confirm the upstream branch and URL before syncing.

## Build and verify

Run `npm ci` and `npm test`. Run `cargo test --manifest-path native/Cargo.toml --locked` with Git on your PATH to test real Git operations in disposable repositories. Build each native helper in release mode and name it as shown in the release workflow. Run `npm run build -- helpers` to generate the package and catalog entry. Append `--local` for a single-platform test package.

The plugin requires a Lode build with the official Project Git bridge. To exercise the installed panel with Lode’s browser fixture, set `LODE_TEST_PROJECT_GIT_PACKAGE` to the built package and run `npm run check:bases-browser` from the Lode checkout.
