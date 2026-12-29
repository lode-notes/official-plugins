# Official Lode plugins

Source code and the download catalog for plugins maintained by [Lode](https://github.com/lode-notes/lode).

Install plugins from the [official catalog](catalog.json) in **Settings → Official plugins → Browse official**.

- [Lode AI](lode-ai/) connects to a local or hosted model for questions about your notes on desktop. Compatible development builds also offer folder-scoped MCP access with read-only search and optional proposals you review in Lode.
- [Zotero Citations](lode-zotero/) autocompletes Zotero citations and exports Markdown or CSL JSON bibliographies on desktop builds with Plugin API 15.
- [Linked Glossaries](lode-glossaries/) shows definitions from linked glossary notes inline in Reading view and Live Preview on desktop builds with Plugin API 15.
- [Lode Images](lode-image-grids/) arranges Markdown image grids and crops, rotates, resizes, redacts, converts, and compresses attachments offline on desktop builds with Plugin API 15.
- [Lode Writing Tools](lode-spell-check/) checks spelling, completes words and project terms, and expands Markdown snippets offline in Source and Live Preview on desktop builds with Plugin API 15.
- [Code Block Navigation](lode-code-block-navigation/) adds offline Vim motions, syntax text objects, code outlines, and folding for JavaScript, JSX, TypeScript, TSX, Python, and Rust fences on compatible desktop builds. It also adds Markdown heading and section navigation.
- [Bases Map](lode-bases-map/) plots notes from a Base on an offline world map on desktop builds with Plugin API 15.
- [Tasks and Planning](lode-tasks-planning/) provides an offline planner, calendar, live task queries, and editable Kanban boards in Markdown notes on desktop and mobile.
- [Project Review](lode-project-review/) brings broken links, overdue tasks, and suggested note links into an offline review queue on compatible desktop builds.
- [Meeting Notes](lode-meeting-notes/) creates and reopens Markdown notes from local calendar exports on desktop.
- [Flashcard Review](lode-flashcards/) creates Markdown flashcards and schedules offline spaced repetition on desktop and mobile.
- [Import & Capture](lode-import-inbox/) reviews file conversions from a watched folder, previews and imports note exports, and browses read-only external folders beside the desktop editor. The project inbox also works on mobile.
- [Recipe Cards](lode-recipes/) renders Markdown recipe cards and scales ingredient quantities on desktop.
- [Runbooks](lode-runbooks/) renders step-by-step guides from Markdown notes on desktop.
- [Reading Highlight Sync](lode-reading-highlight-sync/) watches a project folder for KOReader JSON exports and merges highlights into Markdown on desktop and mobile.
- [Auto-scroll Reading](lode-auto-scroll-reading/) scrolls rendered notes at an adjustable pace and mirrors the text for teleprompter use on desktop and mobile.
- [Project Publish](lode-project-publish/) exports a searchable website on desktop and mobile and offers live browser previews on compatible desktop builds.
- [Pandoc Export](lode-pandoc-export/) converts notes to Word, EPUB, PowerPoint, and more using an installed copy of Pandoc on desktop.
- [Offline Charts](lode-offline-charts/) creates bar, line, and scatter charts from Markdown tables and project CSV or TSV files on desktop and mobile.
- [IronCalc Spreadsheets](lode-ironcalc-spreadsheets/) edits Excel workbooks, CSV, and TSV files offline on desktop.
- [Visual Workspace](lode-visual-workspace/) opens note graphs and property boards and creates, edits, or embeds JSON Canvas files on desktop and mobile.
- [Excalidraw](lode-excalidraw/) edits and embeds standalone and Markdown-wrapped drawings offline on desktop.
- [Project Git](lode-project-git/) reviews diffs and history, stages and commits changes, and adds Markdown conflict resolution and scheduled backups on compatible Lode desktop builds with Git installed.
- [Project Terminal](lode-terminal/) opens an interactive shell in the current project folder on desktop.
- [Ebook Reader](lode-ebook-reader/) opens DRM-free EPUBs on desktop with chapter filters, reading position, and searchable passage links on compatible builds.
- [Document Preview](lode-document-preview/) opens formatted, read-only RTF attachments offline on desktop builds with Plugin API 15.
- [Audio Transcription](lode-audio-transcription/) transcribes recordings on your desktop with Whisper, saves searchable WebVTT transcripts, and highlights cues during playback. After setup it works offline without uploading your recordings. See the plugin guide for package availability.

See [Lode Docs](https://docs.lodenotes.com/settings/plugins/#downloadable-official-plugins) for installation and platform requirements, or browse the [community catalog](https://github.com/lode-notes/community-plugins) for third-party plugins.

## Release a plugin

1. Add a top-level `lode-<name>` folder with `manifest.json`, `package.json`, `package-lock.json`, source, tests, and a license. Set the manifest's first version, such as `0.1.0`. For updates, keep the folder and manifest ID and increment `version` in `manifest.json` when the changes are ready to ship.
2. Run `npm ci`, `npm test`, and `npm run build` in the plugin folder. The build writes one `.lode-plugin` and a matching `catalog-entry.json` into `dist/`. Use `<folder>-v<manifest-version>` as the entry's tag. Smoke-test the package with a compatible Lode build before merging to `main`.
3. On `main`, the [Official plugins workflow](.github/workflows/official-plugins.yml) discovers changed plugins and runs their builds and tests. For a new plugin or higher version, it creates the tag and GitHub Release, verifies the uploaded package, and commits the listing to `catalog.json`. An already listed version stays as published. Users can click **Refresh catalog** in **Settings → Official plugins**.

Native plugins use a single Rust binary named `<prefix>-helper` in `native/`, with a checked-in `Cargo.lock`. The workflow tests and builds it on the five supported desktop targets and passes their files to `npm run build -- helpers`. See [Pandoc Export](lode-pandoc-export/) or [Project Git](lode-project-git/) for an example.

Rerun a failed workflow to retry the same commit. If GitHub rejects a tag for an older commit after workflow changes, run **Official plugins** from the Actions tab on the latest `main`. Supply a folder to check just that plugin. If a release already exists, the workflow uses its uploaded assets when it needs to recover a missing catalog entry.

Use a new version for changes to a published package. The index pins the release tag, asset filename, and SHA-256. To withdraw a faulty release, add the published checksum to the `blocked` array in `catalog.json`.
