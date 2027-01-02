export function createTranslator(catalogs, getLocale) {
  return (source, values) => {
    const locale = getLocale?.() || globalThis.document?.documentElement.lang || globalThis.navigator?.language || 'en';
    const text = catalogs[locale]?.[source] ?? catalogs[locale.split('-')[0]]?.[source] ?? catalogs.en?.[source] ?? source;
    return values ? text.replace(/\{([a-zA-Z]\w*)\}/g, (placeholder, name) =>
      Object.hasOwn(values, name) ? String(values[name]) : placeholder) : text;
  };
}

export const t = createTranslator({});
