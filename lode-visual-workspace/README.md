# Visual Workspace

Use the [Map view](bases-map.md) to plot notes by latitude and longitude in saved and embedded Bases. Visual Workspace 0.7.0 includes the former Bases Map plugin.

Explore project and local note graphs, group notes by a YAML property, and create, edit, or embed JSON Canvas files. The views work offline on desktop and mobile.

Install from **Settings → Official plugins → Browse official** and enable Visual Workspace for your project. Use **Open project graph**, **Open local graph map**, or **Open note property board** in the command palette. Open a `.canvas` file from the file tree or embed it with `![[Planning.canvas]]`. Existing Canvas embeds, graph preferences, and color groups carry over.

On supported Lode versions, use **Bookmark project graph** or **Bookmark local graph** in the graph toolbar to reopen that graph from Bookmarks. Apply a saved graph view and choose **Bookmark saved graph view** to reopen it with those saved filters.

On supported desktop builds, run **Open local graph beside** from a note to link its editor pane to a graph tab. Open another note in that editor pane to recenter the graph, or select a note node to open it in the editor while keeping focus on the graph. Matching badges mark the pair. Right-click the graph tab to **Link to pane** or **Unlink graph and editor**. Links last for the current window session.

Turn on **Unresolved links** to see missing wikilink targets as dotted nodes and inspect the notes that link to them. This filter is available on Lode builds with unresolved graph support. Open **Display and forces** to adjust node size, edge thickness, and arrowheads. Enable **Force-directed layout** to adjust centering, repulsion, link strength, and link distance. Set project defaults or save these options in a named graph view under **Visual Workspace preferences**.

On supported Lode builds, choose **Open session map** in the graph toolbar or command palette to see recent notes you visited. Indented branches show note links you followed within the project. Select any note in a branch and choose **Reopen branch** to open the sequence up to that note in the current pane using the usual tab limit. The map starts when Visual Workspace is enabled for the open project and keeps up to 150 steps in memory until you close or switch projects, close the window, or disable the plugin.

Use **New Canvas** in the command palette to make a board, then **Edit canvas** in its tab. Add text cards, file cards, web links, and groups from the toolbar. Drag cards by their headers, resize selected cards, and connect cards using the handles on their sides. Select a card or connection to edit its properties. Changes save automatically. The plugin needs project attachment write permission for creation and editing. If the file changes on disk before a save, you can save your draft as a new canvas.

Turn on **Open Canvas tabs in edit mode** in **Visual Workspace preferences** to skip the preview when opening a writable board. Embedded canvases still open as previews.

File cards display Markdown notes and images. Audio and video cards have a load button and play directly on the board using your device's supported formats. In the Canvas editor, select a note card and use **Heading or block** to show the whole note, a heading and its section, or a block with an existing `^block-id`. Choose **Edit note** and **Save note** on the card to update the original note. This requires permission to edit existing project notes. If the note changed while you were editing, the save is rejected and the text stays in the card editor.

To turn a text card into a Markdown note, select it in the Canvas editor, enter a **Note name**, and click **Convert to note**. The note is created beside the Canvas. The card becomes a file card and keeps its position, size, color, and connections. This requires permission to create project notes. Canvas **Undo** restores the original text card and leaves the new note in the project.

Use **Box select** to drag around several cards, or Ctrl-click (Command-click on macOS) their headers. Choose an alignment, spacing, row, or grid layout and click **Arrange**. Even spacing needs at least three cards. Turn on **Snap to grid** to snap dragged cards to the 24-unit grid.

Use **Group selection** to frame the selected cards. Select the group header and choose a project image in **Background image**; clear the field to remove it. **Copy selected cards** and **Paste cards** work between boards in the same open project, including with Ctrl+C/Ctrl+V (Command+C/Command+V on macOS) when the Canvas editor is focused. **Duplicate selected cards** makes an offset copy on the same board. A copied group includes the cards it fully encloses, and connections are copied when both endpoints are included. File and image cards keep their existing project file references.

Lode supplies the shared link index, project search, and Canvas parsing. The graph uses the existing Plugin API v15 node color and layout extensions from enabled plugins.

Choose **Export PNG** in a Canvas tab or editor. **Full board** includes off-screen cards; **Current viewport** uses the board's visible area at its current pan and zoom. Choose a scale from 0.25× to 3×. **Mask text and images** leaves card shapes, colors, and connections and omits all card content and connection labels. The export uses simplified text rendering and local images; audio and video appear as file cards. On desktop, choose a destination in the Save dialog. On mobile and older compatible builds, save the PNG beside the Canvas with project attachment write permission.

## Build and verify

Run `npm ci`, `npm test`, and `npm run build`. The build writes a `.lode-plugin` package and `catalog-entry.json` to `dist/`. The package needs a Lode build with the official Visual Workspace bridge. In-card note and media features need the bridge with Canvas note and media support.

Set `LODE_TEST_VISUAL_WORKSPACE_PACKAGE` to the built package when running Lode’s `npm run check:visual-workspace-browser`. That check covers installed graph extensions, saved settings, the property board, and Canvas tabs and Markdown embeds.
Set `LODE_TEST_VISUAL_WORKSPACE_GRAPH_ONLY=1` as well to run just the graph and bookmark checks.
Add `LODE_TEST_VISUAL_WORKSPACE_LINKED_GRAPH=1` to check desktop graph pairing with Visual Workspace 0.5.1 or later.
Set `LODE_TEST_VISUAL_WORKSPACE_SESSION_ONLY=1` to check link tracking and branch replay with Visual Workspace 0.6.0 or later.

Use the same package variable with Lode’s `npm run check:mobile-browser` to test the plugin on the mobile browser fixture. Set `LODE_TEST_VISUAL_WORKSPACE_SESSION_ONLY=1` there to exercise the session map.
