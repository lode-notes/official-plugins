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

Use **Reset run** to return all steps and timers to their template defaults before the next run. Copy the block to another note for an independent run, or give the copy a new ID if it stays in the same note. Embeds of a runbook show progress for the original note. Progress is saved locally on this device and is scoped to the project, note path, and runbook ID. Editing the checklist steps or moving the note starts a fresh run at the new definition or path. The Markdown template remains unchanged and can be shared or versioned independently of progress.

## Build and try it

Run `npm run check`, `npm test`, and `npm run build` from this directory. The package and matching catalog metadata go to `dist/`.

1. In a disposable Lode Desktop project, open **Settings → Community plugins** and turn on community plugins. Choose **Install from file**, select `dist/lode-tools.runbooks-0.1.0.lode-plugin`, and grant trusted app access for this project when prompted.
2. Paste the example into a note. Switch to Reading view or move the cursor outside the block in Live Preview. Check a step and start a timer.
3. Reopen the note and verify the checked step and remaining time. Try pause/resume, reset just the timer, and then reset the run. Switch to Source mode to verify that the template did not change.
