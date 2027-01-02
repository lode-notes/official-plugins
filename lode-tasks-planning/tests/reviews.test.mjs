import assert from 'node:assert/strict';
import test from 'node:test';
import { markReviewed, registerReviews } from '../src/runbooks/reviews.js';
import { reviewSchedule } from '../../shared/note-review.mjs';

test('uses calendar days, treats the due date as current, and includes never-reviewed notes', () => {
  assert.deepEqual(reviewSchedule(2, '2028-02-28', '2028-03-01'), { due: '2028-03-01', status: 'Current' });
  assert.deepEqual(reviewSchedule(2, '2028-02-28', '2028-03-02'), { due: '2028-03-01', status: 'Overdue' });
  assert.deepEqual(reviewSchedule(30, '2026-02-30'), { due: null, status: 'Needs review' });
  for (const invalid of [null, '30', 0, -1, 1.5, 36501]) assert.equal(reviewSchedule(invalid, null), undefined);
});

test('records a review in frontmatter and preserves the body, BOM, and newline style', () => {
  const body = '\r\n```lode-runbook\r\nid: run\r\nSteps\r\n- [ ] Confirm\t \r\n```\r\n';
  const source = '\ufeff---\r\nowner: Ops # maintainer\r\nreview-interval: 30\r\n...\r\n' + body;
  const next = markReviewed(source, '2026-12-28');
  assert.equal(next, source.replace('...\r\n', 'last-reviewed: 2026-12-28\r\n...\r\n'));
  assert.equal(markReviewed(next, '2026-12-28'), next);
  assert.equal(markReviewed(next, '2026-12-29'), next.replace('2026-12-28', '2026-12-29'));
  assert.throws(() => markReviewed('# A regular note'), /Set review-interval/);
  assert.throws(() => markReviewed('---\nreview-interval: 30\nbroken: [\n---\n'), /Set review-interval/);
});

test('keeps the banner and verification safe if a project denies vault permissions', async () => {
  let command, mount;
  const source = '---\nreview-interval: 30\n---\n\nBody\n';
  registerReviews({
    document: {},
    notes: {
      read: async () => source,
      update: async () => { throw new Error('Needs vault:modify'); },
      watchIndex: () => { throw new Error('Needs vault:read'); },
    },
    workspace: { registerWidget(_location, callback) { mount = callback; } },
    commands: { register(_id, value) { command = value; } },
    bases: { registerFormula() {} },
    addStyle() {},
  });
  const ownerDocument = { createElement: () => Object.assign(new EventTarget(), { append() {}, setAttribute() {} }) };
  assert.doesNotThrow(() => mount({ ownerDocument },
    { path: 'Run.md', signal: new AbortController().signal }));
  await assert.rejects(command.run({ path: 'Run.md' }), /Needs vault:modify/);
});
