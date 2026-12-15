const maximumServings = 999;
const quantityPattern = /^(?:(\d+) )?(\d+)\/(\d+)$|^(\d+(?:\.\d+)?|\.\d+)$/u;
const numberFormat = new Intl.NumberFormat('en', { maximumSignificantDigits: 6, useGrouping: false });

function quantity(value) {
  const match = quantityPattern.exec(value);
  if (!match) return NaN;
  const [, whole = '0', numerator, denominator, decimal] = match;
  return decimal === undefined ? Number(whole) + Number(numerator) / Number(denominator) : Number(decimal);
}

function renderCard({ text, interaction }) {
  const [title, servingLine, ...lines] = text.trim().split(/\r?\n/u);
  const base = Number(/^Servings:\s*(\d+)$/iu.exec(servingLine?.trim())?.[1]);
  const divider = lines.findIndex((line) => line.trim() === '---');
  const ingredients = (divider < 0 ? lines : lines.slice(0, divider)).map((line) => line.trim()).filter(Boolean);
  if (!title?.trim() || !Number.isInteger(base) || base < 1 || base > maximumServings || !ingredients.length) {
    return { text: 'Recipe needs a title, a Servings line (1–999), and at least one ingredient.\n\n' + text };
  }

  const previous = Number(interaction?.state);
  let servings = Number.isInteger(previous) && previous >= 1 && previous <= maximumServings ? previous : base;
  if (interaction?.action === 'less') servings = Math.max(1, servings - 1);
  if (interaction?.action === 'more') servings = Math.min(maximumServings, servings + 1);
  if (interaction?.action === 'reset') servings = base;

  const scaled = ingredients.map((line) => {
    const separator = line.indexOf('|');
    if (separator < 0) return '• ' + line;
    const amount = line.slice(0, separator).trim();
    const ingredient = line.slice(separator + 1).trim();
    const result = quantity(amount) * (servings / base);
    if (!Number.isFinite(result) || !ingredient) return '• ' + line;
    return '• ' + (servings === base ? amount : numberFormat.format(result)) + ' ' + ingredient;
  });
  const directions = divider < 0 ? '' : lines.slice(divider + 1).join('\n').trim();
  return {
    text: [title.trim(), servings + (servings === 1 ? ' serving' : ' servings'), '', ...scaled,
      ...(directions ? ['', 'Directions', directions] : [])].join('\n'),
    state: String(servings),
    buttons: [
      ...(servings > 1 ? [{ label: 'One fewer serving', action: 'less' }] : []),
      ...(servings < maximumServings ? [{ label: 'One more serving', action: 'more' }] : []),
      ...(servings !== base ? [{ label: 'Reset servings', action: 'reset' }] : []),
    ],
  };
}

export default { render: { card: renderCard } };
