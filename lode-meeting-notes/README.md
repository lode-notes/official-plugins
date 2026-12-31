# Meeting Notes

## Connected calendars (development build)

Open **Open calendar for meeting notes** in a desktop project with the official plugin installed. Grant network and device credential access, choose **Connect Google** or **Connect Outlook**, and complete sign-in in your browser. Each account lists accessible calendars. Filter by calendar and choose a writable destination when creating events. Existing Google connections need to reconnect to grant calendar list access. Connecting again replaces that provider's account. Disconnect removes its saved credential from this device. Existing notes stay in the project.

Agenda starts seven days ago and includes the next 30 days. Choose Day, Week or Month and navigate with the date field, Previous, Today and Next. Weeks start on Monday. Select **Refresh calendars** for a fresh list. Automatic refresh runs every five minutes while the project is open. Disable it in plugin settings for manual refresh. The most recently loaded events for each calendar, including attendees and meeting links, are cached in local IndexedDB by project and provider. Offline, open the agenda to browse saved events and create notes. Refresh and event edits require a connection. Disconnect clears that provider�s cache.

- With a Markdown note active, select an event and choose **Link**. Use **Events linked to this note** to find it again or open any linked note from the event. **Unlink** removes its managed details.
- **Create or open meeting note** uses the configured folder. Updates replace only the marked meeting details. Write personal notes outside that section. Manual changes inside the section pause replacement. Automatic updates require modify and background write grants. Missing events leave their last details in place.
- Create timed events or edit an occurrence or its entire series. Series edits use the first event and preserve the recurrence rule. Timed fields use local time. Saving sends the change directly to the provider and can notify attendees. All-day end dates are exclusive.

## Local calendar exports

Turn events from a local iCalendar (`.ics`) export into ordinary Markdown notes. Requires a desktop build with Plugin API 15 and project grants for Trusted app access, Read notes, and Create notes.

Check **Settings → Official plugins → Browse official** for a published release, or build and install the package from a file.

1. Run **Open calendar for meeting notes** from the command palette.
2. Choose an `.ics` export (up to 2 MiB). Filter by title, date, or attendee and select an event to see its details.
3. Choose **Create or open meeting note**. New notes go in `Meeting Notes/` and include the event date, attendees, meeting link, and an action-items checklist.

Selecting the same event opens the original note without overwriting your edits, even after re-exporting a renamed or rescheduled event. You can move or rename the note inside the project; leave its `calendar-event-key` property in place. Each occurrence of a recurring event can have its own note.

In **Meeting Notes** settings, choose a different project-relative folder or leave it blank to create notes at the project root. You can also omit attendees, meeting links, or the action-items checklist from new notes. These settings do not change notes you've already created.

The plugin reads the file you choose locally and only saves details for events you turn into notes. To see calendar changes, select a new export. The picker shows standalone events and explicit exceptions, plus occurrences generated from recurring rules from 30 days ago through 90 days ahead. Series-wide changes represented by `RANGE=THISANDFUTURE` are treated as changes to the listed occurrence. Event times use the export's time and timezone label.

## Build and check

Register a Google Desktop app with Calendar API enabled and a Microsoft public desktop app with delegated Calendars.ReadWrite and http://localhost as the redirect. Set LODE_GOOGLE_CLIENT_ID and LODE_MICROSOFT_CLIENT_ID as repository variables and LODE_GOOGLE_DESKTOP_SECRET as an Actions secret. For local builds set the same environment variables before compiling. Desktop client configuration is recoverable from the distributed binary. Use only installed-app credentials.

Run `npm ci`, `npm test`, `cargo test --locked --manifest-path native/Cargo.toml` and `cargo build --release --locked --manifest-path native/Cargo.toml`. For Windows x64 copy the helper executable to `helpers/lode-meeting-notes-windows-x86_64.exe` and run `npm run build -- helpers --local`. Release builds use all five platform helpers. The host requires official catalog provenance. In a disposable project using the official test catalog, open the same event twice. The second selection should reopen the edited note.
