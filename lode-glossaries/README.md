# Linked Glossaries

Keep definitions in Markdown notes and open them inline where you use a term. Linked Glossaries works offline in Reading view and Live Preview on desktop, Android, and iPhone with Plugin API 15. Enable it and grant project read access for each project where you want to use it.

## Write a glossary

Create a note such as `Reference/Web Terms.md`. Give each term a heading and put a short definition in the first paragraph beneath it. You can keep separate glossary notes for different subjects.

```markdown
# Web terms

## Cache

A stored copy of a response that can be reused for a later request.

## Origin server

The server that holds the original resource.
```

## Reference a term

Wrap one wiki link in the term directive. Start the note path with `/` to make it relative to the project root. Include the heading after `#` and use an optional wiki link alias for the wording that fits your sentence.

```markdown
The browser reuses a :lode-tools.glossary/term[[[/Reference/Web Terms#Cache|cached response]]].

This note also defines :lode-tools.glossary/term[[[#Origin server|origin server]]].
```

Tap or click the information button beside the term to show or hide its definition. The term itself remains a normal wiki link to the source heading. In Live Preview on desktop, use **Ctrl/⌘ + click** to follow it or click it normally to edit the Markdown.

In the plugin settings, you can hide definition buttons independently in **Reading view** and **Live Preview**. The links still work on both surfaces.

The plugin displays the definition as plain text and reads the saved glossary note each time you open the definition. It uses trusted WebView access to add the inline button and read the linked project file, and Markdown extension access to recognize the directive.

## Link terms automatically

Add `glossary: true` to the frontmatter of each glossary note. Headings with a definition paragraph underneath become terms. In Linked Glossaries settings, turn on **Automatically link glossary terms in Reading view**. To also link terms on websites and in browser previews, turn on **Automatically link glossary terms in published notes** in [Project Publish](../lode-project-publish/) and include the glossary notes in the export.

The first eligible occurrence of each term in a note links to its definition heading. Matches are case-insensitive and skip headings, code, existing links, and embedded notes. Keep multiword terms together; a phrase split by inline formatting won't match. Terms that refer to multiple definitions are skipped. Glossary notes themselves are left alone.

To turn off automatic links for a note, add `glossary-links: false` to its frontmatter. This works on both surfaces. Explicit links and definition buttons still work as before. Automatic links in Reading view require project read access to discover glossaries in the note index.

## Development

Use Node.js 22.13 or newer. Run `npm ci`, `npm test`, and `npm run build`. The build writes the installable package and its catalog entry to `dist/`. See the [official release process](../README.md#release-a-plugin).

After building, run `node --test browser.mjs` with a sibling Lode checkout and its dependencies installed to check the packaged Reading hook. Set `LODE_TEST_BROWSER` to use a different Chromium browser.
