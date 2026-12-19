# Flashcard Review

Create flashcards from Markdown note lines and review them offline. Card IDs stay in the notes. Review schedules, daily review counts, and preferences carry over from the built-in reviewer in the same app profile and project.

Install the release from **Settings → Official plugins → Browse official** when it is listed. To test a local build, use **Community plugins → Install from file**. Open a local project, enable and trust the plugin, and grant access to the project notes and the editor. Flashcard Review works on desktop and mobile builds that support the trusted Markdown parser, note and tag index, and editor capture APIs.

Run **Turn line into flashcard** from the command palette or editor context menu. A line written as `Question :: Answer` fills the form. Run **Review flashcards** to study due cards or choose **Review flashcards · #tag**. Set daily limits and the scheduling preset in the plugin’s settings. [Flashcard Review guide](https://docs.lodenotes.com/workflows/flashcards/)

## Development

```sh
npm ci
npm test
npm run build
```

The build creates a `.lode-plugin` and its matching `catalog-entry.json` in `dist/`. To run the browser integration test, build the package and run `node --test browser.test.mjs`. It uses the sibling `Lode` checkout and its Playwright dependency by default. Set `LODE_APP_DIR` to use another checkout or `LODE_TEST_BROWSER` to use a different Chromium executable.

Release with the `lode-flashcards-v0.1.0` tag once a compatible app build is available. Add the generated entry to the official catalog after verifying the release asset.
