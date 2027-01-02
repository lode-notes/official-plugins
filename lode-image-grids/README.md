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

## Search photos and handwriting

Photo and handwriting search requires 0.3.1 and a compatible desktop app build.

On a desktop build with the local image-search bridge, install Lode Images from the official catalog and run **Search images** from the command palette. Set up the local model before clicking **Update index**. Search for a visible subject in English, such as `red bike`, even in a photo without text, or enter a word or phrase from a handwritten line in its original language. Click a result to preview the image and highlight the region when the model supplied a usable box. Recognition and box placement can be inaccurate, especially for faint or crowded writing, small objects, and long pages.

### Set up the local model

Install a recent [llama.cpp](https://github.com/ggml-org/llama.cpp/releases) build with `llama-server`. For example, start it with the [Qwen3-VL 2B Instruct vision model](https://huggingface.co/ggml-org/Qwen3-VL-2B-Instruct-GGUF):

```shell
llama-server -hf ggml-org/Qwen3-VL-2B-Instruct-GGUF:Q8_0 --alias lode-images --host 127.0.0.1 --port 8080 -c 8192 -np 1
```

The first run downloads about 2.3 GB for the model and its vision projector. After that, llama.cpp can load the cached files or use `-m` and `--mmproj` with local copies. Keep the server running while indexing. Lode sends a resized copy of each selected project image to the loopback server, without its filename. The model isn't bundled with Lode or the plugin.

Indexing is manual by default and processes PNG, JPEG, and WebP attachments up to 32 MiB, one at a time. Settings let you turn photo and handwriting indexing on or off independently, give the model a handwriting-language hint, include or exclude project folders, and check for changes automatically while the search view is open. The local index stores recognized text and regions in the desktop WebView profile. Unchanged images are reused when updating the index. After changing the model, use **Clear index**, then **Update index** to rebuild. Turn automatic updates off if you want the index to stay empty.

## Mark up an attachment

Right-click a project PDF, PNG, JPEG or WebP in the file tree or tab menu and choose **Mark up attachment…**. Drag to draw ink, arrows, highlights or redaction rectangles. Enter a label and click to place text or a stamp. Use **Move** to drag an annotation from its starting point. In **Annotation summary**, click an entry to jump to it, change its style or label and apply the changes, or delete it.

For PDFs, select a thumbnail to rotate or move the page. **Append PDF** adds all pages from another project PDF. **Extract current page** saves a separate single-page PDF. Plugin settings control initial color, stroke width, redaction fill and PDF export resolution.

**Save editable markup** writes a neighboring `filename.ext.markup.json` file. Reopen the original with the same menu to resume editing. Save before closing. Keep all source files at their original project paths; changed contents prevent reopening the draft.

**Export copy** creates a PNG or PDF. Marked pages are flattened, so their text is no longer searchable and their marks aren't individual PDF annotations. Extraction and any PDF containing redactions rebuild every exported page from pixels. Review the result and share only the exported copy: originals and editable drafts can still contain sensitive information.

## Development

Run `npm ci`, `npm test`, and `npm run build` with Node.js 22.13 or newer. The build writes the installable package and catalog entry to `dist/`. See the [official release process](../README.md#release-a-plugin).

To smoke-test the packaged grid, image editor and markup tools, set `LODE_APP_DIR` to a Lode checkout with its dependencies installed and run `node --test browser.mjs markup-browser.mjs` after building. The tests use Edge by default; set `LODE_TEST_BROWSER` to use another Chromium binary.
