# Pandoc Export

Convert project notes to Word, OpenDocument, EPUB, PowerPoint, and other formats using a desktop installation of Pandoc. The plugin discovers installed formats and supports reference documents, templates, tables of contents, and bibliography formatting where available.

Install from **Settings → Official plugins → Browse official** and enable the plugin for your project. Open **Print and export** for a Markdown note and use **More formats with Pandoc**. Discovered formats also appear as individual commands in the palette.

The export panel remembers its checkbox choices for each format. When a choice requires a reference document, template, or bibliography, Lode asks you to select the file during export.

In the plugin settings, choose the default format for note export panels. Enable **Use saved options in quick export commands** to apply a format's saved checkboxes to its **Export note as** command, including any file-picker prompts.

To convert an existing ebook, run **Convert ebook with Pandoc** from the command palette. Pick an output format (such as GitHub Markdown or Word), select **Choose ebook…**, then choose the input file and where to save the result. You can save the result inside your project to use it in Lode. The plugin supports DRM-free EPUB (`.epub`) and FictionBook (`.fb2`) when your installed Pandoc reports those readers. Ebook conversion requires an updated Lode export bridge. Text formats such as Markdown do not extract illustrations into separate files; use a format such as Word to package them with the text.

## Build and verify

Run `npm ci` and `npm test`. Run `cargo test --locked --manifest-path native/Cargo.toml -- --ignored` with Pandoc installed to exercise real conversion. To package, compile the helper with Cargo in release mode and collect the platform binaries under the names specified in the release workflow. Run `npm run build -- helpers` to write the package and catalog entry to `dist/`.

The plugin requires a Lode build with the official export bridge. Lode stages the helper from the verified official package and obtains input and output paths through native pickers. The helper runs the installed Pandoc in sandbox mode and publishes the output after conversion succeeds.

The Lode browser test accepts `LODE_TEST_PANDOC_PACKAGE` pointing to a built package to verify its palette commands, keyboard shortcuts, and export panel. Run `node build.mjs helpers --local` to create a single-platform fixture for that browser check.
