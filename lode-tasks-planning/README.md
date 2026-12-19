# Tasks and Planning

Plan ordinary Markdown checkboxes across your Lode project with an inbox, calendar, agenda, Kanban, and live task queries. Task dates, status, recurrence, and dependencies stay in the note files. The plugin uses the same project settings as the former built-in planner.

Install the release from **Settings → Official plugins → Browse official** when it is listed. To test a local build, use **Community plugins → Install from file**. Open a local project, enable and trust the plugin, and allow note reads, note creation and edits, and editor changes. The package runs offline on desktop and mobile builds with API 15 and the trusted note index and task edit hooks.

Run **Open task planner**, **Open task calendar**, or **Create task** in the command palette. Add a fenced `tasks` block to create a live task dashboard in Reading view or Live Preview. [Tasks and Planning guide](https://docs.lodenotes.com/workflows/tasks/)

## Development

```sh
npm ci
npm test
npm run build
```

The build produces a `.lode-plugin` and its matching `catalog-entry.json` in `dist/`. To run the browser integration test against a matching Lode checkout, build the package first and run `node --test browser.test.mjs` with `LODE_APP_DIR` pointing to the app checkout. It defaults to the sibling `Lode` checkout. The test uses the app’s installed Vite and Playwright dependencies. Set `LODE_TEST_BROWSER` to a Chromium executable if needed.

Publish with the `lode-tasks-planning-v0.1.0` tag once a compatible app build is available. Add the generated entry to the official catalog after verifying the release asset.
