# Ebook Reader

Open a DRM-free EPUB from the Lode desktop file tree. **Contents** filters chapter and section titles. Lode remembers the reading position on this device. Select text and choose **Copy passage link** to paste a link into a project note.

On Lode builds with searchable plugin file viewers, **Project Search** includes book passages. Click an excerpt to open and highlight the match. Passage links use EPUB Canonical Fragment Identifiers (CFIs), so a width or font change doesn't invalidate the link. A different edition can change its internal locations.

The reader works offline with local project files. It uses a scrollable, reflowed chapter view, with headings, lists, internal links and embedded raster images. Publisher CSS, scripts, remote resources, and fixed-layout reproduction are outside this reader's scope. EPUB input is limited to 64 MiB, individual uncompressed resources to 8 MiB, and indexing to the first 8 million characters.

The plugin requests trusted desktop access to mount the reader and attachment read access to open books. It does not modify books or send them anywhere.

## Build

Run `npm ci`, `npm test`, and `npm run build`. Install the resulting `.lode-plugin` from `dist/` in a compatible Lode desktop build.

The MIT-licensed EPUB and CFI modules are from [Foliate.js, revision `78914ae`](https://github.com/johnfactotum/foliate-js/tree/78914aef4466eb960965702401634c2cb348e9b1), with a local `groupBy` compatibility change for older WebViews. ZIP reading uses BSD-3-Clause zip.js.
