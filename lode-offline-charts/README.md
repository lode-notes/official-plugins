# Offline Charts

Create bar, line, and scatter charts from Markdown tables and project CSVs in Lode on desktop and mobile. Requires Plugin API 15 and a Lode build with `projectFiles.attachmentPaths`.

Install **Offline Charts** from **Settings → Official plugins** and enable it for your project. The plugin uses trusted app access to render charts, editor access to insert them, and project read access to read their data.

Place the cursor inside a top-level Markdown table and run **Create offline chart**. Choose the chart type and columns, then insert the chart. For a CSV, choose **Local CSV** and pick or enter a project-relative path. Use a UTF-8, comma-delimited file up to 2 MiB with a header row. The plugin checks for CSV changes while the chart is visible.

The note keeps its `lode-chart` fence and the source table’s link marker. When the plugin is disabled, Lode displays the fence as a code block. Re-enable the plugin to render the chart again.

## Build and test

```sh
npm ci
npm test
npm run build
```

For the app integration check, set `LODE_TEST_CHARTS_PACKAGE` to the built `dist/lode-tools.offline-charts-0.1.0.lode-plugin` and run `node scripts/check-plugin-ui-browser.mjs` from the Lode checkout.

Publish using the [official release process](../README.md#release-a-plugin) with the `lode-offline-charts-v0.1.0` tag. Add the verified package to the official catalog once a compatible app release is available.
