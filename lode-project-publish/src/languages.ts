import { t } from './translate.js';
type Properties = readonly { name: string; data: unknown }[];

export function publishLanguage(value: unknown, label: string) {
  if (typeof value === 'string') {
    const code = value.trim();
    // The published route (including its locale) must fit the live preview's 100-byte file name limit.
    if (code.length <= 24 && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(code)) {
      try {
        const language = new Intl.Locale(code).baseName;
        if (language.length <= 24) return language;
      } catch { /* Invalid language tag. */ }
    }
  }
  throw new Error(t('{label}: enter a language tag such as en, fr, or pt-BR (up to 24 characters).', { label }));
}

export function publishLanguages(defaultLanguage: string) {
  const primary = defaultLanguage.trim() ? publishLanguage(defaultLanguage, 'Default publishing language') : '';
  const groups = new Map<string, Map<string, string>>();
  const membership = new Map<string, Map<string, string>>();

  return {
    primary,
    add(path: string, properties: Properties) {
      if (!primary) return '';
      const locale = properties.find(({ name }) => name === 'publish-language');
      const language = locale ? publishLanguage(locale.data, `“${path}” publish-language`) : primary;
      const group = properties.find(({ name }) => name === 'publish-translation');
      if (group) {
        const key = typeof group.data === 'string' && group.data.trim();
        if (!key) throw new Error(t('“{path}” publish-translation: enter a shared text ID for this note and its translations.', { path }));
        if (!groups.has(key)) groups.set(key, new Map());
        const versions = groups.get(key)!;
        const duplicate = versions.get(language);
        if (duplicate) throw new Error(t('“{duplicate}” and “{path}” both use {language} for translation ID “{key}”.', { duplicate, path, language, key }));
        versions.set(language, path);
        membership.set(path, versions);
      }
      return language;
    },
    versions: (path: string) => membership.get(path),
    preferred(path: string, language: string) {
      const versions = membership.get(path);
      return versions?.get(language) ?? versions?.get(primary) ?? path;
    },
  };
}
