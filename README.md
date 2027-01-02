# Official Lode plugins

Source code and the download catalog for plugins maintained by [Lode](https://github.com/lode-notes/lode).

**Contributions welcome!** Help improve any official plugin with a bug fix, translation, test, documentation edit, or feature. [Get started](CONTRIBUTING.md) or [report an issue](https://github.com/lode-notes/official-plugins/issues/new).

Wrap all plugin-authored UI text in the plugin’s `t(...)`, for example `t('Pause')`. Add translations to that plugin’s own `src/locales/<locale>.json` and bundle one JSON file per language. Each plugin owns its dictionaries; the main app uses separate files in `src/lib/locales/`. See [how to contribute translations](CONTRIBUTING.md#translate-a-plugin).

Install published plugins in **Settings → Official plugins → Browse official**. Lode 1.6.0 and later use the current catalog automatically once it’s published. The [legacy catalog](catalog.json) keeps the releases for older app versions. The descriptions below cover the source in this repository; check your app’s catalog for what you can install, or see the [plugin updates guide](https://docs.lodenotes.com/start/plugin-updates/) for changes since Lode v1.5.1.

- [Lode AI](lode-ai/) uses local or hosted models on compatible desktop and mobile builds. Follow source citations, run Markdown workflows, or review proposed edits. Model imports and folder-scoped MCP access require desktop.
- [Encrypted Text](lode-encrypted-text/) protects selected passages in a Markdown note offline on desktop and mobile.
- [Zotero Citations](lode-zotero/) autocompletes Zotero citations and exports Markdown or CSL JSON bibliographies on desktop builds with Plugin API 15.
- [Linked Glossaries](lode-glossaries/) shows definitions in Reading view and Live Preview on desktop and mobile, and can automatically link terms in Reading view and with Project Publish.
- [Lode Images](lode-image-grids/) arranges Markdown image grids, marks up images, and organizes PDF pages offline on compatible desktop builds. An optional local vision model can [search photo contents and handwriting](lode-image-grids/#search-photos-and-handwriting).
- [Lode Writing Tools](lode-spell-check/) checks spelling, completes project terms, expands snippets, and suggests pronunciation offline in Source and Live Preview. Mishkal and eSpeak NG are optional local desktop tools.
- [Code Block Navigation](lode-code-block-navigation/) adds offline Vim motions, syntax text objects, code outlines, and folding for JavaScript, JSX, TypeScript, TSX, Python, and Rust fences on compatible desktop builds. It also adds Markdown heading and section navigation.
- [Advanced Tables](lode-advanced-tables/) filters ordinary Markdown tables and adds saved views, pinned rows and columns, styles, and summaries in Live Preview and Reading view on desktop and mobile.
- [Tasks and Planning](lode-tasks-planning/) includes runbooks, note reviews, desktop meeting notes, a planner, calendar, task queries, inline Kanban boards, and contact and project timelines in Bases on desktop and mobile.
- [Project Review](lode-project-review/) brings a project overview with an edit heatmap, broken links, overdue tasks, and suggested note links into an offline review queue on desktop and mobile.
- [Flashcard Review](lode-flashcards/) schedules offline spaced repetition with daily review budgets and rating undo on desktop and mobile.
- [Import & Capture](lode-import-inbox/) scans documents and business cards, reviews watched files, imports note exports, and syncs KOReader highlights into Markdown. Use the mobile camera or choose photos from your device. Desktop also supports shared libraries and browsing read-only external folders beside the editor.
- [Recipe Cards](lode-recipes/) renders Markdown recipe cards and scales ingredient quantities on desktop and mobile.
- [Project Publish](lode-project-publish/) exports searchable multilingual sites and supports live preview and read-only live publishing on desktop.
- [Browser Editor](lode-browser-editor/) serves a Lode project from a separate self-hosted server, with an installable web app that edits cached Markdown offline.
- [Pandoc Export](lode-pandoc-export/) exports notes to Word, EPUB, and more, and converts DRM-free EPUB and FictionBook files with local Pandoc on desktop.
- [Offline Charts](lode-offline-charts/) creates bar, line, and scatter charts from Markdown tables and project CSV or TSV files on desktop and mobile.
- [IronCalc Spreadsheets](lode-ironcalc-spreadsheets/) edits Excel workbooks, CSV, and TSV files offline on desktop.
- [Visual Workspace](lode-visual-workspace/) plots Bases on an offline world map, opens graphs and session maps, and edits or exports JSON Canvas boards on desktop and mobile.
- [Excalidraw](lode-excalidraw/) edits and embeds standalone and Markdown-wrapped drawings offline on desktop.
- [Project Git](lode-project-git/) reviews diffs and history, stages and commits changes, and adds Markdown conflict resolution and scheduled backups on compatible Lode desktop builds with Git installed.
- [Note Remote](lode-note-remote/) links individual Markdown notes to existing GitHub files for reviewed push, pull, and on-demand synchronization on desktop.
- [Project Terminal](lode-terminal/) opens a desktop shell in the project root or selected folder on compatible builds.
- [Lode Reader](lode-ebook-reader/) reads DRM-free EPUBs with passage links and saved position, and auto-scrolls Markdown notes with optional teleprompter mirroring on desktop and mobile. Compatible desktops also support Calibre imports.
- [Document Preview](lode-document-preview/) opens formatted RTF attachments and, on compatible desktop builds, adds Word, Excel, and PowerPoint text to Project Search.
- [Audio Transcription](lode-audio-transcription/) transcribes recordings on your desktop with Whisper, saves searchable WebVTT transcripts, and highlights cues during playback. After setup it works offline without uploading your recordings. See the plugin guide for package availability.

See [Lode Docs](https://docs.lodenotes.com/settings/plugins/#downloadable-official-plugins) for installation and platform requirements, or browse the [community catalog](https://github.com/lode-notes/community-plugins) for third-party plugins.

## Plugin releases for Lode v1.6.2

These packages are released for Lode v1.6.2. The [public plugin directory](https://docs.lodenotes.com/plugins/) shows the published catalog.

| Plugin | Released version | Feature |
| --- | --- | --- |
| [Lode AI](lode-ai/) | 0.4.1 | More hosted provider presets |
| [Document Preview](lode-document-preview/) | 0.2.0 | Offline Word, Excel, and PowerPoint attachment search on compatible desktop builds |
| [Import & Capture](lode-import-inbox/) | 0.5.0 | KOReader highlight sync, document PDF and business card scanning, with camera access on compatible mobile builds |
| [Lode Images](lode-image-grids/) | 0.3.1 | Optional local photo and handwriting search on compatible desktop builds |

## Plugin releases for Lode v1.6.3

| Plugin | Released version | Feature |
| --- | --- | --- |
| [Lode AI](lode-ai/) | 0.6.1 | Localized plugin interface |
| [Auto-scroll Reading](lode-auto-scroll-reading/) | 0.1.2 | Translated plugin interface |

## Upgrading merged plugins

Use these instructions once the replacement package appears in the catalog for your Lode build. Existing Markdown and attachments stay in the project.

| Previous package | Upgrade path |
| --- | --- |
| **Ebook Reader**, **Auto-scroll Reading** | Update Ebook Reader or install [Lode Reader](lode-ebook-reader/) 0.2.0 or later. Disable standalone Auto-scroll Reading and reselect its language and pause settings. Speed and mirror preferences carry over on the same device and project. |
| **Spell Check**, **Writing Completions** | Update Spell Check to [Lode Writing Tools](lode-spell-check/). Copy your completion settings, then disable the standalone package. |
| **Import Inbox**, **Project Importer**, **Loose Files**, **Reading Highlight Sync** | Install or update [Import & Capture](lode-import-inbox/). Disable standalone copies and reapprove saved external folders and background writes for highlights. |
| **Runbooks and Meeting Notes** | Enable [Tasks and Planning](lode-tasks-planning/) 0.6.0 or later, disable the separate plugins, reapply settings and reconnect calendars. |
| **Bases Map** | Update [Visual Workspace](lode-visual-workspace/) to 0.7.0 or later, then disable standalone Bases Map. See the [map guide](lode-visual-workspace/bases-map.md). |
| **Kanban Boards** | Enable [Tasks and Planning](lode-tasks-planning/) 0.5.0 or later on a compatible Lode build before disabling Kanban Boards. Existing board blocks remain editable. |
| **Image Grids**, **Image Optimizer** | Use [Lode Images](lode-image-grids/). Existing grids still render; disable any standalone optimizer to avoid duplicate commands. |

## Release a plugin

1. Add a top-level `lode-<name>` folder with `manifest.json`, `package.json`, `package-lock.json`, source, tests, and a license. Set the manifest's first version, such as `0.1.0`. For updates, keep the folder and manifest ID and increment `version` in `manifest.json` when the changes are ready to ship.
2. Run `npm ci`, `npm test`, and `npm run build` in the plugin folder. The build writes one `.lode-plugin` and a matching `catalog-entry.json` into `dist/`. Use `<folder>-v<manifest-version>` as the entry's tag. Smoke-test the package with a compatible Lode build before merging to `main`.
3. On `main`, the [Official plugins workflow](.github/workflows/official-plugins.yml) discovers changed plugins and runs their builds and tests. For a new plugin or higher version, it creates the tag and GitHub Release, verifies the uploaded package, and commits the listing to `catalog-v1.6.json`. The first publication seeds it from the legacy catalog. Leave `catalog.json` on versions that work on older Lode builds. Users can click **Refresh catalog** in **Settings → Official plugins**.

Native plugins use a single Rust binary named `<prefix>-helper` in `native/`, with a checked-in `Cargo.lock`. The workflow tests and builds it on the five supported desktop targets and passes their files to `npm run build -- helpers`. See [Pandoc Export](lode-pandoc-export/) or [Project Git](lode-project-git/) for an example.

Rerun a failed workflow to retry the same commit. If GitHub rejects a tag for an older commit after workflow changes, run **Official plugins** from the Actions tab on the latest `main`. Supply a folder to check just that plugin. If a release already exists, the workflow uses its uploaded assets when it needs to recover a missing catalog entry.

Use a new version for changes to a published package. The indexes pin the release tag, asset filename, and SHA-256. To withdraw a faulty release, add the published checksum to `blocked` in both catalogs so older and newer Lode builds reject it.
