# Kanban Boards

Plan work in a Markdown note with custom columns, draggable cards, and an archive. Boards work offline on Lode Desktop with Plugin API 15.

1. Open a note in **Live Preview** and run **Insert Kanban board** from the command palette. Lode adds a starter board at the end of the note.
2. Use **Add column** and the column’s **Actions** to arrange your workflow. Use **Add card** or edit a card from its **Actions**.
3. Drag a card onto another card to insert it before that card, or onto the bottom of a column to append it. Use **Move to**, **Move up**, and **Move down** in a card’s **Actions** if you prefer the keyboard.
4. Use **Archive card** or **Archive completed cards** to clear finished work from view. Open **Archive** and use a card’s **Move to** menu to restore it. Moving a card keeps its checkbox state.

The first line of a card is its title. Add details on later lines. Use a link like `[[Release checklist]]` to open another note, `#launch` for a tag, and `📅 2026-12-20` for a due date badge. **Filter cards** matches text, tags, or dates. Reading view and embedded boards show the cards without edit controls.

Use **Edit Markdown** or switch to **Source** to edit the underlying note. Board edits use Lode’s normal save and undo flow. If you disable the plugin, the headings and checkboxes remain in the Markdown.

```markdown
::: lode-tools.kanban/board
## To do
- [ ] Review [[Release checklist]] #launch 📅 2026-12-20
    Check the desktop builds and release notes.

## In progress
- [ ] Update screenshots

## Done
- [x] Draft release notes
:::
```

Each `##` heading defines a column. Use a unique name and reserve `Archive` for archived cards. Start a card with `- [ ]` or `- [x]` and indent detail lines by four spaces.

## Build and verify

Run `npm ci`, `npm run check`, `npm test`, and `npm run build` from this directory. The installable file and checksum metadata are in `dist/`.

In a disposable desktop project, enable community plugins and select **Install from file**. Install the `.lode-plugin` and grant trusted app and editor access. Insert a board into a note with existing text, add a column, and move a card both by drag-and-drop and with its **Move to** menu. Check the card, archive it, restore it, and reopen the note to verify that its column and checked state persist. Switch to Reading view to verify the board and its note links, then use Source mode to inspect the saved Markdown.
