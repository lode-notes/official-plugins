# Official Lode plugins

Source code and the download catalog for plugins maintained by [Lode](https://github.com/lode-notes/lode).

Install plugins from the [official catalog](catalog.json) in **Settings → Official plugins → Browse official**.

- [Lode AI](lode-ai/) opens a local or cloud AI provider for questions about notes or search results on desktop builds with Plugin API 15.
- [Zotero Citations](lode-zotero/) autocompletes Zotero citations and exports Markdown or CSL JSON bibliographies on desktop builds with Plugin API 15.
- [Linked Glossaries](lode-glossaries/) shows definitions from linked glossary notes inline in Reading view and Live Preview on desktop builds with Plugin API 15.
- [Bases Map](lode-bases-map/) plots notes from a Base on an offline world map on desktop builds with Plugin API 15.
- [Writing Completions](lode-completions/) completes words from the current note, suggests project terminology, and expands Markdown snippets offline on desktop builds with Plugin API 15.

Looking for third-party plugins? See the [community catalog](https://github.com/lode-notes/community-plugins).

## Release a plugin

1. Keep each plugin in its own directory with its manifest, code, package instructions, license, and tests. Run its checks and bump its manifest version.
2. Tag the release as `<folder>-v<manifest-version>` (for example, `lode-ai-v0.1.0`). The plugin's workflow publishes a `.lode-plugin` and a matching `catalog-entry.json` to GitHub Releases. All official assets are hosted in this repository.
3. Verify the released package checksum and add or replace its entry in the root `catalog.json` on `main`. Refreshing the in-app catalog then offers that version. To block a faulty package, add its SHA-256 to `blocked`.

Never replace a released asset in place. The index pins the release tag, asset filename, and SHA-256. Use a new version and tag for changes.
