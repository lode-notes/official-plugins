# Zotero Citations

Autocomplete Pandoc citations from a Zotero library and export the references cited in a Markdown note. Requires a desktop build of Lode with Plugin API 15.

## Set up a library

1. In Zotero, export a library or collection as **CSL JSON**. If you use Better BibTeX for Zotero, choose **Better CSL JSON** and optionally enable **Keep updated**. [Zotero export instructions](https://www.zotero.org/support/kb/exporting) · [Better BibTeX translators](https://retorque.re/zotero-better-bibtex/installation/bundled-translators/)
2. Save the export as `zotero.json` at the root of your Lode project. For another location, set **Zotero library path** in the plugin settings to its project-relative path, such as `Research/library.json`. The export can be up to 2 MiB.
3. In **Settings → Official plugins**, install **Zotero Citations** and enable it under **Installed → Project access**. Allow trusted access for suggestions, note and attachment reads for export, and write access for the output format you use.

If you already have the official plugin, update it and review its grants under **Installed → Project access**.

The plugin reads the exported file locally. You can close Zotero while working in Lode. Re-export to refresh the library, or let Better BibTeX update the export.

## Cite and export

- In Source or Live Preview, type `[@` for a bracketed citation or `@` for a narrative citation. Search by key, author, year, or title and select a suggestion. For example, `[@turing1950, p. 436; @lovelace1843]`. Keys with punctuation that requires braces are inserted as `@{key}`. [Pandoc citation syntax](https://pandoc.org/demo/example33/8.20-citation-syntax.html)
- From the command palette or note menu, run **Zotero: Export bibliography as Markdown** or **Zotero: Export bibliography as CSL JSON**. The plugin writes a new `<note>.bibliography.md` or `<note>.bibliography.json` beside the note. If an export already exists, the plugin writes the new export to a numbered filename.
- Both outputs contain one entry per cited reference, in order of first citation. Markdown uses a simple author–date reference list. CSL JSON preserves the source metadata and uses the inserted citation keys as IDs for tools such as Pandoc. Unresolved keys in citation groups are reported and omitted.

The plugin uses an explicit `citation-key` field when supplied, then the CSL item’s `id`. If Zotero exports a URL as the ID, that URL is usable as a braced key. For shorter keys, assign Citation Key values in Zotero or export with Better BibTeX.

Turn off **Suggest citations while typing** in the plugin settings to open citation suggestions only with Ctrl+Space.

## Build and verify

Use Node.js 22.13 or newer. In this directory, run `npm ci`, `npm test`, and `npm run build`. Install the resulting `dist/*.lode-plugin` in a disposable project to exercise suggestions and both exports. The package and catalog entry are built together.
