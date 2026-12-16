# Linked Glossaries

Keep definitions in Markdown notes and open them inline where you use a term. Linked Glossaries works offline in Reading view and Live Preview on desktop builds with Plugin API 15. Enable it for each project where you want to use it.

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

Click the information button beside the term to show or hide its definition. The term itself remains a normal wiki link to the source heading. In Live Preview, use **Ctrl/⌘ + click** to follow it or click it normally to edit the Markdown.

The plugin displays the definition as plain text and reads the saved glossary note each time you open the definition. It uses trusted WebView access to add the inline button and read the linked project file, and Markdown extension access to recognize the directive.

## Development

Use Node.js 22.13 or newer. Run `npm ci`, `npm test`, and `npm run build`. The build writes the installable package and its catalog entry to `dist/`. See the [official release process](../README.md#release-a-plugin).
