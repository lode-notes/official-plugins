# Tasks and Planning

Plan ordinary Markdown checkboxes across your Lode project with an inbox, calendar, agenda, Kanban, and live task queries. Task dates, status, recurrence, and dependencies stay in the note files. The plugin uses the same project settings as the former built-in planner.

Install the release from **Settings → Official plugins → Browse official** when it is listed. To test a local build, use **Community plugins → Install from file**. Open a local project, enable and trust the plugin, and allow note reads, note creation and edits, and editor changes. The package runs offline on desktop and mobile builds with API 15 and the trusted note index and task edit hooks.

Run **Open task planner**, **Open task calendar**, or **Create task** in the command palette. Add a fenced `tasks` block to create a live task dashboard in Reading view or Live Preview. [Tasks and Planning guide](https://docs.lodenotes.com/workflows/tasks/)

In **Planner settings**, choose whether completed tasks are shown by default in Inbox, Calendar, and Agenda, which date types Calendar and Agenda show initially, and whether Agenda starts with a 7- or 30-day range. You can still change these filters in an open planner.

## Custom task states

In **Planner settings → Custom task states**, enter one name per line, then save. For example:

```text
Blocked
Waiting for review
```

With the cursor on a task, run **Cycle task status** or assign it a keyboard shortcut. On compatible builds the sequence is **To do → In progress → Blocked → Waiting for review → Done → To do**. A checkbox click still completes an open task immediately.

Each state adds a lane to the planner’s **Kanban** view. Drag a card or use its status menu. **Filter by task state** works with saved filters. In a task page or `tasks` block, use `status is Waiting for review` or `group by status`. `status is Blocked` matches the manual state; `is blocked` checks dependencies.

State order is saved per project on this device. The state itself travels with the Markdown, for example `- [ ] Verify invoice [state:: Waiting for review]`. Removing a name from settings skips it in future cycles. Existing tasks keep their lane until moved.

## Task pages

Run **Open task page** to get a live tab without creating a note. Enter one task query rule per line. For example, to show overdue work under `Projects/Atlas/`:

```text
overdue
path includes Projects/Atlas/
sort by due
```

Choose **Save** to bookmark the query for this project on this device. Select a saved query to reopen it, then **Remove search** to forget it. Set the starting query under **Task page** in plugin settings.

On desktop, choose **Copy Markdown link** and paste it into a note. For example:

```markdown
[Atlas deadlines](lode://plugin/lode-tools.tasks-planning/tasks?q=overdue%0Apath+includes+Projects%2FAtlas%2F%0Asort+by+due)
```

The link contains the query, including any folder names, and runs against the reader’s open project with Tasks and Planning enabled. It does not include results. Use explicit paths instead of `path here` or `folder here` because a task page has no source note. Mobile supports the command and saved queries, but not plugin links.

In the task calendar, select a day and drag a task’s **Due**, **Scheduled**, or **Starts** label to another day. If the task shows only one date label, you can also drag the card. The move updates that date on the original Markdown checkbox. You can also change dates with the task’s Edit button.

In the planner’s **Kanban** view, open **Card details** to change the priority, due date, or assignee on the original checkbox line. Assignees are plain text stored as `[assignee:: Dana Lee]`. Drag a card before or after another card, or use the up and down buttons. The planner remembers each project’s lane order on this device without rearranging the note files.

Open an existing `kanban-plugin` Markdown note and run **Open Markdown board** in the command palette. Drag cards within or between columns, or select a card and choose a destination using the move controls. Moves save to the original note. Archived cards, board settings, and Markdown details such as nested lists, links, and tags stay in the file.

## Inspect indexed data

Run **Browse index** to search the planner’s task and object indexes by source text or path. Filter by kind, or select a note to also see candidates excluded from object queries. A tagged checkbox can have two entries: the planner task and the tagged list item. Select either to see what that query engine reads.

In Source mode or Live Preview, place the cursor in a paragraph, list item, table or record and run **Inspect at cursor**. This reads the current editor text, including unsaved changes. If the project index differs, choose **Browse indexed note** to compare. An untagged paragraph or a record without a name, title or ID shows why it is absent from object queries.

The inspector shows parsed values, links, source text and ranges. **Open source** jumps to the block. Line and column numbers start at one. The `[from, to)` offsets count UTF-16 units from zero, excluding the end. Recognized task metadata and record values also show individual ranges.

For `#work/review`, a task query for `tags include #work` matches the inherited parent tag. Object queries require the exact tag. Frontmatter, enclosing headings and parent list items are shown separately as context; those tags do not make a paragraph or task match. Under **Object explorer → Index inspector**, choose whether to show context tags, expand source text or include excluded blocks when browsing a note.

## Validate tag schemas

Run **Validate tag schemas** for a read-only report on existing tagged notes and fenced records. Filter by path, tag, record name, field or problem. Select an issue to open the note or jump to the affected record. The report uses the project index and shows how many documents were skipped.

Use **Edit tag schema** on a tag page. For example, put this frontmatter on the `#decision` page:

```yaml
---
aliases: ["#decision"]
lode-tag-schema:
  fields:
    status: [open, approved, rejected]
    owner: text
    due: date
    votes: number
  required: [status, owner]
  links:
    owner: "#person"
---
```

This checks properties of notes tagged `#decision` in Markdown or YAML, and each `type: decision` entry in a `records` fence, even without a name. The report also reads `tag` and `tags` on individual records. Field names and choices are case-sensitive. Dates must be real `YYYY-MM-DD` dates; numbers and checkboxes use YAML numbers and booleans. Lists contain nonempty text items. Use `extends: ["#parent"]` to inherit rules. A child field definition takes precedence, then the first parent. Conflicting applied schemas, duplicate schemas and inheritance cycles are reported.

`required` and `links` are optional report rules. They do not prevent saving. Here, `owner: "[[Jo]]"` must resolve to a note tagged `#person` or a record named Jo of type `person`. For a list field, each entry must be a wikilink. Use `[[People/Jo.md]]` for a specific note or `[[People#^Jo]]` for a named record. Missing, ambiguous and wrong-type targets are reported separately. Links use paths, note titles and record names rather than note aliases.

In **Schema validation** settings, choose notes, records or both, enable link checks, or require every declared field instead of just the ones in `required`. Reopen the report after changing settings. An empty required field counts as missing; `false` and `0` are valid values.

## Object explorer

Run **Open object explorer** to search individual tagged list items, paragraphs and Markdown tables, plus `records` entries with a `name`, `title` or `id`. A table is one object. Tags in frontmatter, code fences and inline code do not create objects. Only indexed Markdown is searched.

For example, put these lines in a project note:

````markdown
- #team [name:: Jo] owns:: [[Launch]]

The proposal #research cites:: [[Launch]].

| Milestone | Status |
| --- | --- |
| #release [name:: Preview] | Ready |

```records
- type: project
  name: Launch
  status: active
  cites: "[[Preview]]"
```
````

Search for `#team rel:owns` and choose **Explore**. Follow the **owns** arrow to Launch, then **cites** to Preview. The center button opens the source. Incoming arrows point toward the center. The graph shows one neighborhood at a time, including neighbors outside the search results. It runs in the explorer, separate from the note graph.

Use `label:: [[Target]]` to label a relationship, or put a wikilink in a record field to use its key as the label. Ordinary wikilinks use `link`. Name a block with `[name:: Jo]` or a trailing `^jo`. Targets can be unique object names, note titles or paths. To disambiguate, use `[[Projects/Plan#^jo]]` or `[[#^jo]]` for a local object. Ambiguous and missing targets are displayed without a jump.

Combine terms to require every match. Queries ignore case. Use quotes around spaces:

| Query | Matches |
| --- | --- |
| `kind:bullet #team` | List items with that exact tag |
| `kind:paragraph path:Research/ "field notes"` | Paragraphs containing a phrase in matching paths |
| `kind:table #release` | Tables containing the tag |
| `kind:record type:project status:active` | Named records with matching fields |
| `name:"Launch plan"` | An exact object name |
| `rel:cites to:Launch` | Objects with a cites relationship and a link to Launch |

Embed a live search in Reading view or Live Preview:

```objects
type:project status:active
```

Under **Object explorer** in plugin settings, choose a starting query, result batch size, source paths, whether to open with the graph visible, and whether to include incoming relationships and ordinary links. Reopen the view to load updated preferences.

## Records in notes and Bases

Open a Markdown note and run **Edit note records → Add record**. Fill in the form and save. The first save adds a `records` fence; subsequent saves append to the first supported block. You can also write a YAML list directly:

```records
- type: decision
  title: Ship the preview
  status: approved
  owner: Casey
  votes: 4
  published: false
- type: decision
  title: Pick a launch date
  status: pending
  owner: Sam
```

In a Base, select **Add view → Records**. Base filters select the source notes. This view displays each record in those indexed notes as a separate row. Filter by type, search across values and paths, or choose **Edit** to update the source note. Other views and Base formulas still operate on notes.

Use a top-level fence, start the list with `- `, and give every entry a nonempty text `type`. Different types can share a block. Use text, finite numbers and booleans; quote empty strings (`""`), numeric identifiers and values such as `"true"` that should stay text. Nested data, aliases, tags and block scalars are unsupported. If a block is invalid, correct it in Source mode. Editing a value preserves surrounding Markdown, comments and other entries.

Under **Records** in plugin settings, supply a single YAML mapping as the new-record template, choose which columns follow `type`, and toggle the source note column. These preferences are per project on this device. Existing records keep their own fields.

## Home dashboard

Run **Open Home dashboard** to open a project tab. Choose **Customize** or the **Home dashboard** settings page to open it on startup, rename it, choose one to four columns, adjust list limits, and show, hide, resize or reorder widgets. Narrow panes reduce the column count automatically. Resetting settings keeps your content.

- Star a note or run **Toggle Home pin**. Choose **Browse folder in Home** from a folder menu for a list with pins first. Desktop file-tree stars are optional; the native tree keeps its own sort order. Pins use paths, so re-pin moved notes.
- **Recent changes** remembers up to 100 paths changed since Home first watched the project index. It cannot reconstruct earlier edits or changes made while Lode was closed. Turn off background tracking to watch only while a planner index view is active.
- **Saved searches** stores literal, case-insensitive phrases and matches them against indexed Markdown and paths. Choose a phrase to rerun it. These searches and pins are separate from project bookmarks.
- **Tasks** and **Calendar** use planner preferences. Select a task to jump to its checkbox, or select a date to see its tasks and open a daily note when available.
- **Scratch pad** saves plain text locally as you type. Like the layout, pins, searches and history, it belongs to this project on this device. Copy anything you want to sync into a note.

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

## Moving from Runbooks and Meeting Notes

Enable Tasks and Planning 0.6.0 or later and disable the standalone plugins to avoid duplicate commands and background updates. Reapply your settings and reconnect calendar accounts. Existing Markdown, meeting event keys and local runbook progress are reused. Connected calendars require a compatible desktop host and an official package with native helpers. The default local build supports calendar exports only.

## Runbooks

Keep a repeatable procedure in a Markdown note and work through it in Reading view or Live Preview. Enable **Tasks and Planning** on desktop or in a local project on Android or iPhone and grant trusted app access. Tap a step’s label or checkbox to toggle it.

````markdown
```lode-runbook
id: release-checks
Release checks
- [ ] Confirm the release notes are ready
- [ ] Watch the status dashboard | 5m
- [ ] Wait before checking again | 30s
- [ ] Record the result in the release note
```
````

Start with `id:` and a unique ID within the note (1–48 lowercase letters, digits, and hyphens, starting with a letter or digit). The next line is the title. Add up to 100 steps with `- [ ]` for an unchecked default or `- [x]` for a checked default. Labels are plain text. Add `|` and a duration to any step that needs a timer. Use seconds (`30s`), minutes (`5m`), hours (`1h`), or a combination in that order (`1h 15m 30s`), from 1 second to 24 hours.

Start, pause, resume, or reset each timer independently. A finished countdown shows **Time’s up**; check the step yourself when it’s done. A running timer measures elapsed time even while the note is closed. The plugin does not play an alarm or send background notifications.

In the plugin's settings, you can hide the completed step count or strike through checked steps. These display options apply in Reading view and Live Preview.

Use **Reset run** to return all steps and timers to their template defaults before the next run. Copy the block to another note for an independent run, or give the copy a new ID if it stays in the same note. Embeds of a runbook show progress for the original note. Progress is saved locally on this device and is scoped to the project, note path, and runbook ID. Editing the checklist steps or moving the note starts a fresh run at the new definition or path. The Markdown template remains unchanged and can be shared or versioned independently of progress.

## Track note reviews

Add these properties to the frontmatter of any note you want to review regularly:

```yaml
---
owner: Operations
review-interval: 30
last-reviewed: 2026-12-01
---
```

Set `review-interval` to a whole number of calendar days (1–36,500). A note is overdue the day after its due date. Omit `last-reviewed` if the note still needs its first review. Use **Mark reviewed** in the banner or command palette to record today's local date in `last-reviewed` without changing the note body or runbook progress. This uses the project's note read and modify grants. Turn off **Show note review banners** in Tasks and Planning settings to hide the banner while keeping the command and Base available.

Copy [overdue-reviews.base](overdue-reviews.base) into your project and open it from **Files**. The Base lists overdue and unreviewed notes, with owner, last review, and due date. Its formulas require Tasks and Planning to be enabled. If you publish the note with Project Publish, its review banner is controlled separately in Project Publish settings.

## Meeting Notes

## Connected calendars (development build)

Open **Open calendar for meeting notes** in a desktop project with the official plugin installed. Grant network and device credential access, choose **Connect Google** or **Connect Outlook**, and complete sign-in in your browser. Each account lists accessible calendars. Filter by calendar and choose a writable destination when creating events. Existing Google connections need to reconnect to grant calendar list access. Connecting again replaces that provider's account. Disconnect removes its saved credential from this device. Existing notes stay in the project.

Agenda starts seven days ago and includes the next 30 days. Choose Day, Week or Month and navigate with the date field, Previous, Today and Next. Weeks start on Monday. Select **Refresh calendars** for a fresh list. Automatic refresh runs every five minutes while the project is open. Disable it in plugin settings for manual refresh. The most recently loaded events for each calendar, including attendees and meeting links, are cached in local IndexedDB by project and provider. Offline, open the agenda to browse saved events and create notes. Refresh and event edits require a connection. Disconnect clears that provider’s cache.

- With a Markdown note active, select an event and choose **Link**. Use **Events linked to this note** to find it again or open any linked note from the event. **Unlink** removes its managed details.
- **Create or open meeting note** uses the configured folder. Updates replace only the marked meeting details. Write personal notes outside that section. Manual changes inside the section pause replacement. Automatic updates require modify and background write grants. Missing events leave their last details in place.
- Create timed events or edit an occurrence or its entire series. Series edits use the first event and preserve the recurrence rule. Timed fields use local time. Saving sends the change directly to the provider and can notify attendees. All-day end dates are exclusive.

## Local calendar exports

Turn events from a local iCalendar (`.ics`) export into ordinary Markdown notes. Requires a desktop build with Plugin API 15 and project grants for Trusted app access, Read notes, and Create notes.

Check **Settings â†’ Official plugins â†’ Browse official** for a published release, or build and install the package from a file.

1. Run **Open calendar for meeting notes** from the command palette.
2. Choose an `.ics` export (up to 2 MiB). Filter by title, date, or attendee and select an event to see its details.
3. Choose **Create or open meeting note**. New notes go in `Meeting Notes/` and include the event date, attendees, meeting link, and an action-items checklist.

Selecting the same event opens the original note without overwriting your edits, even after re-exporting a renamed or rescheduled event. You can move or rename the note inside the project; leave its `calendar-event-key` property in place. Each occurrence of a recurring event can have its own note.

In **Tasks and Planning** settings, choose a different project-relative folder or leave it blank to create notes at the project root. You can also omit attendees, meeting links, or the action-items checklist from new notes. These settings do not change notes you've already created.

The plugin reads the file you choose locally and only saves details for events you turn into notes. To see calendar changes, select a new export. The picker shows standalone events and explicit exceptions, plus occurrences generated from recurring rules from 30 days ago through 90 days ahead. Series-wide changes represented by `RANGE=THISANDFUTURE` are treated as changes to the listed occurrence. Event times use the export's time and timezone label.

## Build and check

Register a Google Desktop app with Calendar API enabled and a Microsoft public desktop app with delegated Calendars.ReadWrite and http://localhost as the redirect. Set LODE_GOOGLE_CLIENT_ID and LODE_MICROSOFT_CLIENT_ID as repository variables and LODE_GOOGLE_DESKTOP_SECRET as an Actions secret. For local builds set the same environment variables before compiling. Desktop client configuration is recoverable from the distributed binary. Use only installed-app credentials.

Run `npm ci`, `npm test`, `cargo test --locked --manifest-path native/Cargo.toml` and `cargo build --release --locked --manifest-path native/Cargo.toml`. For Windows x64 copy the helper executable to `helpers/lode-meeting-notes-windows-x86_64.exe` and run `npm run build -- helpers --local`. Release builds use all five platform helpers. The host requires official catalog provenance. In a disposable project using the official test catalog, open the same event twice. The second selection should reopen the edited note.
