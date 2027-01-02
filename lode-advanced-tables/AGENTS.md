# Advanced Tables

- Keep content in portable Markdown and per-table view settings in local or project metadata. Verify that disabling the plugin reveals every original row and cell.
- Use or extend Lode’s shared table API before adding features. Add missing hooks in core and the SDK for reuse by Offline Charts and community plugins. Keep selection, clipboard, formulas, row/column operations and undo/redo in core.
- Read contents and selection, observe changes and submit transactional edits through the API. Filter by row visibility so visible cells stay editable in Live Preview. Avoid DOM scraping and copied tables.
- Use shared registration hooks for commands, context menus, toolbar controls, cell decorations, custom editors and formula functions. Remove contributions on unload.
