# Excalidraw

Create, edit, export, and embed Excalidraw drawings in Lode on desktop using the official Excalidraw editor. Drawing and rendering work offline.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Grant attachment write access to create drawings, save edits, and export files.

- Run **New Excalidraw drawing** from the command palette or a folder’s context menu. Click an existing `.excalidraw` file in the file tree to edit it with Excalidraw’s shapes, arrows, text, freehand tools, images, and undo and redo.
- Use **Save drawing** or **Ctrl+S** (**Command+S** on macOS) to write the file. Unsaved changes stay available when you switch tabs within the open project. Save before closing the project or quitting Lode. If the file changes on disk, use **Save a copy** to keep your edits or **Reload drawing** to reopen the disk version.
- Open **Export PNG** and choose **Export PNG** to keep the drawing background or **Export transparent PNG** to omit it. A drawing named `Plan.excalidraw` exports to `Plan.png` or `Plan-transparent.png` in the same folder. Either export can include editable drawing data that Excalidraw can reopen.
- Use **Copy embed link** to paste a ready-to-use embed into a note. Reading view and Live Preview render `![[Plan.excalidraw]]` and `![[Plan.excalidraw.md]]`. Click an embed to open the drawing. Add `|450` to set its display width in pixels.
- For an Obsidian `.excalidraw.md` note, right-click the file and choose **Open as Excalidraw drawing**. **Create editable copy** makes a standalone drawing beside the source note. This works with compressed and uncompressed scenes and carries along supported linked local raster images that Lode can read.

The package uses the English editor UI and system font fallback for CJK text. Live web embeds, embedded notes, and Mermaid import are unavailable. Drawings are limited to 12 MiB.

## Build

Run `npm ci`, `npm test`, and `npm run build`. The build writes the `.lode-plugin` and its `catalog-entry.json` to `dist/`. Install the package in a desktop Lode build with Plugin API 15 to check drawing edits, saves, and note embeds. The build enforces Lode’s 2 MiB plugin limit.

The Markdown drawing adapter is based on [Nephrite's Excalidraw file adapter](https://github.com/bithead2k/nephrite/blob/main/ui/src/excalidraw-file.ts). See [third-party notices](THIRD-PARTY-NOTICES.txt) for the editor and font licenses.
