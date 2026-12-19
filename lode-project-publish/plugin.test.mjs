import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadProfiles, saveProfiles, updateProfile } from './src/profiles.ts';

test('preserves existing project profiles and applies scoped edits', () => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  };
  const project = 'C:/Notes';
  const profile = { name: 'Travel', title: 'My Travels', notes: ['Trips.md'], images: true };
  storage.set('lode.built-in-settings.v1.' + JSON.stringify([project, 'publish']), JSON.stringify([profile]));
  assert.deepEqual(loadProfiles(project), [profile]);
  assert.deepEqual(loadProfiles('C:/Other'), []);
  assert.throws(() => updateProfile([profile], '', { ...profile, name: ' travel ' }), /unique name/);
  const replacement = { ...profile, name: 'Places', title: 'Selected Trips', images: false };
  const edits = updateProfile(loadProfiles(project), profile.name, { ...replacement, name: ' Places ' });
  saveProfiles(project, edits);
  assert.deepEqual(loadProfiles(project), [replacement]);
});
