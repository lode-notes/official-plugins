# Document Preview

Check **Settings → Official plugins → Browse official** for a published release, or build and install the package from a file. This plugin handles RTF; Lode’s built-in preview handles Word `.docx`.

Open an `.rtf` attachment from the **Files** tree in Lode Desktop with Plugin API 15. The plugin opens a read-only tab with a scrollable page. Common text formatting, paragraph alignment, document colors, and embedded PNG and JPEG images are preserved where supported by [rtf.js](https://github.com/tbluemel/rtf.js). Text can be selected and copied.

Previews run offline. Links display their labels without opening the target, and external resources are not loaded. The preview supports files up to 4 MiB. Complex page layout, tables, and embedded objects may not reproduce accurately. The plugin needs trusted desktop access to display the tab and attachment read access to open the project file.

In the plugin's settings, choose the default zoom and whether previews use a centered page or fill the pane.

## Build and test

Run `npm ci`, `npm test`, and `npm run build`. Install the `.lode-plugin` from `dist/` in a compatible desktop build. In a test project, approve the plugin's access, then open an RTF attachment with formatted text and an embedded image. Check that the preview opens from the file tree and does not offer editing controls.

The package bundles the MIT-licensed rtf.js and its Apache-2.0-licensed SheetJS code-page data.
