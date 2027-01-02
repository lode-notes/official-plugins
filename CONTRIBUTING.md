# Contribute to official Lode plugins

You can contribute to any plugin in this repository. If you’re new, try correcting a README, translating a control, or reporting a problem with steps to reproduce it. For a large feature, open an issue first so maintainers can discuss the design with you.

1. Fork the repository, create a branch, and open the `lode-*` folder for the plugin you want to improve. Read its README and `manifest.json`.
2. For code changes, run `npm ci`, then `npm test` and `npm run build` in that folder. Follow the plugin README for extra checks or native helpers.
3. Try the built `.lode-plugin` in a disposable project using **Settings → Community plugins → Install from file** if the plugin supports file installs. Note any features that require official verification.
4. Open a pull request against `main`. Explain the change, list tests and platforms, and include screenshots for visual changes. Leave version bumps to maintainers: merging a higher manifest version triggers publication.

## Translate a plugin

See [Auto-scroll Reading’s controls](lode-auto-scroll-reading/src/webview.js) and [Spanish dictionary](lode-auto-scroll-reading/src/locales/es.json) for a working example.

- Wrap all plugin-authored UI text in the plugin's `t(...)`, including labels, menus, placeholders, notices, errors, tooltips, and accessibility text. Use a complete English literal, for example `button(t('Pause'))`, and named placeholders for dynamic values, such as `t('Open {note}', { note })`. Leave user text, paths, command IDs and stored values alone.
- Add translations to `src/locales/<locale>.json` inside the plugin's own folder, one JSON dictionary per language. Each plugin owns and ships its own dictionaries, even when the English keys match another plugin. Use the same locale filenames as the [main app](https://github.com/lode-notes/lode/tree/main/src/lib/locales), but keep the catalogs separate. For example, `es.json` can contain `{ "Pause": "Pausar" }`. Keep English keys exact and preserve named placeholders. Use [Google Translate](https://translate.google.com/) to fill missing entries and review the translations in context.
- Import the JSON in the plugin bundle and register each catalog in the local translator. Trusted views can follow Lode’s interface language from the host document’s `lang` attribute. API v15 sandbox hooks have no access to that document or a global `t`; if a hook needs a language, provide a plugin setting. Fall back to the English literal for missing entries.
- Test the new language and English, including long labels and missing translations. Manifest metadata stays plain JSON; `t(...)` belongs in executable code.
