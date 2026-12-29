# Meeting Notes

Turn events from a local iCalendar (`.ics`) export into ordinary Markdown notes. Requires a desktop build with Plugin API 15 and project grants for Trusted app access, Read notes, and Create notes.

Check **Settings → Official plugins → Browse official** for a published release, or build and install the package from a file.

1. Run **Open calendar for meeting notes** from the command palette.
2. Choose an `.ics` export (up to 2 MiB). Filter by title, date, or attendee and select an event to see its details.
3. Choose **Create or open meeting note**. New notes go in `Meeting Notes/` and include the event date, attendees, meeting link, and an action-items checklist.

Selecting the same event opens the original note without overwriting your edits, even after re-exporting a renamed or rescheduled event. You can move or rename the note inside the project; leave its `calendar-event-key` property in place. Each occurrence of a recurring event can have its own note.

In **Meeting Notes** settings, choose a different project-relative folder or leave it blank to create notes at the project root. You can also omit attendees, meeting links, or the action-items checklist from new notes. These settings do not change notes you've already created.

The plugin reads the file you choose locally and only saves details for events you turn into notes. To see calendar changes, select a new export. The picker shows standalone events and explicit exceptions, plus occurrences generated from recurring rules from 30 days ago through 90 days ahead. Series-wide changes represented by `RANGE=THISANDFUTURE` are treated as changes to the listed occurrence. Event times use the export's time and timezone label.

## Build and check

Run `npm ci`, `npm test`, and `npm run build`. Install the resulting `dist/lode-tools.meeting-notes-0.1.0.lode-plugin` in a disposable desktop project and try the workflow above twice with the same event. The second selection should reopen the edited note.
