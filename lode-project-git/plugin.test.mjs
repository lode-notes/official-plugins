import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gitClient } from './src/git.ts';

test('Git requests carry a typed action and the panel lifetime', async () => {
  const controller = new AbortController();
  const requests = [];
  const host = {
    async request(action, signal) {
      assert.equal(signal, controller.signal);
      requests.push(action);
      return action.kind === 'sync' ? 'Pushed local commits.' : null;
    },
  };
  const client = gitClient(host, controller.signal);
  await client.diff({ kind: 'working' }, 'Notes/Plan.md');
  await client.stage('Notes/Plan.md', true);
  await client.stage('Notes/Plan.md', false);
  await client.conflict('Notes/Plan.md');
  await client.resolveConflict('Notes/Plan.md', 'reviewed-conflict', { kind: 'text', markdown: 'Combined\n' });
  await client.commitMerge('reviewed-merge');
  await client.commit('Finish the plan', 'observed-index');
  assert.equal(await client.sync(), 'Pushed local commits.');
  assert.deepEqual(requests, [
    { kind: 'diff', source: { kind: 'working' }, path: 'Notes/Plan.md' },
    { kind: 'stage', path: 'Notes/Plan.md' },
    { kind: 'unstage', path: 'Notes/Plan.md' },
    { kind: 'conflict', path: 'Notes/Plan.md' },
    { kind: 'resolveConflict', path: 'Notes/Plan.md', key: 'reviewed-conflict', resolution: { kind: 'text', markdown: 'Combined\n' } },
    { kind: 'commitMerge', indexKey: 'reviewed-merge' },
    { kind: 'commit', message: 'Finish the plan', indexKey: 'observed-index' },
    { kind: 'sync' },
  ]);
});

test('requesting a note revision uses a read-only commit diff and accepts an empty note', async () => {
  const signal = new AbortController().signal;
  const id = 'a'.repeat(40);
  const path = 'Notes/Plan.md';
  const client = gitClient({ async request(action, operation) {
    assert.equal(operation, signal);
    assert.deepEqual(action, { kind: 'diff', source: { kind: 'commit', id }, path, includeRevision: true });
    return { text: '', truncated: false, revision: '' };
  } }, signal);
  assert.equal(await client.noteRevision(id, path), '');
});
