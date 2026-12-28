# Lode Images

Arrange images in Markdown grids and optimize project attachments offline on desktop builds with Plugin API 15. Existing Image Grids blocks work as written. If you installed the separate Image Optimizer package locally, disable or uninstall it to avoid duplicate menu actions.

## Create and reorder a grid

Grids appear in Reading view and Live Preview. Wide panes fit several images across; narrow panes stack them.

Select at least two Markdown image lines in Source or Live Preview and run **Create image grid** from the command palette. Use one image per line with no surrounding text on those lines. You can also write a grid by hand:

```markdown
::: lode-tools.image-grids/grid

![North entrance](images/north.jpg)

![Courtyard](images/courtyard.jpg)

:::
```

In Live Preview, move the cursor out of the block to see the grid. Drag an image's **⠿** handle onto another tile, or focus the handle and press **Left** or **Right**. Reordering changes the Markdown and can be undone with the editor's Undo command.

Each image remains a regular Markdown image link. Without the plugin, other Markdown readers can show the images as separate paragraphs, with the opening and closing markers as text. To remove a grid, delete those two marker lines.

## Resize, convert, and compress attachments

Right-click a PNG, JPEG, or WebP attachment in the project tree or its open tab and choose **Resize or compress…**. Set the size and format, then choose **Preview output** to see the encoded image and compare file sizes. The quality slider applies to JPEG and WebP.

**Save as copy** creates a new attachment beside the original. **Replace original** is available for same-format output on hosts that support attachment replacement. Existing links keep pointing to that path. If the source changed after you opened it, reopen the dialog before replacing it.

Lode Images processes static images up to 32 MiB, 8,192 pixels per side, and 32 megapixels total. JPEG fills transparency with white, and re-encoding can remove metadata. Available encoders depend on your system webview.

The plugin uses trusted WebView and Markdown extension access for rendering, editor read/write access for undoable edits, and project attachment read/write access for optimization. Grids use Lode's existing attachment and remote-image handling.

## Development

Run `npm ci`, `npm test`, and `npm run build` with Node.js 22.13 or newer. The build writes the installable package and catalog entry to `dist/`. See the [official release process](../README.md#release-a-plugin).

To smoke-test the packaged grid and optimizer, set `LODE_APP_DIR` to a Lode checkout with its dependencies installed and run `node --test browser.mjs` after building. The test uses Edge by default; set `LODE_TEST_BROWSER` to use another Chromium binary.
