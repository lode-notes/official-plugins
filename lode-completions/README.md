# Writing Completions

Complete familiar words and phrases in Source and Live Preview on Lode Desktop with Plugin API 15. Suggestions can use the current note, a project dictionary you choose, or both. The plugin works offline and keeps its suggestions in memory.

Type three characters to see ordinary word and phrase suggestions. Use Ctrl+Space to request them sooner, or turn off **Suggest while typing** to use manual completion only. Select an entry from the popup to insert it. When editing in the middle of a word, the selected entry replaces that word.

## Project dictionary

Create a Markdown note in your project and enter its path in the plugin’s **Dictionary note path** setting. Use top-level bullet lines for entries.

```markdown
# Writing Dictionary

- Kubernetes
- customer discovery
- ;adr => ## Decision\n\n## Context\n\n## Consequences
- ;followup => - [ ] Follow up with
```

Type `cus` for **customer discovery** or `;a` for the decision template. Press Ctrl+Space after `;` to browse snippet triggers. A snippet expands only when you select it. Use `\n` for a line break and `\\` for a literal backslash.

The current-note source includes unsaved text. Save dictionary edits to see them the next time you request suggestions after the three-second cache expires. The dictionary setting is stored in the plugin profile and resolved inside whichever project is open. Leave it blank to use current-note suggestions alone.

The dictionary accepts up to 2,000 entries and 128 KiB of UTF-8 text. Lode supplies editor snapshots for notes up to 256 KiB. Enable this plugin with trusted editor access so it can register suggestions and read your chosen dictionary.

## Develop

Run `npm ci`, `npm test`, and `npm run build` in this directory. For local testing, enable community plugins and import the generated `.lode-plugin` from **Settings → Community plugins → Install from file**.
