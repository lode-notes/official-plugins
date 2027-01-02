# Advanced Tables

Install the package from **Settings → Official plugins** when listed, or install the local `.lode-plugin` from file. Enable trusted WebView access. The plugin works offline on desktop and mobile with Plugin API 15.

Open a Markdown table in Live Preview or Reading view and expand **Table** above it. The count shows matching rows and total rows.

- **Filter** searches all columns or one column. Quick searches must all match. Tap a search to remove it or use **Clear filters**.
- **Add condition** starts a group. Choose a column and an operator from Text, Numbers, Dates or Cells. Use **AND** or **OR** within each group and between groups. For example, match `(City equals Rome OR City equals Paris) AND (Amount is positive)`. Quick searches narrow the combined result. **Exclude** reverses a condition; **Exclude matching rows** reverses the combined result.
- **Unique values** lists distinct values from the full column. Search the list and check any values to keep. Searching preserves checked values. **Duplicate values** keeps all occurrences of repeated nonblank values. Both use the first column if you start with All columns.
- Numbers use a decimal point. Dates use `YYYY-MM-DD` and the local calendar. Weeks start Monday, the last 30 days include today, and both endpoints of a range are included. Enter regex patterns without slash delimiters. Incomplete rules and invalid ranges or expressions are ignored.
- **Has tag** matches a tag name with or without `#`. **Has link** searches labels and destinations. Leave either value empty to match any tag or link. Other cell filters detect `[x]` and `[ ]`, highlights, explicit text/background colors and inline formatting. Live Preview checks Markdown source; Reading view checks rendered content.
- **Freeze** keeps the first one or more columns visible as you scroll horizontally. Set it to zero to release them.
- **Borders** offers the theme default, solid grid, row separators, dashed grid or no borders.

In Live Preview, edit matching cells directly. Select, copy, fill or clear visible cells, or use the cell menu to insert, delete and sort rows. Sorting keeps hidden rows in place. **Σ** shows sums for numeric values in visible body rows. Clear filters to see all edits or use whole-table operations. A new row that doesn't match is hidden when you leave its editor.

Select two or more cells in Live Preview to see the selection count beside the table controls, even when collapsed. **Sum** and **Average** ignore blanks and nonnumeric cells. Tap either result to copy its number.

## Analysis

Open **Table → Analysis** in either view. Results follow visible rows in display order, including filters, grouping and sorting. In Live Preview, select body cells and press **Analyze selection** to limit the panel to those source coordinates. Choose **Use visible rows** to return to the full view. Selection coordinates last until you reset them or the table remounts.

- **Column statistics** counts blank cells and distinct nonblank values. Sum, average, median, minimum, maximum and the sparkline use decimal numbers only. The trend arrow shows the change from the first number to the last.
- **Frequency distribution** groups trimmed, case-sensitive values and shows each count as a percentage of all included rows, including blanks.
- **Running totals** shows the source row number alongside the cumulative sum. Text and blanks leave the total unchanged.
- **Pivot table** groups by two columns. Choose Count to count rows, or Sum or Average to aggregate a numeric column. Filter first if the result would exceed 20,000 cells.
- **Bar chart**, **Line chart** and **Scatter chart** use the Offline Charts renderer bundled into Advanced Tables. Pick X and Y, or use the source row number for X. Scatter requires two numeric axes. Charts show up to 1,000 valid points.

Analysis is local and leaves the note unchanged. Use the separate Offline Charts plugin to insert a persistent chart for a whole Markdown table or a CSV or TSV file.

## Presentation

Open **Table → Presentation** in Live Preview or Reading view. These settings are local to the active saved view and leave the Markdown unchanged.

