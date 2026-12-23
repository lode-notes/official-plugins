import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createCodeNavigation } from './src/navigation.js';

const read = (name) => readFile(new URL(`node_modules/${name}`, import.meta.url));
const [runtime, javascript, typescript, tsx, python, rust] = await Promise.all([
  read('web-tree-sitter/tree-sitter.wasm'),
  read('tree-sitter-javascript/tree-sitter-javascript.wasm'),
  read('tree-sitter-typescript/tree-sitter-typescript.wasm'),
  read('tree-sitter-typescript/tree-sitter-tsx.wasm'),
  read('tree-sitter-python/tree-sitter-python.wasm'),
  read('tree-sitter-rust/tree-sitter-rust.wasm'),
]);

test('bundled grammars resolve function navigation and UTF-16 ranges', async () => {
  const navigation = await createCodeNavigation(runtime, { javascript, typescript, tsx, python, rust });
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

test('syntax objects, named scopes, expansion, and errors share the parsed fence', async () => {
  const navigation = await createCodeNavigation(runtime, { javascript, python, rust });
  try {
    const source = 'class Example { run(x, y) { /* text */ return call(x, other(y), 3); } }';
    const resolve = (kind, cursor, count = 1) => navigation.resolve({ language: 'js', source, cursor, kind, count });
    const object = (kind, text, count) => {
      const { from, to } = resolve(kind, source.indexOf(text), count);
      return source.slice(from, to);
    };
    assert.equal(object('inner-argument', 'other'), 'other(y)');
    assert.equal(object('around-argument', 'other'), 'other(y), ');
    assert.equal(object('around-argument', 'other', 2), ', other(y), 3');
    assert.equal(object('inner-comment', 'text'), 'text');
    assert.equal(object('around-comment', 'text'), '/* text */');
    assert.equal(object('around-class', 'run'), source);
    assert.equal(object('inner-block', 'return'), ' /* text */ return call(x, other(y), 3); ');
    assert.equal(resolve('next-function-end', 0), source.lastIndexOf('}') - 2);
    assert.equal(resolve('previous-function-end', source.length), source.lastIndexOf('}') - 2);
    const structure = navigation.inspect('js', source);
    assert.deepEqual(structure.symbols().map(({ name }) => name), ['Example', 'run']);
    const other = source.indexOf('other');
    assert.deepEqual(structure.expand(other, other), { from: other, to: other + 5 });
    assert.deepEqual(structure.expand(other, other + 5), { from: other, to: other + 8 });
    assert.deepEqual(structure.errors(), []);
    assert.ok(navigation.inspect('js', 'function broken( {').errors().length);
    for (const [language, comment] of [['js', '// Keep */'], ['py', '# Keep */']]) {
      const inner = navigation.resolve({ language, source: comment, cursor: comment.indexOf('Keep'), kind: 'inner-comment', count: 1 });
      assert.equal(comment.slice(inner.from, inner.to), 'Keep */');
    }

    for (const [language, sample, names] of [
      ['py', 'class Example:\n    @decorator\n    def run(self, name):\n        return name\n', ['Example', 'run']],
      ['rs', 'struct Example {}\nimpl Example { fn run(&self, name: &str) { println!("{name}"); } }', ['Example', 'Example', 'run']],
    ]) {
      assert.deepEqual(navigation.inspect(language, sample).symbols().map(({ name }) => name), names);
      assert.equal(navigation.inspect(language, sample).errors().length, 0);
      const result = navigation.resolve({ language, source: sample, cursor: sample.indexOf('name'), kind: 'inner-argument', count: 1 });
      assert.ok(sample.slice(result.from, result.to).startsWith('name'));
    }
    const large = '// ' + '🪵'.repeat(50_000) + '\nfunction last() {}';
    assert.equal(navigation.resolve({ language: 'js', source: large, cursor: 0, kind: 'next-function', count: 1 }), large.indexOf('function'));
    const edited = large.replace('function last', '// New line\nfunction edited');
    assert.equal(navigation.resolve({ language: 'js', source: edited, cursor: 0, kind: 'next-function', count: 1 }), edited.indexOf('function'));
    assert.deepEqual(navigation.inspect('js', edited).symbols().map(({ name }) => name), ['edited']);
    assert.deepEqual(navigation.inspect('js', edited.replace('🪵', '🪴')).symbols().map(({ name }) => name), ['edited']);
    assert.deepEqual(navigation.inspect('js', large).symbols().map(({ name }) => name), ['last']);
  } finally {
    navigation.dispose();
  }
});
