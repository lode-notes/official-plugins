# Project Publish

Export selected project notes to a static website with offline search, backlinks, embeds, heading and block links, and optional local images. Project Publish skips notes marked `publish: false`. Desktop exports a folder. Android and iPhone export a ZIP.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Run **Publish project as website** or **Open Publish preview for current note**. Use **Save selection as profile** in the export dialog to reuse the export settings. Edit the sidebar and old URLs in **Export profiles** in the plugin settings, then choose that profile in the export dialog.

In the plugin settings, choose whether new exports include local images by default and whether published notes show **Linked from** backlinks. The export dialog and saved profiles can still override the image default. The backlink setting applies to both exported sites and live previews.

With **Show review banners in published notes** enabled, pages with a `review-interval` in frontmatter warn readers when a review is overdue or no review date has been recorded. The browser checks the exported due date against the reader's local date when opening the page. Use **Mark reviewed** in Lode and re-export to publish a new review date. The banner does not display the note owner's name.

Turn on **Automatically link glossary terms in published notes** to link each term's first eligible occurrence in exports and live previews. Mark glossary notes with `glossary: true` and include them in the export; only published definitions become link targets. Set `glossary-links: false` on individual notes to opt out. See [Linked Glossaries](../lode-glossaries/#link-terms-automatically) for how to write definitions.

## Publish translations

Set **Default publishing language** in the plugin settings (for example, `en`). Give each translated note its own Markdown file. In Note properties or YAML frontmatter, give the files the same `publish-translation` text ID and set `publish-language` to the language tag of each file:

```yaml
---
publish-translation: getting-started
publish-language: fr
---
```

Use the same ID in the English file. Notes without `publish-language` use the default, so the English file can omit it. Each translation group can have only one published note per language.

Select the versions you want to publish. Their URLs include a locale prefix, such as `notes/fr--premiers-pas-….html`. **Show a language switcher on translated pages** adds links between the published versions of the same note, even when opened from disk without JavaScript. Unselected notes and notes marked `publish: false` do not appear in the switcher.

Links in the note body and sidebar prefer the reader’s current language, then the default-language version, then the original link target if neither is published. Explicit section links keep their original target if that’s the only version with the section. Note embeds keep their explicit target. The homepage lists and searches all published languages.

Leave **Default publishing language** blank to keep the single-language URL format. If you enable multilingual publishing on an existing site, use **Old URLs** to preserve shared links.

## Website sidebar

In **Website sidebar**, write items in display order, one per line. A label on its own is a heading. Use `Label | Target` for a link to a project-relative `.md` path or an HTTP or HTTPS URL. Indent items by two spaces to put them in a submenu.

```text
Start here
  Welcome | Home.md
  Help center | https://example.com/help
@ Guides/
Guides
  First steps | Guides/First steps.md
```

The first menu applies to the homepage and all notes unless a folder overrides it. `@ Guides/` replaces the menu for notes in `Guides` and its subfolders. A deeper override takes precedence. Leave an override empty to hide the sidebar in that section, or leave the entire field blank for a site without a sidebar. Search and **All notes** remain available. Turn on **Expand published sidebar submenus by default** to open all submenus; the branch containing the current page always opens.

## Keep old URLs working

After moving or renaming a note, select its new path in the profile and update any sidebar links to it. Add one mapping per line in **Old URLs**:

```text
notes/old-published-name.html | Guides/First steps.md
```

Copy the actual `notes/…html` path from the previous site, leaving out any domain, hosting prefix, query, or fragment. Re-export and upload the whole site to the same location. The old address forwards to the new note and keeps its query and fragment. If JavaScript is off, the old address displays a link. A mapping cannot replace another note’s page. Export review lists links and mappings skipped because their targets are unselected, missing, or marked `publish: false`.

## Preview while editing

On desktop, choose **Open live preview in browser** from the export review. The preview uses the reviewed export settings, including the profile’s sidebar and old URLs. Edits to the selected notes refresh the browser page you're viewing. Notes marked `publish: false` are excluded from the preview and search.

The preview runs on your computer and keeps its files in memory. Use **Stop Publish live preview** in the command palette to end it, or **Reopen Publish live preview in browser** to return to it. Switching projects or closing the project window also stops it. Live browser preview requires a Lode build with the desktop preview bridge.

## Serve a live site

On desktop, review an export and choose **Start live publishing**. Choose an output folder and copy the displayed path to `site.snapshot`. Project Publish creates a dedicated subfolder and replaces the snapshot as saved notes or referenced images change. Use an output folder that the web server can read.

Download [serve.mjs](serve.mjs) and run it with Node.js 22 or newer. Pass the snapshot path and, optionally, a port.

```sh
node serve.mjs "/path/to/lode-site/site.snapshot" 3000
```

Open `http://127.0.0.1:3000/`. To give visitors access, point an HTTPS reverse proxy on the same machine at `127.0.0.1:3000` and serve the site at the root of its own hostname. The server serves only the generated snapshot and accepts only read requests. It does not need access to the project.

The live site uses the reviewed selection, sidebar, redirects and image settings. A saved `publish: false` or deletion removes a note from the site and search. Review a new selection to add notes or change site settings, then point the server at the new snapshot. If a rebuild fails, the server returns an unavailable response until the plugin can publish a new snapshot.

On live sites, a fenced `query` block lists up to 100 published notes whose title or rendered text contains every word in the query. Results refresh when new snapshots are available. This supports plain-text terms. Advanced search operators, saved searches, block queries and Base views are outside this publishing mode.

**Stop live publishing**, closing the project, and closing Lode stop updates. The separate server continues serving the last snapshot. Stop the server or remove its public route to take the site offline.

## Build and verify

Run `npm ci`, `npm test`, and `npm run build`. The build writes a `.lode-plugin` package and `catalog-entry.json` to `dist/`. The plugin requires a Lode build with the official export bridge.

Run `node --test browser.test.mjs` with a sibling Lode checkout and installed core dependencies to test site generation and desktop file export. Set `LODE_CHECKOUT` to use another checkout and `LODE_TEST_BROWSER` to use a different Chromium browser.

Run Lode’s `check:mobile-browser` with `LODE_TEST_PUBLISH_PACKAGE` set to the built package to verify mobile profiles and ZIP export.