- **Pin header** keeps the header visible. **Pinned data rows** pins the first N visible body rows after filtering, grouping and sorting. Combine either with **Freeze** for leading visible columns. Long pinned tables scroll inside the note.
- Under **Columns**, uncheck a column to hide it and check it to show it again. At least one stays visible. Enable **Temporary column order** before using the arrows to try a different order. Uncheck it, switch views or reopen the table to return to the saved order. **Restore source order** resets the current order.
- Choose **Theme**, **Accent header**, **Ledger** or **Minimal**. Adjust **Density** and **Zebra stripes** separately. Set a default height or choose a source row (1 is the header) and enter a height in pixels. Heights follow source positions and expand to fit text. Clear a height to inherit the default.
- **Borders** chooses the line style. A custom color or thickness uses grid lines on the theme preset. Choose **None** to hide lines or **Reset borders** to restore theme settings.
- **Total row** sums visible numeric cells. **Summary row** uses each column’s **Calculation**, defaulting to a count of nonempty cells. Both remain visible while scrolling and when controls are collapsed. Σ means sum, # count and μ average.
- **Presentation mode** expands this table to the viewport. Use **Exit presentation** or Escape to return. **Print layout** fits the current table to the page, with optional compact or black-and-white output. Browser printing of the rendered view hides controls and removes sticky positioning and scroll limits. Separate Markdown export pipelines do not include these local styles.

## Data cleanup

In editable Live Preview open **Table → Data cleanup**. This requires a Lode build with the optional v15 `parseGrid` and `replaceGrid` hooks. Clear filters and expand groups first. **Preview changes** checks all rows in Markdown order. Row 1 is the header. **Apply changes** writes one undoable Markdown edit. Closing the cleanup panel clears the preview. Tables with formulas support cell edits and checks only.

- **Remove duplicate rows** outlines later exact copies across all columns and keeps the first row.
- **Split column**, **Combine columns** and **Extract with regex** append columns. Select columns in source order and use a literal delimiter. Extraction takes the first capture or the entire match. Enter expressions without slashes.
- **Normalize dates** converts year-first dates or your selected day/month order to `YYYY-MM-DD`. **Normalize numbers** removes grouping and uses a decimal point. Invalid entries stay unchanged and appear as skipped.
- **Find inconsistent values** flags spelling variants that differ in case or whitespace. Validate nonempty values, numbers, ISO dates or regex matches. Use anchors such as `^[A-Z]{2}$` to check an entire value.
- **Fill missing values** writes a constant into blanks. **Autofill pattern** uses the first two entries to extend numbers, dates, repeated text or labels like `A01`, `A03` into blanks. **Generate IDs** and **Generate dates** overwrite the selected column using a start and step. Date steps count days. **Replace text** replaces all literal occurrences in the selected column.
- **Compare tables** and **Join tables** accept a pasted Markdown, CSV or tab-separated table with headers. Choose a key on each side. Matching is exact and the pasted keys must be unique and nonempty. Compare also requires unique nonempty source keys and checks the remaining values in column order. Join keeps every source row and appends the other columns, leaving unmatched cells blank.

## Column types

Open **Table → Columns → Column type**. Types belong to the current local view. Choosing a type or resetting it to **None** leaves every cell intact. In Live Preview, edit a body cell to open its editor. **Save** commits one undoable change; **Clear** empties the cell. Headers, Text and unconfigured lists use the regular editor.

- Number and Currency use decimals, with an optional currency prefix. Percentage stores `25%`. Progress bar shows `0%` to `100%` and also displays bare numbers in that range.
- Date and Time use device pickers. Duration accepts hours and minutes with optional seconds, such as `36:15:00`.
- Checkbox saves `[x]` or `[ ]`. Rating stores 1–5. Enter comma-separated options for Dropdown and Multi-select. Multiple selections use commas in Markdown.
- URL and Email store addresses. Internal note link wraps a title in `[[...]]`. Tags adds `#` to each name.
- Formula is for result columns. Editing a result manually leaves its formula in place.

## Offline formulas

In editable Live Preview, expand **Table** and focus **Formula**. Tap a cell to insert its address. At the start of an assignment this also inserts `=`. Type a function prefix or `[` for suggestions. Colored outlines identify references. Press Enter or **Save** to apply all assignments together, or Escape to discard the draft.

Lode stores the formulas in a Markdown `TBLFM` comment and writes the results into the table. Row 1 is the header. Addresses always follow source order, even in a sorted view.

| Example | Result |
| --- | --- |
| `@2$3=@2$1*@2$2` | Multiply the first two cells of row 2 and write to column 3. |
| `$3=[Qty]*[Cost]` | Calculate column 3 for every body row using unique header names. |
| `[Items]=@2$3..@5$3 :: @2$4=SUM([Items])` | Name a range and sum it in a second assignment. |
| `@2$4=REF("",2,"@2$1")` | Read row 2, column 1 of the second table in this note. |
| `@2$4=REF("Budget/Tax.md",1,"@2$1")` | Read the first table in a local note using its project-relative path. |

