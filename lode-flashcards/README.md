# Flashcard Review

Create flashcards from Markdown note lines and review them offline. Card IDs stay in the notes. Review schedules, daily review counts, and preferences carry over from the built-in reviewer in the same app profile and project.

Install the release from **Settings → Official plugins → Browse official** when it is listed. To test a local build, use **Community plugins → Install from file**. Open a local project, enable and trust the plugin, and grant access to the project notes and the editor. Flashcard Review works on desktop and mobile builds that support the trusted Markdown parser, note and tag index, and editor capture APIs.

Run **Turn line into flashcard** from the command palette or editor context menu. A line written as `Question :: Answer` fills the form. Run **Review flashcards** to study due cards or choose **Review flashcards · #tag**. Set daily limits and the scheduling preset in the plugin’s settings. [Flashcard Review guide](https://docs.lodenotes.com/workflows/flashcards/)

Choose a tag in the review dialog and select **Practice by tag** to study its cards at any time. Practice includes cards that are due later and works outside the daily review limits. Select **Back to review** to return to the scheduled queue.

In Review settings, choose **Oldest due first**, **New cards first**, or **Note order** for scheduled reviews. Note order follows note paths and card positions within each note. Turn off **Show next-review intervals on rating buttons** if you prefer to rate recall without seeing the scheduling hints.

Set a **Daily time budget (minutes)** in Review settings, or leave it at `0` for unlimited time. The budget is shared across tags in the project. Each rating counts the time the card was visible, including before you revealed the answer. You can finish the card you’re on; once the budget is reached, scheduled review pauses until the next local day. Practice does not use the budget.

**Undo last rating** is available while the review dialog stays open, even when you’ve reached a limit. It restores the card’s previous schedule and refunds the time and daily count used by that rating.

## Development

```sh
npm ci
npm test
npm run build
```

The build creates a `.lode-plugin` and its matching `catalog-entry.json` in `dist/`. To run the browser integration test, build the package and run `node --test browser.test.mjs`. It uses the sibling `Lode` checkout and its Playwright dependency by default. Set `LODE_APP_DIR` to use another checkout or `LODE_TEST_BROWSER` to use a different Chromium executable.

Follow the [official release process](../README.md#release-a-plugin). Merging a new manifest version to `main` publishes the package and updates the catalog after CI passes.
