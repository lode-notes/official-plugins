import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const es = JSON.parse(await readFile(new URL('./src/locales/es.json', import.meta.url), 'utf8'));
const sandbox = { Intl: undefined, recipeLocales: { es } };
runInNewContext(await readFile(new URL('./plugin.js', import.meta.url), 'utf8'), sandbox);
const plugin = sandbox.LodePlugin.default;

const source = 'Pancakes\r\nServings: 4\r\n1 1/2 | cups flour\r\n3/4 | cup milk\r\n.5 | tsp oil\r\nSalt to taste\r\n---\r\nCook until golden.';
const render = (action, state, text = source, settings = {}) => plugin.render.card({
  kind: 'block', path: 'Breakfast.md', text, settings,
  interaction: action ? { action, state } : null,
});

test('localizes recipe UI while preserving Markdown content and serving counts', () => {
  const card = render(undefined, undefined, source, { language: 'es' });
  assert.ok(card.text.includes(es['{count} servings'].replace('{count}', '4')));
  assert.ok(card.text.includes(es.Directions));
  assert.ok(card.text.includes('Cook until golden.'));
  assert.equal(card.buttons.find(({ action }) => action === 'more')?.label, es['One more serving']);
});

test('scales written quantities from the original recipe and preserves directions', () => {
  assert.match(render().text, /4 servings\n\n• 1 1\/2 cups flour/u);
  const scaled = render('more', '7');
  assert.equal(scaled.state, '8');
  assert.match(scaled.text, /• 3 cups flour\n• 1.5 cup milk\n• 1 tsp oil\n• Salt to taste\n\nDirections\nCook until golden\./u);
  assert.deepEqual(structuredClone(render('reset', scaled.state)), structuredClone(render()));
});

test('bounds serving controls and handles stale state', () => {
  assert.equal(render('less', '1').state, '1');
  assert.equal(render('more', '999').state, '999');
  assert.equal(render('more', 'garbage').state, '5');
  assert.ok(!render('less', '1').buttons.some(({ action }) => action === 'less'));
});

test('keeps malformed recipes and unscalable amounts readable', () => {
  assert.match(render(null, null, 'Pancakes\nServings: 0').text, /Pancakes\nServings: 0$/u);
  assert.match(render('more', '4', 'Pancakes\nServings: 4\n2/0 | eggs').text, /2\/0 \| eggs/u);
});

test('uses the configured serving step and rounding while keeping bounds and original quantities', () => {
  const settings = { 'serving-step': '4', 'quantity-precision': 'Up to 2 decimal places' };
  const recipe = 'Pancakes\nServings: 3\n1 | cup flour\n1/1000 | tsp salt';
  const initial = render(null, null, recipe, settings);
  assert.equal(initial.buttons.find(({ action }) => action === 'less').label, '2 fewer servings');
  const scaled = render('more', initial.state, recipe, settings);
  assert.equal(scaled.state, '7');
  assert.match(scaled.text, /2\.33 cup flour.*0\.00233333 tsp salt/su);
  assert.equal(render('more', '998', recipe, settings).state, '999');
  assert.match(render('reset', scaled.state, recipe, settings).text, /1\/1000 tsp salt/u);
});
