# Tasks and Planning

Plan ordinary Markdown checkboxes across your Lode project with an inbox, calendar, agenda, Kanban, and live task queries. Task dates, status, recurrence, and dependencies stay in the note files. The plugin uses the same project settings as the former built-in planner.

Install the release from **Settings → Official plugins → Browse official** when it is listed. To test a local build, use **Community plugins → Install from file**. Open a local project, enable and trust the plugin, and allow note reads, note creation and edits, and editor changes. The package runs offline on desktop and mobile builds with API 15 and the trusted note index and task edit hooks.

Run **Open task planner**, **Open task calendar**, or **Create task** in the command palette. Add a fenced `tasks` block to create a live task dashboard in Reading view or Live Preview. [Tasks and Planning guide](https://docs.lodenotes.com/workflows/tasks/)

In the task calendar, select a day and drag a task’s **Due**, **Scheduled**, or **Starts** label to another day. If the task shows only one date label, you can also drag the card. The move updates that date on the original Markdown checkbox. You can also change dates with the task’s Edit button.

In the planner’s **Kanban** view, open **Card details** to change the priority, due date, or assignee on the original checkbox line. Assignees are plain text stored as `[assignee:: Dana Lee]`. Drag a card before or after another card, or use the up and down buttons. The planner remembers each project’s lane order on this device without rearranging the note files.

Open an existing `kanban-plugin` Markdown note and run **Open Markdown board** in the command palette. Drag cards within or between columns, or select a card and choose a destination using the move controls. Moves save to the original note. Archived cards, board settings, and Markdown details such as nested lists, links, and tags stay in the file.

## Development

```sh
npm ci
npm test
npm run build
```

The build produces a `.lode-plugin` and its matching `catalog-entry.json` in `dist/`. To run the browser integration test against a matching Lode checkout, build the package first and run `node --test browser.test.mjs` with `LODE_APP_DIR` pointing to the app checkout. It defaults to the sibling `Lode` checkout. The test uses the app’s installed Vite and Playwright dependencies. Set `LODE_TEST_BROWSER` to a Chromium executable if needed.

Follow the [official release process](../README.md#release-a-plugin). Merging a new manifest version to `main` publishes the package and updates the catalog after CI passes.
