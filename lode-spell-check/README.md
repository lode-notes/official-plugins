# Spell Check

Choose an offline spelling dictionary for Source and Live Preview. Spell Check works on desktop Lode builds with Plugin API 15.

1. In **Settings → Official plugins**, install **Spell Check** and enable it for the project. Grant trusted access so the plugin can add spelling marks to the editor.
2. Open the plugin’s **Settings**, choose a **Spell-check language**, and select **Save settings**. The setting applies to every project in the current profile where the plugin is enabled.
3. Choose **System default** to use the built-in WebView checker again. You can switch dictionaries without restarting Lode.

The plugin includes US English, UK English, Spanish, and French. It underlines words using one dictionary at a time and skips code, math, link destinations, tags, and YAML frontmatter. It checks text locally without sending notes over the network.

Under **Personal word list** in the plugin’s settings, enter names and specialist terms one word per line, then select **Save word list**. Edit the list and save again to remove words. The list stays on this device and applies immediately across projects using any of the offline dictionaries.

## Development

Use Node.js 22.13 or newer. Run `npm ci`, `npm test`, and `npm run build`. The build writes the installable package and catalog entry to `dist/`. See the [official release process](../README.md#release-a-plugin).

The package includes [Hunspell 1.7.2](https://github.com/hunspell/hunspell/tree/v1.7.2) via [hunspell-wasm 0.3.0](https://github.com/rotemdan/hunspell-wasm), distributed under MPL 1.1. Dictionary sources are [English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en), [British English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en-gb), [Spanish](https://github.com/wooorm/dictionaries/tree/main/dictionaries/es), and [French](https://github.com/wooorm/dictionaries/tree/main/dictionaries/fr). Exact package versions are pinned in `package-lock.json`. The packaged release includes the upstream license notices.
