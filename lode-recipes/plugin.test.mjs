import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const sandbox = { Intl: undefined };
runInNewContext(await readFile(new URL('./plugin.js', import.meta.url), 'utf8'), sandbox);
const plugin = sandbox.LodePlugin.default;

const source = 'Pancakes\r\nServings: 4\r\n1 1/2 | cups flour\r\n3/4 | cup milk\r\n.5 | tsp oil\r\nSalt to taste\r\n---\r\nCook until golden.';
const render = (action, state, text = source) => plugin.render.card({
  kind: 'block', path: 'Breakfast.md', text, settings: {},
  interaction: action ? { action, state } : null,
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
