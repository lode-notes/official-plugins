# Tasks and Planning

Plan ordinary Markdown checkboxes across your Lode project with an inbox, calendar, agenda, Kanban, and live task queries. Task dates, status, recurrence, and dependencies stay in the note files. The plugin uses the same project settings as the former built-in planner.

Install the release from **Settings → Official plugins → Browse official** when it is listed. To test a local build, use **Community plugins → Install from file**. Open a local project, enable and trust the plugin, and allow note reads, note creation and edits, and editor changes. The package runs offline on desktop and mobile builds with API 15 and the trusted note index and task edit hooks.

Run **Open task planner**, **Open task calendar**, or **Create task** in the command palette. Add a fenced `tasks` block to create a live task dashboard in Reading view or Live Preview. [Tasks and Planning guide](https://docs.lodenotes.com/workflows/tasks/)

In **Planner settings**, choose whether completed tasks are shown by default in Inbox, Calendar, and Agenda, which date types Calendar and Agenda show initially, and whether Agenda starts with a 7- or 30-day range. You can still change these filters in an open planner.

In the task calendar, select a day and drag a task’s **Due**, **Scheduled**, or **Starts** label to another day. If the task shows only one date label, you can also drag the card. The move updates that date on the original Markdown checkbox. You can also change dates with the task’s Edit button.

In the planner’s **Kanban** view, open **Card details** to change the priority, due date, or assignee on the original checkbox line. Assignees are plain text stored as `[assignee:: Dana Lee]`. Drag a card before or after another card, or use the up and down buttons. The planner remembers each project’s lane order on this device without rearranging the note files.

Open an existing `kanban-plugin` Markdown note and run **Open Markdown board** in the command palette. Drag cards within or between columns, or select a card and choose a destination using the move controls. Moves save to the original note. Archived cards, board settings, and Markdown details such as nested lists, links, and tags stay in the file.

## Inline Kanban boards

In Live Preview, run **Insert Kanban board** to append a board to the current note. Use **Add column**, **Add card**, and the column and card **Actions** menus to build your board. Drag cards on desktop or use **Move to**, **Move up**, and **Move down**. Archive a card from its Actions menu, or archive all completed cards from a column’s menu. Open **Archive** and use **Move to** to restore a card.

The first line is the card title. Indent details by four spaces in Markdown. Wikilinks open notes, and tags and due dates such as `📅 2026-12-20` appear as badges. Use **Filter cards** to search card text, tags, or dates. Reading view and embeds show read-only boards. Use **Edit Markdown** or Source mode to work with the underlying text.

```markdown
::: lode-tools.tasks-planning/board
## To do
- [ ] Review [[Release checklist]] #launch 📅 2026-12-20
    Check the desktop builds and release notes.

## Done
- [x] Draft release notes
:::
```

If you used the standalone Kanban Boards plugin, update Lode to a build with support for the merger, enable Tasks and Planning 0.5.0 or later, and disable Kanban Boards. Existing `lode-tools.kanban/board` blocks remain editable in place.

## Contact and project timelines in Bases

In a Base, choose **Add view → Contact and project timeline**. Select a contact or project note from the Base results. Its timeline includes open checkboxes and dated notes from the selected record and notes explicitly linked to it using `timeline_for`. Related notes can live anywhere in the project; the Base filters only the record picker.

For example, set `timeline_record: true` on the contact and project notes you want in the picker. Save this as a `.base` file:

```yaml
filters: 'timeline_record == true'
views:
  - type: lode-tools.tasks-planning:contact-timeline
    name: Follow-ups
```

On a related note, such as a meeting or an incoming message, add:

```yaml
---
timeline_for: ["[[Projects/Website]]", "[[People/Dana Lee]]"]
people: ["[[People/Dana Lee]]"]
date: 2026-12-10
awaiting_reply: true
---
- [ ] Send the revision 📅 2026-12-15
```

`timeline_for` and `people` take one quoted wikilink or a list of quoted wikilinks. Use project-relative paths for shared names. You can set `people` on a record or on its related notes. `date` places a note in **Dated notes**, newest first. Click a person, note, or task to open its source.

**Needs attention** explains why a note or task is flagged: `awaiting_reply: true` means you're tracking a pending reply; a `due` property or an open task due date is flagged when overdue, due today, or due within the next seven calendar days. Clear the reply flag when you respond, and remove a note’s `due` property when its deadline is handled. No messages are synced or scanned.

## Development

```sh
npm ci
npm test
npm run build
```

The build produces a `.lode-plugin` and its matching `catalog-entry.json` in `dist/`. To run the browser integration test against a matching Lode checkout, build the package first and run `node --test browser.test.mjs` with `LODE_APP_DIR` pointing to the app checkout. It defaults to the sibling `Lode` checkout. The test uses the app’s installed Vite and Playwright dependencies. Set `LODE_TEST_BROWSER` to a Chromium executable if needed.

Follow the [official release process](../README.md#release-a-plugin). Merging a new manifest version to `main` publishes the package and updates the catalog after CI passes.
