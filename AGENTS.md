# Working on official Lode plugins

- Keep each plugin in its own top-level `lode-<name>` directory. Use the [release guide](README.md#release-a-plugin) for the folder and build conventions and the [Plugin SDK guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md) for API contracts.
- Use Plugin API v15 for new packages and keep a plugin's manifest ID and folder name stable across updates. Request the permissions the plugin uses and test denied grants and the platforms the manifest advertises.
- Run `npm ci`, `npm test`, and `npm run build` in the plugin folder. Native plugins also need the tests and helper build described in their README. Smoke-test the package with a compatible Lode build and report what you verified.
- Merge a new, ready-to-release plugin or a higher `version` in `manifest.json` to `main`. GitHub Actions discovers the folder, runs checks, packages the plugin, creates its release, and updates the official catalog. Keep unfinished first releases on a branch and put version bumps in the change that is ready to ship.
- Verify the release and its `catalog-v1.6.json` listing after the workflow completes. Keep `catalog.json` on releases compatible with older Lode builds. Use a higher version to change a published package. To withdraw a faulty package, add its SHA-256 to the `blocked` array in both catalogs.
