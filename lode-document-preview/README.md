# Document Preview

Check **Settings → Official plugins → Browse official** for a published release, or build and install the package from a file.

## Search Word, Excel, and PowerPoint

Office attachment search requires 0.2.0 and a compatible desktop app build.

On a desktop build with the `workspace.registerAttachmentSearch` capability, enable Document Preview and grant attachment read access for a local project. Open **Project Search** and enter a word or phrase. For example, `ext:xlsx "quarterly budget"` searches Excel workbooks. Select an excerpt to highlight the hit in a read-only text view.

| Format | Text indexed | Where a result opens |
| --- | --- | --- |
| Word (`.docx`) | Body paragraphs, including text in tables | Paragraph |
| Excel (`.xlsx`) | Cell text and stored values, including cached formula results | Sheet and cell address |
| PowerPoint (`.pptx`) | Text on slides in presentation order | Slide |

The plugin uses Lode's local attachment index. New or changed files can take a moment to appear. In the plugin settings, enable or disable each format and choose how many neighboring passages to show. Opening an attachment from **Files** still uses its usual viewer.

Search works offline and does not require Office. It skips legacy `.doc`, `.xls`, and `.ppt` files, password-protected files, and files above 32 MiB or the extraction limits. It does not perform OCR, search speaker notes, or recalculate formulas. Excel numbers are indexed as stored, so their display formatting may differ.

## Preview rich text

Open an `.rtf` attachment from the **Files** tree in Lode Desktop with Plugin API 15. The plugin opens a read-only tab with a scrollable page. Common text formatting, paragraph alignment, document colors, and embedded PNG and JPEG images are preserved where supported by [rtf.js](https://github.com/tbluemel/rtf.js). Text can be selected and copied.

Previews run offline. Links display their labels without opening the target, and external resources are not loaded. The preview supports files up to 4 MiB. Complex page layout, tables, and embedded objects may not reproduce accurately. The plugin needs trusted desktop access to display the tab and attachment read access to open the project file.

In the plugin's settings, choose the default zoom and whether previews use a centered page or fill the pane.

## Build and test

Run `npm ci`, `npm test`, and `npm run build`. Install the `.lode-plugin` from `dist/` in a compatible desktop build. In a test project, approve the plugin’s access, open a formatted RTF from **Files**, and search for distinctive text in each supported Office format. Check that each result highlights the expected location.

The package bundles the MIT-licensed rtf.js, its Apache-2.0-licensed SheetJS code-page data, and BSD-3-Clause-licensed zip.js.
