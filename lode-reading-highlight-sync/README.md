# Reading Highlight Sync

Install and enable **Reading Highlight Sync** from Lode's official catalog. On desktop and mobile, it requires a Lode build with the trusted project file and note merge APIs. Under **Project access**, allow **Make project changes from event hooks** to save highlights in the background.

Run **Open Reading Highlight Sync** and choose a project folder. Export highlights as JSON in KOReader and copy the files into the watched folder. The plugin reads single-book and multi-book exports up to 8 MiB while the project is open.

New notes go into **Reading Highlights** by default. Change the destination under the plugin's settings. Later exports add highlights and preserve existing notes, including ones you move. Keep the hidden Markdown markers to skip duplicate highlights. **Sync now** retries exports, **Pause watching** keeps the configuration, and **Stop watching** clears the watched folder.

Choose a scan interval of 6, 15, 30, or 60 seconds. New or changed exports must be stable across two scans. If the folder contains other JSON files, set **Export filename starts with** to scan only the matching files. The prefix ignores case; leave it blank to scan all JSON files.

## Build and test

Run `npm ci`, `npm test`, and `npm run build` from this folder. The build writes the package and its catalog metadata to `dist/`. Run `npm run test:browser` against a Lode checkout with its dependencies installed. Set `LODE_APP_DIR` if that checkout is elsewhere, and `LODE_TEST_BROWSER` for a Chromium executable other than Edge.
