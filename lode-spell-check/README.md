# Lode Writing Tools

Check spelling, complete words and phrases, expand Markdown snippets, and suggest Japanese or Mandarin readings offline in Source and Live Preview on desktop Lode builds with Plugin API 15.

In **Settings → Official plugins**, install **Lode Writing Tools** and enable it for the project. Grant trusted access so the plugin can add spelling marks, register suggestions, and read your chosen dictionary note.

### Updating from the standalone plugins

- If you already use **Spell Check**, update it in **Official plugins** and approve the new release when prompted. The plugin is renamed to **Lode Writing Tools** and keeps your language setting and personal word list.
- If you use **Writing Completions**, copy its settings into **Lode Writing Tools**, including **Dictionary note path**, then disable **Writing Completions** in each project where it was enabled. Your dictionary notes and snippets stay in your project.

## Spell check

In the plugin’s **Settings**, choose a **Spell-check language** and select **Save settings**. The setting applies to every project in the current profile where the plugin is enabled. Choose **System default** to use the built-in WebView checker. You can switch dictionaries without restarting Lode.

The plugin includes US English, UK English, Spanish, and French. It underlines words using one dictionary at a time and skips code, math, link destinations, tags, and YAML frontmatter. It checks text locally without sending notes over the network.

Under **Personal word list** in the plugin’s settings, enter names and specialist terms one word per line, then select **Save word list**. Edit the list and save again to remove words. The list stays on this device and applies immediately across projects using any of the offline dictionaries.

## Writing completions

Type three characters to see word and phrase suggestions, or press Ctrl+Space to request them sooner. Adjust **Characters before automatic word suggestions** to trigger word and phrase suggestions after two to five characters. Snippet triggers stay the same. Select an entry to replace the current word with that suggestion. Turn off **Suggest while typing** for manual completion only, or turn off **Enable writing completions** to use Lode Writing Tools for spelling alone.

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

## Pronunciation suggestions

Type or paste Japanese or Chinese text and pause. Select **Suggest pronunciation** beside the text. **Review pronunciation** shows kana for Japanese or pinyin with tone marks for Mandarin. Edit any suggested reading, leave it blank to skip that word, or choose **Dismiss** to leave the note alone. **Accept readings** inserts Markdown that displays the readings above the original text in Live Preview and Reading view.

Text containing Japanese kana uses Japanese. When the same characters could be read as either language, choose **Reading language** in the review or change **Default reading for shared characters** in plugin settings. Turn off **Offer pronunciation suggestions while typing or pasting** to hide the button; existing annotations still render. This feature requires a Lode build that recognizes `{base|reading}`.

The button targets nearby text on the current line and skips existing annotations, code, links, and tables. Japanese suggestions use a word dictionary and may be blank for names or unfamiliar spellings. Pinyin suggestions can be wrong for characters with more than one reading. Check the readings before accepting them. No text is sent over the internet.

### Arabic with Mishkal

Arabic suggestions use [Mishkal](https://github.com/linuxscout/mishkal), a GPL-licensed tool that adds vowels to Standard Arabic text. It runs locally in a separate Python environment. Install **Lode Writing Tools** from the official catalog and use a desktop Lode build with Mishkal support.

With Python 3 installed, run these once from PowerShell on Windows:

```powershell
py -3 -m venv "$HOME/.lode-mishkal"
& "$HOME/.lode-mishkal/Scripts/python.exe" -m pip install "mishkal==0.4.1"
```

On macOS or Linux:

```sh
python3 -m venv "$HOME/.lode-mishkal"
"$HOME/.lode-mishkal/bin/python" -m pip install "mishkal==0.4.1"
```

Enable **Offer Arabic readings with Mishkal** in the plugin settings. Type or paste a short Arabic phrase, then choose **Suggest pronunciation**. The review can show approximate **Latin letters** or **Arabic with vowel marks**, depending on **Arabic reading format**. Readings may be wrong for names, dialects, or words with multiple meanings. Dismiss or edit them as needed. The note retains the original Arabic spelling.

### Phonetic readings and playback with eSpeak NG

Install [eSpeak NG](https://github.com/espeak-ng/espeak-ng/releases) separately and use a desktop Lode build with the eSpeak NG bridge. The standard Windows installer location is detected automatically. For a custom location, add the folder containing `espeak-ng.exe` to `PATH`. On macOS or Linux, install `espeak-ng` with your package manager and make sure it is on `PATH` when you launch Lode. Restart Lode after installation.

Enable **Enable phonetic readings with eSpeak NG** in Writing Tools settings. Select a short passage and run **Show phonetic reading** from the command palette. Review or edit the IPA, copy it, or insert it above a single-line plain-text selection in Source or Live Preview. Insertion requires the editor write grant. **Play** reads the original selection using the chosen voice; you can stop playback at any time.

Choose a default voice code (such as `en-us`, `fr`, `ar`, or `cmn`), set the speaking rate, or hide playback in plugin settings. The review can override the voice for one selection. Run `espeak-ng --voices` to list languages available on your installation. Only the selected passage is sent to the local engine. IPA and audio are approximations; the separate Mishkal option adds Arabic vowel marks.

## Development

Use Node.js 22.13 or newer. Run `npm ci`, `npm test`, and `npm run build`. The build writes the installable package and catalog entry to `dist/`. For local testing, import the generated `.lode-plugin` from **Settings → Community plugins → Install from file**. See the [official release process](../README.md#release-a-plugin).

To run the packaged pronunciation browser check, set `LODE_APP_DIR` to a local Lode checkout with its dependencies installed, then run `node --test browser.mjs` after building the package.

The desktop eSpeak NG bridge only accepts the active Writing Tools package from the official catalog. Run the packaged browser check for the review UI and, from the Lode checkout with eSpeak NG installed, run `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib community::espeak -- --include-ignored` to exercise the real engine.

The package includes [Hunspell 1.7.2](https://github.com/hunspell/hunspell/tree/v1.7.2) via [hunspell-wasm 0.3.0](https://github.com/rotemdan/hunspell-wasm), distributed under MPL 1.1. Dictionary sources are [English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en), [British English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en-gb), [Spanish](https://github.com/wooorm/dictionaries/tree/main/dictionaries/es), and [French](https://github.com/wooorm/dictionaries/tree/main/dictionaries/fr). Exact package versions are pinned in `package-lock.json`. The packaged release includes the upstream license notices.

Mandarin uses [pinyin-pro](https://github.com/zh-lx/pinyin-pro) and [OpenCC JS](https://github.com/nk2028/opencc-js). The Japanese spelling and reading data is a filtered, reformatted copy of [`@langle/ja`](https://www.npmjs.com/package/@langle/ja), derived from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the Electronic Dictionary Research and Development Group, Jim Breen, and the JMdict contributors. The adapted data is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); the package includes the upstream attribution and license.
