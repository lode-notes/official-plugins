# Runbooks

Keep a repeatable procedure in a Markdown note and work through it in Reading view or Live Preview. Enable **Runbooks** for your desktop project and grant trusted app access so the plugin can mount checkboxes and live countdowns in the preview.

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

Set `review-interval` to a whole number of calendar days (1–36,500). A note is overdue the day after its due date. Omit `last-reviewed` if the note still needs its first review. Use **Mark reviewed** in the banner or command palette to record today's local date in `last-reviewed` without changing the note body or runbook progress. This uses the project's note read and modify grants. Turn off **Show note review banners** in Runbooks settings to hide the banner while keeping the command and Base available.

Copy [overdue-reviews.base](overdue-reviews.base) into your project and open it from **Files**. The Base lists overdue and unreviewed notes, with owner, last review, and due date. Its formulas require Runbooks to be enabled. If you publish the note with Project Publish, its review banner is controlled separately in Project Publish settings.

## Build and try it

Run `npm run check`, `npm test`, and `npm run build` from this directory. The package and matching catalog metadata go to `dist/`.

1. In a disposable Lode Desktop project, open **Settings → Community plugins** and turn on community plugins. Choose **Install from file**, select the `.lode-plugin` package from `dist/`, and grant trusted app access for this project when prompted.
2. Paste the example into a note. Switch to Reading view or move the cursor outside the block in Live Preview. Check a step and start a timer.
3. Reopen the note and verify the checked step and remaining time. Try pause/resume, reset just the timer, and then reset the run. Switch to Source mode to verify that the template did not change.
