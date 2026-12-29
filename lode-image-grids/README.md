# Lode Images

Arrange images in Markdown grids and edit project attachments offline on desktop builds with Plugin API 15. Existing Image Grids blocks work as written. If you installed the separate Image Optimizer package locally, disable or uninstall it to avoid duplicate tools.

Check **Settings → Official plugins → Browse official** for a published package. If it isn’t listed, use the build steps below on a compatible desktop build.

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

## Edit image attachments

Open a PNG, JPEG, or WebP project attachment and choose **Edit image…** in the preview. The same action is available in the file tree and tab menus. Rotate in 90° steps or select a rectangle by dragging on the image or entering pixel coordinates. Choose **Crop selection** to keep that area or **Redact selection** to replace the covered pixels with a solid color. **Reset edits** restores the image before saving.

Set the final width, height, and format, then choose **Preview output** to see the encoded image and compare file sizes. Plugin settings control the starting aspect-ratio lock, redaction fill (black or white), output format, and JPEG/WebP quality. The defaults are a locked aspect ratio, black fill, source format, and 85% quality.

**Save as copy** is the default and creates a new attachment beside the original. On hosts that support attachment replacement, same-format output can replace the original after you select **Allow replacing the original**. Existing links keep pointing to that path. If the source changed after you opened it, reopen the dialog before replacing it.

Redaction is permanent in the saved output: the covered pixels are replaced before encoding. The unedited original remains when you save a copy. Backups, sync history, and other copies may still contain the original even after replacement.

Lode Images processes static images up to 32 MiB, 8,192 pixels per side, and 32 megapixels total. JPEG fills transparency with white, and re-encoding can remove metadata. Available encoders depend on your system webview.

The plugin uses trusted WebView and Markdown extension access for rendering, editor read/write access for undoable edits, and project attachment read/write access for optimization. Grids use Lode's existing attachment and remote-image handling.

## Development

Run `npm ci`, `npm test`, and `npm run build` with Node.js 22.13 or newer. The build writes the installable package and catalog entry to `dist/`. See the [official release process](../README.md#release-a-plugin).

To smoke-test the packaged grid and image editor, set `LODE_APP_DIR` to a Lode checkout with its dependencies installed and run `node --test browser.mjs` after building. The test uses Edge by default; set `LODE_TEST_BROWSER` to use another Chromium binary.
