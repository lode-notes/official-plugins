# Lode Writing Tools

Check spelling, complete words and phrases, and expand Markdown snippets offline in Source and Live Preview on desktop Lode builds with Plugin API 15.

In **Settings → Official plugins**, install **Lode Writing Tools** and enable it for the project. Grant trusted access so the plugin can add spelling marks, register suggestions, and read your chosen dictionary note.

### Updating from the standalone plugins

- If you already use **Spell Check**, update it in **Official plugins** and approve the new release when prompted. The plugin is renamed to **Lode Writing Tools** and keeps your language setting and personal word list.
- If you use **Writing Completions**, copy its settings into **Lode Writing Tools**, including **Dictionary note path**, then disable **Writing Completions** in each project where it was enabled. Your dictionary notes and snippets stay in your project.

## Spell check

In the plugin’s **Settings**, choose a **Spell-check language** and select **Save settings**. The setting applies to every project in the current profile where the plugin is enabled. Choose **System default** to use the built-in WebView checker. You can switch dictionaries without restarting Lode.

The plugin includes US English, UK English, Spanish, and French. It underlines words using one dictionary at a time and skips code, math, link destinations, tags, and YAML frontmatter. It checks text locally without sending notes over the network.

Under **Personal word list** in the plugin’s settings, enter names and specialist terms one word per line, then select **Save word list**. Edit the list and save again to remove words. The list stays on this device and applies immediately across projects using any of the offline dictionaries.

## Writing completions

Type three characters to see word and phrase suggestions, or press Ctrl+Space to request them sooner. Select an entry to replace the current word with that suggestion. Turn off **Suggest while typing** for manual completion only, or turn off **Enable writing completions** to use Lode Writing Tools for spelling alone.

### Project dictionary and snippets

Create a Markdown note in your project and enter its path under **Dictionary note path**. Use top-level bullet lines for entries:

```markdown
# Writing Dictionary

- Kubernetes
- customer discovery
- ;adr => ## Decision\n\n## Context\n\n## Consequences
- ;followup => - [ ] Follow up with
```

Type `cus` for **customer discovery** or `;a` for the decision template. Press Ctrl+Space after `;` to browse snippets. A snippet expands when you select it. Use `\n` for a line break and `\\` for a literal backslash.

The current-note source includes unsaved text. Saved dictionary edits appear after the three-second cache expires. The dictionary path is stored in the plugin profile and resolved inside whichever project is open. Leave it blank to use current-note suggestions alone, or turn off **Include words from the current note** to use only the project dictionary.

The dictionary accepts up to 2,000 entries and 128 KiB of UTF-8 text. Lode supplies editor snapshots for notes up to 256 KiB.

## Development

Use Node.js 22.13 or newer. Run `npm ci`, `npm test`, and `npm run build`. The build writes the installable package and catalog entry to `dist/`. For local testing, import the generated `.lode-plugin` from **Settings → Community plugins → Install from file**. See the [official release process](../README.md#release-a-plugin).

The package includes [Hunspell 1.7.2](https://github.com/hunspell/hunspell/tree/v1.7.2) via [hunspell-wasm 0.3.0](https://github.com/rotemdan/hunspell-wasm), distributed under MPL 1.1. Dictionary sources are [English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en), [British English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en-gb), [Spanish](https://github.com/wooorm/dictionaries/tree/main/dictionaries/es), and [French](https://github.com/wooorm/dictionaries/tree/main/dictionaries/fr). Exact package versions are pinned in `package-lock.json`. The packaged release includes the upstream license notices.
