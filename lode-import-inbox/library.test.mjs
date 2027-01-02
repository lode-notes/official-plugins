import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activateLibrary, install, loadLibrary, resolvePackages } from './src/library.js';

test('shared dependencies install once before dependents', () => {
  assert.deepEqual([...resolvePackages({ a:['b','c'], b:['c'], c:[] }, 'a')], ['c','b','a']);
  assert.throws(() => resolvePackages({ a:['a'] }, 'a'));
  assert.throws(() => resolvePackages({ a:['b'] }, 'a'));
});

test('read-only folder, optional defaults, command and Markdown selection', async () => {
  const data = { 'library.json': JSON.stringify({ packages: { plan: ['base'], base: [] },
    commands: [{ title: 'Plan', template: 'Plan.md', action: 'create' }] }),
    'settings.json': '{}', 'Templates/Plan.md': 'plan', 'Libraries/base/A.md': 'a', 'Libraries/plan/B.md': 'b' };
  const source = { list: folder => Object.keys(data).filter(path => !folder || path.startsWith(folder + '/'))
      .map(path => ({name: folder ? path.slice(folder.length + 1) : path.split('/')[0], kind:'file'})),
    read: path => new TextEncoder().encode(data[path]) };
  const result = await loadLibrary(source, undefined, {}, 'plan');
  assert.equal(result.data.templates['Plan.md'], 'plan');
  assert.equal(result.data.settings, undefined);
  assert.equal(result.data.commands.length, 1);
  assert.deepEqual([...result.markdown.values()], ['a','b']);
  assert.equal((await loadLibrary(source, undefined, {'library-settings':true})).data.settings, '{}');
  data['Templates/../bad.md'] = 'x';
  await assert.rejects(loadLibrary(source, undefined, {}), /Invalid/);
  activateLibrary({platform:'mobile'});
  activateLibrary({platform:'desktop', files:{}});
});

test('updates check prior content and preserve local edits', async () => {
  let current;
  const notes = { create: (_,text) => { current = text; }, read: () => current,
    update: (_,expected,text) => { assert.equal(current, expected); current = text; } };
  const saved = {};
  const run = text => install(notes, [['A.md', text]], saved, () => {});
  await run('one');
  await run('two');
  assert.equal(current, 'two');
  current = 'custom';
  assert.deepEqual(await run('three'), ['A.md']);
  assert.equal(current, 'custom');
  await assert.rejects(install({ create() { throw Error('denied'); } }, [['B.md','b']],saved,()=>{}), /denied/);
})
