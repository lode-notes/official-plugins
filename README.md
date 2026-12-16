# Official Lode plugins

Source, tests, and releases for downloadable plugins maintained by Lode. In Lode Desktop, open **Settings → Official plugins → Browse official**. Lode checks the package against this repository's catalog and asks for project access when you enable it.

| Plugin | Platforms | Description |
| --- | --- | --- |
| [Lode AI](lode-ai/) | Windows, Linux, macOS | Ask a local or cloud AI provider about selected notes or search results. |
| [Project Terminal](lode-terminal/) | Windows, Linux, macOS | Open an interactive shell in the current project folder. |
| [Recipe Cards](lode-recipes/) | Windows, Linux, macOS | Scale recipe ingredient quantities in Markdown preview. |
| [Runbooks](lode-runbooks/) | Windows, Linux, macOS | Work through reusable Markdown checklists with per-step countdown timers. |

Community authors publish in their own repositories and submit listings to [Lode Community Plugins](https://github.com/lode-notes/community-plugins). The bundled tools and plugin host remain in the [Lode application repository](https://github.com/lode-notes/lode).

For new contributions, consult the [Plugin SDK](https://github.com/lode-notes/lode/tree/main/packages/plugin-sdk), [compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/), and [Obsidian migration guide](https://docs.lodenotes.com/settings/migrate-obsidian-plugin/). Build new releases with Plugin API v15. Declare mobile support after testing each supported phone platform. The current official packages listed above are desktop-only.

## Release a plugin

1. Keep each plugin in its own directory with its manifest, code, package instructions, license, and tests. Run its checks and bump its manifest version.
2. Tag the release as `<folder>-v<manifest-version>` (for example, `lode-ai-v0.2.0`). The plugin's workflow publishes a `.lode-plugin` and a matching `catalog-entry.json` to GitHub Releases. All official assets are hosted in this repository.
3. Verify the released package checksum and add or replace its entry in the root `catalog.json` on `main`. Refreshing the in-app catalog then offers that version. To block a faulty package, add its SHA-256 to `blocked`.

Never replace a released asset in place. The index pins the release tag, asset filename, and SHA-256. Use a new version and tag for changes.
