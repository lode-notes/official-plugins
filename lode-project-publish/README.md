# Project Publish

Export selected project notes to a static website with offline search, backlinks, embeds, heading and block links, and optional local images. Project Publish skips notes marked `publish: false`. Desktop exports a folder. Android and iPhone export a ZIP.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Run **Publish project as website** or **Open Publish preview for current note**. Save reusable selections in **Export profiles** in the plugin settings.

## Build and verify

Run `npm ci`, `npm test`, and `npm run build`. The build writes a `.lode-plugin` package and `catalog-entry.json` to `dist/`. The plugin requires a Lode build with the official export bridge.

Run `node --test browser.test.mjs` with a sibling Lode checkout and installed core dependencies to test site generation and desktop file export. Set `LODE_CHECKOUT` to use another checkout and `LODE_TEST_BROWSER` to use a different Chromium browser.

Run Lode’s `check:mobile-browser` with `LODE_TEST_PUBLISH_PACKAGE` set to the built package to verify mobile profiles and ZIP export.
