const maximumServings = 999;
const quantityPattern = /^(?:(\d+) )?(\d+)\/(\d+)$|^(\d+(?:\.\d+)?|\.\d+)$/u;

function quantity(value) {
  const match = quantityPattern.exec(value);
  if (!match) return NaN;
  const [, whole = '0', numerator, denominator, decimal] = match;
  return decimal === undefined ? Number(whole) + Number(numerator) / Number(denominator) : Number(decimal);
}

function scaledQuantity(value, precision) {
  const places = precision === 'Up to 2 decimal places' ? 2 : precision === 'Up to 3 decimal places' ? 3 : undefined;
  if (places !== undefined) {
    const rounded = Number(value.toFixed(places));
    if (rounded !== 0) return String(rounded);
  }
  return String(Number(value.toPrecision(6)));
}

function renderCard({ text, interaction, settings = {} }) {
  const locale = typeof settings.language === 'string' ? settings.language.trim() : 'en';
  const catalog = typeof recipeLocales !== 'undefined' && Object.hasOwn(recipeLocales, locale)
    ? recipeLocales[locale] : undefined;
  const t = (message, values = {}) => (catalog?.[message] ?? message)
    .replace(/\{(\w+)\}/g, (placeholder, name) => String(values[name] ?? placeholder));
  const [title, servingLine, ...lines] = text.trim().split(/\r?\n/u);
  const base = Number(/^Servings:\s*(\d+)$/iu.exec(servingLine?.trim())?.[1]);
  const divider = lines.findIndex((line) => line.trim() === '---');
  const ingredients = (divider < 0 ? lines : lines.slice(0, divider)).map((line) => line.trim()).filter(Boolean);
  if (!title?.trim() || !Number.isInteger(base) || base < 1 || base > maximumServings || !ingredients.length) {
    return { text: t('Recipe needs a title, a Servings line (1-{max}), and at least one ingredient.', { max: maximumServings }) + '\n\n' + text };
  }

  const previous = Number(interaction?.state);
  const step = settings['serving-step'] === '4' ? 4 : settings['serving-step'] === '2' ? 2 : 1;
  let servings = Number.isInteger(previous) && previous >= 1 && previous <= maximumServings ? previous : base;
  if (interaction?.action === 'less') servings = Math.max(1, servings - step);
  if (interaction?.action === 'more') servings = Math.min(maximumServings, servings + step);
  if (interaction?.action === 'reset') servings = base;
  const fewer = Math.min(step, servings - 1);
  const more = Math.min(step, maximumServings - servings);

  const scaled = ingredients.map((line) => {
    const separator = line.indexOf('|');
    if (separator < 0) return '• ' + line;
    const amount = line.slice(0, separator).trim();
    const ingredient = line.slice(separator + 1).trim();
    const result = quantity(amount) * (servings / base);
    if (!Number.isFinite(result) || !ingredient) return '• ' + line;
    return '• ' + (servings === base ? amount : scaledQuantity(result, settings['quantity-precision'])) + ' ' + ingredient;
  });
  const directions = divider < 0 ? '' : lines.slice(divider + 1).join('\n').trim();
  return {
    text: [title.trim(), servings === 1 ? t('1 serving') : t('{count} servings', { count: servings }), '', ...scaled,
      ...(directions ? ['', t('Directions'), directions] : [])].join('\n'),
    state: String(servings),
    buttons: [
      ...(fewer ? [{ label: fewer === 1 ? t('One fewer serving') : t('{count} fewer servings', { count: fewer }), action: 'less' }] : []),
      ...(more ? [{ label: more === 1 ? t('One more serving') : t('{count} more servings', { count: more }), action: 'more' }] : []),
      ...(servings !== base ? [{ label: t('Reset servings'), action: 'reset' }] : []),
    ],
  };
}

globalThis.LodePlugin = { default: { render: { card: renderCard } } };
