# Lode Reader

Open a DRM-free EPUB from the file tree on desktop or mobile. **Contents** filters chapter and section titles. Lode remembers the reading position on this device. Select text and choose **Copy passage link** to paste a link into a project note.

Check **Settings → Official plugins → Browse official** for a published release. Mobile EPUB reading needs a Lode build with trusted mobile file viewers. On older mobile builds, Markdown auto-scroll still works. Native Calibre access requires an official release and the compatible desktop bridge.

In the plugin's settings, choose the reading text size, whether **Contents** starts open, and whether books resume at the last reading position.

On Lode builds with searchable plugin file viewers, **Project Search** includes book passages. Click an excerpt to open and highlight the match. Passage links use EPUB Canonical Fragment Identifiers (CFIs), so a width or font change doesn't invalidate the link. A different edition can change its internal locations.

The reader works offline with local project files. It uses a scrollable, reflowed chapter view, with headings, lists, internal links and embedded raster images. Publisher CSS, scripts, remote resources, and fixed-layout reproduction are outside this reader's scope. EPUB input is limited to 64 MiB, individual uncompressed resources to 8 MiB, and indexing to the first 8 million characters.

## Auto-scroll Markdown notes

Disable standalone Auto-scroll Reading to avoid duplicate commands. Speed and mirror preferences carry over for the same project and device. Set the language and pause options again in Lode Reader settings.

Open a note in **Read** or **Split** view and run **Start auto-scroll**. Adjust words per minute or select **Mirror** for teleprompter glass. Touch scrolling or using the mouse wheel pauses playback by default. Space pauses or resumes, + and − adjust speed, and Esc stops playback.

## Connect a Calibre library

On a compatible Lode desktop build with the official Lode Reader installed, run **Lode Reader: Calibre Library** in the command palette (or click **Calibre Library** while reading). Click **Connect Calibre library**, then select the folder that contains Calibre’s `metadata.db`. Lode remembers the selection on this device for the project. Use **Refresh** after changing the library in Calibre.

Filter by title, author, series, or tag. **Import and read** copies the selected DRM-free EPUB to `Books/Calibre` in the current project. The project copy supports passage links and Project Search like any other EPUB. Reopening from the library on the same device reuses the recorded project copy if it is still at its original path. Refreshing the catalog never replaces a project copy. Entries without an EPUB remain visible in the catalog. Catalogs over 50,000 books show the first 50,000 by title.

The plugin requests trusted WebView access to mount the reader, attachment read access to open books, and attachment and folder write access for desktop imports. Connecting uses a separate, read-only grant for the selected Calibre folder. No Calibre executable or server is required, and Lode does not change the library’s books or metadata.

## Build

Run `npm ci`, `npm test`, and `npm run build`. With the Lode checkout alongside this repository, run `npm run test:browser`. Install the resulting `.lode-plugin` from `dist/` in a compatible Lode build.

The MIT-licensed EPUB and CFI modules are from [Foliate.js, revision `78914ae`](https://github.com/johnfactotum/foliate-js/tree/78914aef4466eb960965702401634c2cb348e9b1), with a local `groupBy` compatibility change for older WebViews. ZIP reading uses BSD-3-Clause zip.js.