Enable **Automatic recalculation** per table to update results while Live Preview is active. Cross-note calculations require `vault:read`. Use literal paths in the formula bar, up to 32 distinct notes. A linked formula that needs an additional note outside this set can return `#REF!`. Missing notes and denied reads also show `#REF!`. A circular dependency shows `#CYCLE!`. Failed calculations leave the previous results intact.

The bar uses Lode’s shared evaluator. It supports ROUND, ABS, MOD, POWER, MEDIAN, STDEV, PERCENTILE, IF, IFS, SUMIF, COUNTIF, LOOKUP, INDEX, MATCH, CONCAT, LEFT, RIGHT, SPLIT, TODAY, DAYS, YEAR, MONTH, AND, OR and NOT. Dates use YYYY-MM-DD. Use `PMT(rate,periods,principal)` for regular payments, `IPMT(rate,period,periods,principal)` for their interest component and `INTEREST(principal,rate,periods)` for simple interest. Rates are decimals per period.

## Conditional formatting

Open **Table → Conditional formatting → Add rule**. Pick a condition, source column and colors. Turn off **Background color** for text-only rules. Later matches override earlier ones for the same property. Rules are saved with the view and never written into Markdown.

- For a stock table, choose **<**, select **Stock**, enter `10` and choose amber. Add a second rule with **=** and `0` in red. Check **Entire row** on both to color the product and status too.
- Use **Header**, **All cells** or **Alternating rows** on one column or all columns. Stripes follow the visible sort order.
- **Duplicate values** checks the full column, ignoring blanks. **Overdue** matches valid `YYYY-MM-DD` dates before today. Minimum, maximum, two-color scales and data bars use visible numbers only. Bars extend from zero.
- **Formula** accepts a single comparison per row, such as `=B < 10`, `=B <= C` or `=C = "Unavailable"`. Letters refer to original Markdown columns starting at A. Use `<`, `<=`, `>`, `>=` for numbers or `=`, `<>`, `!=` for equality. Choose the column to color or check **Entire row**.

## Saved views

Enter a **View name** and press **+** to copy the current view. For example, copy **All items** to **Low stock**, then filter by quantity. Changes save automatically to the active tab. Enter a new name and choose **Rename** to rename it. **Delete view** removes only the selected view.

**Sort by** and **Group by** arrange the display only. For a temporary sort, copy the view first and switch back when finished. Choose **None** to remove a rule.

- **Then by** breaks ties in the preceding columns. Each rule has its own direction and empty-cell placement. **Natural** compares numbers, currency amounts and numbered names like Item 2 and Item 10. **Dates** uses valid `YYYY-MM-DD` dates. **Custom** accepts exact values in order, for example `High, Medium, Low`; unlisted values follow. For calculated columns, run Lode’s **Recalculate table formulas** first to sort by the updated results.
- **Subgroup by** nests groups. Sort on a grouping column to control group order. Tap a heading to collapse or expand it. **Subtotal** sums the selected column for matching rows at each level, including collapsed children. Use a consistent currency prefix and decimal point; mixed currencies show a dash.

Expand **Columns** to hide, move or size columns, highlight matching cells, and show counts of nonblank values, sums or averages for filtered rows. Widths are in pixels; clear a width to reset it. Live Preview also offers **Show automatic sums**. The editor’s row and column commands still operate on source coordinates.

Views are local to this device, separately for Live Preview and Reading view, by note and table position. Moving tables or renaming notes can break that association. Columns are identified by source position. Live Preview requires a host with `api.tables`. Older hosts support Reading view only. Use plugin settings for defaults, case sensitivity, expanded controls and language.

## Development

Use Node 22.22.2 or later in the 22 series, or Node 24.15 or later. Run `npm ci`, `npm test`, and `npm run build`. To test the built package in the Lode checkout, set `LODE_TEST_TABLES_PACKAGE` to the absolute path of the `.lode-plugin` in `dist/` and run `node --test --test-name-pattern="installed Advanced Tables" scripts/check-mobile-browser.mjs` there.
