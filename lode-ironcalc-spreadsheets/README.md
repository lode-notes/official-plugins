# IronCalc Spreadsheets

Edit project `.xlsx`, `.csv`, and `.tsv` files offline in Lode. Install **IronCalc Spreadsheets** from **Settings → Official plugins** on desktop, enable it for the project, and grant trusted app access and attachment read and write access. Open a spreadsheet from the file tree or a note link.

Select a cell and enter a value in the field above the grid. Press Enter or choose **Apply**. Use the worksheet picker for multi-sheet files, the cell address field to jump, and the arrow keys to move within the grid. Formulas entered in Excel workbooks recalculate in the editor. **Save** writes back to the attachment with a conflict check. **Save a copy** creates a sibling file and also works on older Plugin API 15 hosts that lack `projectFiles.replace`.

Select a cell and choose **Copy row as Markdown** to paste the selected row into a Markdown table in a note. The copied row uses the values shown in the grid, including calculated formula results and formatted numbers, and includes populated columns beyond the current grid page.

In the plugin settings, choose the grid page size and whether pressing Enter in the cell editor stays on the cell or moves down or right after applying the edit. These preferences apply the next time you open a spreadsheet.

XLSX editing changes cell contents while retaining the original workbook parts, worksheet layout, and cell styles. Open the saved file in Excel or another spreadsheet application to refresh formula caches and redraw charts and pivots. Protected sheets, dependent cells in merged ranges, and existing shared, array, or spill formula ranges are read-only. Signed workbooks and strict OOXML are outside this release's supported formats. CSV and TSV use UTF-8 and keep cell values as text, including leading zeros. The editor accepts files up to 16 MiB and expands up to 128 MiB of XLSX data.

IronCalc runs as WebAssembly bundled in the plugin. Its dual MIT / Apache-2.0 license and bundled dependency notices are included in the package alongside the license for fflate.

## Build and test

```sh
npm ci
npm test
npm run build
```

The package appears in `dist/`. To run the Lode integration check, set `LODE_TEST_IRONCALC_PACKAGE` to the built `.lode-plugin` and run `node scripts/check-plugin-ui-browser.mjs` from the Lode checkout. Follow the [official release process](../README.md#release-a-plugin) to publish it and update the official catalog.
