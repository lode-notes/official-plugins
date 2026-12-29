# Project Review

Check **Settings → Official plugins → Browse official** for a published release. If it isn’t listed, build and install the package from a file on a compatible desktop build.

Run **Open project review** from Lode’s command palette to scan the current project:

- **Broken links** lists Markdown links, wikilinks, and embeds whose local file cannot be resolved. It skips web links, links to other projects, and missing sections within an existing file.
- **Overdue tasks** lists unchecked Markdown tasks with a due date before today. It reads `📅 YYYY-MM-DD` and `[due:: YYYY-MM-DD]` on the task line.
- **Suggested links** points out an exact mention of a unique note title in prose when the source note does not already link to that note. It skips code, existing links, and titles shorter than three characters.

Use **Open source** to jump to the matching text. **Dismiss** hides a finding in this project on this device; enable **Show dismissed** to restore it. Use **Refresh findings** to rescan after editing. The plugin does not alter notes.

Turn off any check you don't use in **Project Review** settings. The changes apply the next time you open the review or select **Refresh findings**.

Requires a compatible desktop Lode build with Plugin API 15 and trusted link inspection. Grant trusted app access and permission to read project notes. The scan runs locally and works offline.

Run `npm ci`, `npm test`, and `npm run build` to validate the plugin and write the package to `dist/`.

For the desktop browser smoke check, run `node --test --test-name-pattern="trusted UI on desktop" scripts/check-plugin-ui-browser.mjs` from the Lode checkout with `LODE_TEST_PROJECT_REVIEW_PACKAGE` set to the built package path.
