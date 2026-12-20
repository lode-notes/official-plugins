# Project Publish

Export selected project notes to a static website with offline search, backlinks, embeds, heading and block links, and optional local images. Project Publish skips notes marked `publish: false`. Desktop exports a folder. Android and iPhone export a ZIP.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Run **Publish project as website** or **Open Publish preview for current note**. Use **Save selection as profile** in the export dialog to reuse the selected notes, website title, and image setting. Manage saved profiles in **Export profiles** in the plugin settings.

## Preview while editing

On desktop, choose **Open live preview in browser** from the export review. The preview uses your reviewed selection, title, and image setting. Edits to the selected notes refresh the browser page you're viewing. Notes marked `publish: false` are excluded from the preview and search.

The preview runs on your computer and keeps its files in memory. Use **Stop Publish live preview** in the command palette to end it, or **Reopen Publish live preview in browser** to return to it. Switching projects or closing the project window also stops it. Live browser preview requires a Lode build with the desktop preview bridge.

## Build and verify

Run `npm ci`, `npm test`, and `npm run build`. The build writes a `.lode-plugin` package and `catalog-entry.json` to `dist/`. The plugin requires a Lode build with the official export bridge.

Run `node --test browser.test.mjs` with a sibling Lode checkout and installed core dependencies to test site generation and desktop file export. Set `LODE_CHECKOUT` to use another checkout and `LODE_TEST_BROWSER` to use a different Chromium browser.

Run Lode’s `check:mobile-browser` with `LODE_TEST_PUBLISH_PACKAGE` set to the built package to verify mobile profiles and ZIP export.
