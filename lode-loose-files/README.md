# Loose Files

**Loose Files** adds a read-only folder browser beside your project editor on desktop Lode with Plugin API 15. Run **Browse folder beside editor** from the command palette, select **Choose folder…**, then approve read access and pick a folder.

Use **Back**, **Forward**, and **Up** to move between folders, and **Pin location** to keep a shortcut to the current folder. Use **Load more** in large folders and **Refresh** to see changes on disk. Lode remembers approved folders for this project and plugin release; the plugin remembers pins, the last location, and whether the pane was open on this device. Closing the tab leaves it closed when you return to the project.

**Open** previews text and common raster images in the pane. Markdown and other text are shown as source. **Import a Copy** imports the original bytes into the project root under an unused filename. Other file types can be imported even when the browser cannot preview them. External files are never modified. Lode limits saved-mount reads to 16 MiB per file.

Manage folder access under **Settings → Installed → Project access → Saved external folders**. After a plugin update, choose folders again to grant access to the new release.

## Build and test

Run `npm ci`, `npm test`, and `npm run build` in this folder. The package and its catalog metadata are written to `dist/`. To smoke-test on desktop, install the package from disk, open a disposable project and a separate test folder, and verify that browsing, previewing, importing, and reopening the project work as described above.
