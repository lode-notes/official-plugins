# Project Review

Check **Settings → Official plugins → Browse official** for a published release. Mobile support starts with version 0.2.0.

Run **Open project review** for an edit heatmap and a summary of unchecked Markdown tasks, top tags by note count, most-edited notes and attachment counts and sizes. Select a ranked note to open it. Allow attachment reads for totals. Turn off size calculation on large projects or change the ranking length in plugin settings.

The heatmap shows the current week and previous weeks, starting on Monday. Select a day or use the arrow keys to see the date and number of recorded edits. Stronger color means more edits relative to the busiest day shown. Choose 4, 12 or 26 weeks in **Edit heatmap weeks**, or select **Off**.

Only edits with a recorded date appear on the heatmap. Dates use local time when Lode observed each change, including external edits detected when reopening a project. Older undated events still count toward the ranking. An empty cell means no retained edits for that day. The chart includes edits to notes later removed, while the ranking shows current notes.

Edit counts cover modifications in the latest 1,024 local project file events, including autosaves. Disk edits may be combined. The ranking requires a host with the optional recent changes API. Use **Refresh findings** to update the summary.

Run **Open project review** from Lode’s command palette to scan the current project:

- **Broken links** lists Markdown links, wikilinks, and embeds whose local file cannot be resolved. It skips web links, links to other projects, and missing sections within an existing file.
- **Overdue tasks** lists unchecked Markdown tasks with a due date before today. It reads `📅 YYYY-MM-DD` and `[due:: YYYY-MM-DD]` on the task line.
- **Suggested links** points out an exact mention of a unique note title in prose when the source note does not already link to that note. It skips code, existing links, and titles shorter than three characters.

Use **Open source** to jump to the matching text. **Dismiss** hides a finding in this project on this device; enable **Show dismissed** to restore it. Use **Refresh findings** to rescan after editing. The plugin does not alter notes.

Turn off any check you don't use in **Project Review** settings. The changes apply the next time you open the review or select **Refresh findings**.

Requires a desktop or mobile Lode build with Plugin API 15 and trusted link inspection. Grant trusted app access and permission to read project notes. The scan runs locally and works offline.

Run `npm ci`, `npm test`, and `npm run build` to validate the plugin and write the package to `dist/`.

For desktop and mobile browser smoke checks, run `node --test --test-name-pattern="trusted UI on" scripts/check-plugin-ui-browser.mjs` from the Lode checkout with `LODE_TEST_PROJECT_REVIEW_PACKAGE` set to the built package path.
