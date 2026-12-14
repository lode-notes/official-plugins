# Official Lode plugins

Source code and the download catalog for plugins maintained by [Lode](https://github.com/lode-notes/lode).

The [official catalog](catalog.json) is empty. There’s nothing to install from **Settings → Official plugins → Browse official** yet.

- [Lode AI](lode-ai/) (source available): Ask a local or cloud AI provider about notes or search results on Windows, Linux, and macOS. The plugin README has build and local testing instructions.

Looking for third-party plugins? See the [community catalog](https://github.com/lode-notes/community-plugins).

## Release a plugin

1. Keep each plugin in its own directory with its manifest, code, package instructions, license, and tests. Run its checks and bump its manifest version.
2. Tag the release as `<folder>-v<manifest-version>` (for example, `lode-ai-v0.1.0`). The plugin's workflow publishes a `.lode-plugin` and a matching `catalog-entry.json` to GitHub Releases. All official assets are hosted in this repository.
3. Verify the released package checksum and add or replace its entry in the root `catalog.json` on `main`. Refreshing the in-app catalog then offers that version. To block a faulty package, add its SHA-256 to `blocked`.

Never replace a released asset in place. The index pins the release tag, asset filename, and SHA-256. Use a new version and tag for changes.
