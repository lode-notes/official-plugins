# Offline Charts

Create bar, line, and scatter charts from Markdown tables and project CSV or TSV files in Lode on desktop and mobile. Requires Plugin API 15 and a Lode build with `projectFiles.attachmentPaths`.

Install **Offline Charts** from **Settings → Official plugins** and enable it for your project. The plugin uses trusted app access to render charts, editor access to insert them, and project read access to read their data.

Place the cursor inside a top-level Markdown table and run **Create offline chart**. Choose the chart type and columns, then insert the chart. For a file, choose **Local CSV or TSV** and pick or enter a project-relative path. Use a UTF-8 file up to 2 MiB with a header row. Use commas in `.csv` files and tabs in `.tsv` files. The plugin checks for file changes while the chart is visible.

The note keeps its `lode-chart` fence and the source table's link marker. When the plugin is disabled, Lode displays the fence as a code block. Re-enable the plugin to render the chart again.

In the plugin settings, choose a default chart type and whether chart setup should start with **Local CSV or TSV** even when the cursor is inside a Markdown table. You can change both choices before inserting a chart.

## Build and test

```sh
npm ci
npm test
npm run build
```

For the app integration check, set `LODE_TEST_CHARTS_PACKAGE` to the `.lode-plugin` package from `dist/` and run `node scripts/check-plugin-ui-browser.mjs` from the Lode checkout.

Follow the [official release process](../README.md#release-a-plugin). Merging a new manifest version to `main` publishes the package and updates the catalog after CI passes.
