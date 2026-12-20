# Excalidraw

Open existing Excalidraw drawings and embed them in notes on desktop. Rendering runs offline using the official Excalidraw renderer. This release provides read-only previews.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Click an `.excalidraw` file in the file tree. For an Obsidian `.excalidraw.md` drawing, right-click it and choose **Open as Excalidraw drawing**, or use **Open Excalidraw drawing** in the command palette. Both compressed and uncompressed Obsidian drawing notes are supported.

Use `![[Plan.excalidraw]]` or `![[Plan.excalidraw.md]]` in Reading view or Live Preview. Click the preview to open the drawing in a tab. Add `|450` to set an embed width in pixels. Images stored inside a scene and supported local raster image links in Obsidian's Embedded Files section appear in the preview.

The plugin packages the SDK's PNG renderer and common drawing fonts within Lode's 2 MiB plugin limit. CJK text uses system font fallback. Web embeds and embedded notes remain outside the preview format.

## Build

Run `npm ci`, `npm test`, and `npm run build`. The build writes the `.lode-plugin` and its `catalog-entry.json` to `dist/`. Install the package in a desktop Lode build with Plugin API 15 to check file viewing and note embeds. The pinned SDK build follows its public renderer exports into the production chunk to keep editor-only code outside the package.

The Markdown drawing adapter is based on [Nephrite's Excalidraw file adapter](https://github.com/bithead2k/nephrite/blob/main/ui/src/excalidraw-file.ts). See [third-party notices](THIRD-PARTY-NOTICES.txt) for the renderer and font licenses.
