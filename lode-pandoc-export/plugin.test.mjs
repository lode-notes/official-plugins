import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pandocMarkdown, preparePandocSource } from './src/source.ts';

test('citation conversion strips file-bearing note metadata and keeps document properties', async () => {
  const header = 'title: Field Guide\nauthor: [Casey Quinn, A. Coates]\nbibliography: ignored.bib\n';
  const body = '# Chapter\n\nSee [@quinn].';
  const frontmatter = '---\n' + header + '---\n';
  const note = { title: 'A note', name: 'A note', markdown: frontmatter + body,
    header: { text: header, end: frontmatter.length },
    render: () => assert.fail('Citation mode should use Markdown'),
  };
  const result = await preparePandocSource(note, 'html5', true, (source) => ({ source, ranges: [] }));
  assert.deepEqual(result, { source: body, metadata: { title: 'Field Guide', author: ['Casey Quinn', 'A. Coates'] } });
});

test('citation conversion moves link text styling into a Pandoc span', () => {
  const source = '[Link](target){green,u}';
  const ranges = [{ from: 14, to: source.length, appearance: 'color: green', attributes: { underline: true }, link: { from: 1, to: 5 } }];
  assert.equal(pandocMarkdown(source, () => ({ source, ranges })), '[[Link]{.underline style="color: green"}](target)');
});
