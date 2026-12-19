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
  await client.commit('Finish the plan', 'observed-index');
  assert.equal(await client.sync(), 'Pushed local commits.');
  assert.deepEqual(requests, [
    { kind: 'diff', source: { kind: 'working' }, path: 'Notes/Plan.md' },
    { kind: 'stage', path: 'Notes/Plan.md' },
    { kind: 'unstage', path: 'Notes/Plan.md' },
    { kind: 'commit', message: 'Finish the plan', indexKey: 'observed-index' },
    { kind: 'sync' },
  ]);
});
