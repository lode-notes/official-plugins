export function localeCode(language = '') {
  const code = String(language).toLowerCase().replaceAll('_', '-');
  if (code === 'spanish') return 'es';
  if (/^zh(?:-|$)/.test(code)) {
    return /-(?:hant|tw|hk|mo)(?:-|$)/.test(code) ? 'zh-TW' : 'zh-CN';
  }
  return /^[a-z]{2,3}(?=[-.]|$)/.exec(code)?.[0] ?? 'en';
}

export function translator(dictionary = {}) {
  return (english, values = {}) => {
    const message = Object.hasOwn(dictionary, english) ? dictionary[english] : english;
    return message.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
  };
}
