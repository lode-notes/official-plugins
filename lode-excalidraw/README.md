# Excalidraw

Create, edit, export, and embed Excalidraw drawings in Lode on desktop using the official Excalidraw editor. Drawing and rendering work offline.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Grant attachment write access to create or save standalone drawings and export files. Grant note modification access to save Markdown drawings in place.

- Run **New Excalidraw drawing** from the command palette or a folder’s context menu. Click an existing `.excalidraw` file in the file tree to edit it with Excalidraw’s shapes, arrows, text, freehand tools, images, and undo and redo.
- Drawings autosave after a short pause in editing and on leaving the drawing view. Use **Save drawing** or **Ctrl+S** (**Command+S** on macOS) to save immediately. Wait for **All changes saved** before closing the project or quitting Lode. If the file changes on disk, use **Save a copy** to keep your edits or **Reload drawing** to reopen the disk version.
- Open **Export PNG** and choose **Export PNG** to keep the drawing background or **Export transparent PNG** to omit it. A drawing named `Plan.excalidraw` exports to `Plan.png` or `Plan-transparent.png` in the same folder. Either export can include editable drawing data that Excalidraw can reopen.
- Use **Copy embed link** to paste a ready-to-use embed into a note. Reading view and Live Preview render `![[Plan.excalidraw]]` and `![[Plan.excalidraw.md]]`. Click an embed to open the drawing. Add `|450` to set its display width in pixels.
- For a `.excalidraw.md` note, right-click the file and choose **Open as Excalidraw drawing**. Edits update the Drawing block in place, keeping its JSON or compressed JSON format and preserving the surrounding Markdown, including frontmatter, Text Elements, and Embedded Files. Supported linked local raster images stay linked. **Save a copy** creates a standalone drawing alongside the note.

In the plugin's settings, choose how long autosave waits after an edit and whether the PNG export dialog preselects **Include editable drawing data**.

The package uses the English editor UI and system font fallback for CJK text. Live web embeds, embedded notes, and Mermaid import are unavailable. Drawings are limited to 12 MiB.

## Build

Run `npm ci`, `npm test`, and `npm run build`. The build writes the `.lode-plugin` and its `catalog-entry.json` to `dist/`. Install the package in a desktop Lode build with Plugin API 15 to check drawing edits, saves, and note embeds.

The Markdown drawing adapter is based on [Nephrite's Excalidraw file adapter](https://github.com/bithead2k/nephrite/blob/main/ui/src/excalidraw-file.ts). See [third-party notices](THIRD-PARTY-NOTICES.txt) for the editor and font licenses.
