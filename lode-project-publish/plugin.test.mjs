import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadProfiles, saveProfiles, updateProfile } from './src/profiles.ts';
import { parseRedirects, prepareSidebar, renderSidebar } from './src/navigation.ts';
import { publishLanguages } from './src/languages.ts';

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
  const curated = { ...replacement, sidebar: 'Trips\n  Home | Trips.md', redirects: 'notes/trips-old.html | Trips.md' };
  saveProfiles(project, updateProfile([replacement], replacement.name, curated));
  assert.deepEqual(loadProfiles(project), [curated]);
});

test('groups published translations and falls back to the configured language', () => {
  const properties = (language) => [
    { name: 'publish-translation', data: 'start' },
    ...(language === undefined ? [] : [{ name: 'publish-language', data: language }]),
  ];
  const languages = publishLanguages('en');
  assert.equal(languages.add('Start.md', properties()), 'en');
  assert.equal(languages.add('Começar.md', properties('pt-br')), 'pt-BR');
  assert.equal(languages.preferred('Start.md', 'pt-BR'), 'Começar.md');
  assert.equal(languages.preferred('Começar.md', 'fr'), 'Start.md');
  assert.equal(languages.preferred('Other.md', 'fr'), 'Other.md');
  assert.throws(() => languages.add('Duplicate.md', properties('PT-br')), /both use pt-BR/);
  assert.throws(() => languages.add('Broken.md', properties('../fr')), /publish-language/);
  assert.throws(() => publishLanguages('en/../fr'), /Default publishing language/);
  assert.equal(publishLanguages('').add('Legacy.md', properties(false)), '');
  const noDefault = publishLanguages('en');
  noDefault.add('Commencer.md', properties('fr'));
  assert.equal(noDefault.preferred('Commencer.md', 'de'), 'Commencer.md');
});

test('uses the closest sidebar override and rejects unsafe or ambiguous inputs', () => {
  const warnings = new Set();
  const menus = prepareSidebar('Main\n  Home | Home.md\n@ Guides/\nGuides\n@ Guides/Private/', new Map([
    ['Home.md', 'notes/home.html'],
  ]), warnings);
  const render = (path, url = '') => renderSidebar(menus, path, url, false, (text) => text);
  assert.match(render('Other/Nested/Note.md'), /Main/);
  assert.match(render('Guides/Nested/Note.md'), />Guides</);
  assert.equal(render('Guides/Private/Nested/Note.md'), '');
  assert.match(render('Home.md', 'notes/home.html'), /<details open>.*aria-current="page"/);
  assert.throws(() => prepareSidebar('  Orphan', new Map(), warnings), /Sidebar line 1/);
  assert.throws(() => prepareSidebar('Script | javascript:alert(1)', new Map(), warnings), /Sidebar line 1/);
  assert.throws(() => parseRedirects('notes/../index.html | Home.md'), /Old URL line 1/);
  assert.throws(() => parseRedirects('notes/con.html | Home.md'), /Old URL line 1/);
  assert.throws(() => parseRedirects('notes/home.html | New.md\nnotes/home.html | Other.md'), /already listed/);
});
