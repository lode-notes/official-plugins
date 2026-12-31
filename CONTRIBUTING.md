# Contribute to official Lode plugins

You can contribute to any plugin in this repository. If you’re new, try correcting a README, translating a control, or reporting a problem with steps to reproduce it. For a large feature, open an issue first so maintainers can discuss the design with you.

1. Fork the repository, create a branch, and open the `lode-*` folder for the plugin you want to improve. Read its README and `manifest.json`.
2. For code changes, run `npm ci`, then `npm test` and `npm run build` in that folder. Follow the plugin README for extra checks or native helpers.
3. Try the built `.lode-plugin` in a disposable project using **Settings → Community plugins → Install from file** if the plugin supports file installs. Note any features that require official verification.
4. Open a pull request against `main`. Explain the change, list tests and platforms, and include screenshots for visual changes. Leave version bumps to maintainers: merging a higher manifest version triggers publication.

## Translate a plugin

See [Auto-scroll Reading’s controls](lode-auto-scroll-reading/src/webview.js) and [Spanish dictionary](lode-auto-scroll-reading/src/locales/es.json) for a working example.

- Wrap plugin-authored labels, notices, errors, tooltips, and accessibility text in `t(...)` with a complete English literal, for example `button(t('Pause'))`. Leave user text, paths, command IDs and stored values alone.
- In **that plugin’s folder**, add `src/locales/es.json` with entries like `{ "Pause": "Pausar" }`. Use one file per language per plugin. Keep English keys exact and preserve any named placeholders. [Google Translate](https://translate.google.com/) can help draft translations; review them in context.
- Import the JSON in the plugin bundle, register the language in the local translator and add its code to the manifest’s `language` select options. API v15 doesn’t supply the app language or a global `t`. Use `api.settings?.language` in trusted views or `settings?.language` in sandbox hooks. Fall back to the English literal for missing entries.
- Test the new language and English, including long labels and missing translations. Manifest metadata stays plain JSON; `t(...)` belongs in executable code.
