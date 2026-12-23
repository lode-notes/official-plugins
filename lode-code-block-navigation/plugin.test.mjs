import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createCodeNavigation } from './src/navigation.js';

const read = (name) => readFile(new URL(`node_modules/${name}`, import.meta.url));
const [runtime, javascript, typescript, tsx] = await Promise.all([
  read('web-tree-sitter/tree-sitter.wasm'),
  read('tree-sitter-javascript/tree-sitter-javascript.wasm'),
  read('tree-sitter-typescript/tree-sitter-typescript.wasm'),
  read('tree-sitter-typescript/tree-sitter-tsx.wasm'),
]);

test('bundled grammars resolve function navigation and UTF-16 ranges', async () => {
  const navigation = await createCodeNavigation(runtime, { javascript, typescript, tsx });
  try {
    const source = '// 🪵\nexport function first() { return 1; }\nconst second = () => 2;\nclass C { third() {} }';
    const resolve = (kind, cursor, count = 1) => navigation.resolve({ language: 'js', source, cursor, kind, count });
    assert.equal(resolve('next-function', 0), source.indexOf('export'));
    assert.equal(resolve('next-function', 0, 2), source.indexOf('const'));
    assert.equal(resolve('previous-function', source.length, 3), source.indexOf('export'));
    assert.equal(resolve('next-function', source.indexOf('third')), undefined);
    const first = source.indexOf('first');
    const body = resolve('inner-function', first);
    assert.equal(source.slice(body.from, body.to), ' return 1; ');
    const outer = resolve('around-function', source.indexOf('2'));
    assert.equal(source.slice(outer.from, outer.to), 'const second = () => 2;');
    assert.equal(resolve('around-function', 0), undefined);

    for (const [language, sample, expected] of [
      ['ts', 'const f = (n: number): number => n * 2;', 'n * 2'],
      ['tsx', 'const App = (): JSX.Element => <div>Hello</div>;', '<div>Hello</div>'],
      ['jsx', 'export default () => <div>Hello</div>;', '<div>Hello</div>'],
    ]) {
      const inner = navigation.resolve({ language, source: sample, cursor: 2, kind: 'inner-function', count: 1 });
      assert.equal(sample.slice(inner.from, inner.to), expected);
    }
    const nested = 'function outer() { function inner() { return 3; } }';
    const secondInner = navigation.resolve({ language: 'js', source: nested, cursor: nested.indexOf('return'), kind: 'inner-function', count: 2 });
    assert.equal(nested.slice(secondInner.from, secondInner.to), ' function inner() { return 3; } ');
    assert.equal(navigation.resolve({ language: 'python', source, cursor: first, kind: 'inner-function', count: 1 }), undefined);
    assert.equal(navigation.resolve({ language: 'js', source: 'function f() {', cursor: 2, kind: 'around-function', count: 1 }), undefined);
  } finally {
    navigation.dispose();
  }
});
