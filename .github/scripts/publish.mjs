import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { maxPluginPackageBytes } from '../../shared/package-size.mjs';

const entryFields = ['id', 'name', 'author', 'description', 'version', 'apiVersion'];
const gallery = new Set(['gallery.png', 'gallery.jpg', 'gallery.jpeg', 'gallery.webp']);
const legacyCatalogPath = 'contents/catalog.json';
const officialCatalogPath = 'contents/catalog-v1.6.json';
const upgradeNotice = ' Newer releases require Lode 1.6.0 or later.';

export function seedOfficialCatalog(legacy) {
  return {
    ...legacy,
    plugins: legacy.plugins.map((entry) => ({
      ...entry,
      description: entry.description.endsWith(upgradeNotice)
        ? entry.description.slice(0, -upgradeNotice.length) : entry.description,
    })),
  };
}

function versionParts(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Invalid plugin version: ${version}`);
  }
  const parts = version.split('.').map(Number);
  if (parts.some((part) => part > 0xffffffff)) throw new Error(`Invalid plugin version: ${version}`);
  return parts;
}

function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function releaseListing(directory, folder, repository, manifest) {
  const entry = JSON.parse(readFileSync(join(directory, 'catalog-entry.json'), 'utf8'));
  const { id, version } = manifest;
  versionParts(version);
  const slug = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
  const asset = `${id}-${version}.lode-plugin`;
  const tag = `${folder}-v${version}`;
  if (id.length > 96 || !id.includes('.') || id.startsWith('lode.')
    || !id.split('.').every((part) => slug.test(part))
    || !Number.isInteger(entry.apiVersion) || entry.apiVersion < 1 || entry.apiVersion > 0xffffffff
    || entryFields.some((key) => entry[key] !== manifest[key])
    || entry.repository !== repository || entry.asset !== asset || asset.length > 160
    || entry.tag !== tag || tag.length > 96
    || (entry.image !== undefined && !gallery.has(entry.image))
    || Object.keys(entry).some((key) => ![...entryFields, 'repository', 'asset', 'tag', 'sha256', 'image'].includes(key))) {
    throw new Error(`Invalid catalog-entry.json for ${tag}`);
  }
  for (const [key, limit] of [['name', 80], ['author', 80], ['description', 360]]) {
    const value = entry[key];
    if (typeof value !== 'string' || !value.trim() || [...value].length > limit || /\p{Cc}/u.test(value)) {
      throw new Error(`Invalid ${key} for ${tag}`);
    }
  }
  const bytes = readFileSync(join(directory, asset));
  if (bytes.length > maxPluginPackageBytes || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
    throw new Error(`Invalid size or checksum for ${asset}`);
  }
  const bundle = JSON.parse(bytes.toString('utf8'));
  if (bundle.format !== 1 || entryFields.some((key) => bundle.manifest?.[key] !== entry[key])) {
    throw new Error(`Packaged manifest does not match the catalog entry for ${tag}`);
  }
  return entry;
}

export function withListing(catalog, entry) {
  if (catalog.format !== 1) throw new Error('Expected official catalog format 1.');
  const index = catalog.plugins.findIndex(({ id }) => id === entry.id);
  const current = catalog.plugins[index];
  if (current && current.repository !== entry.repository) throw new Error(`Publisher changed for ${entry.id}`);
  if (catalog.blocked.includes(entry.sha256) || (current && compareVersions(current.version, entry.version) >= 0)) {
    return null;
  }
  if (catalog.plugins.some(({ id, sha256 }) => id !== entry.id && sha256 === entry.sha256)) {
    throw new Error(`Another listing already uses the checksum for ${entry.id}`);
  }
  const plugins = [...catalog.plugins];
  if (current) plugins[index] = entry;
  else plugins.push(entry);
  // Withdraw the separate listing only once the merged package is available.
  const retireKanban = entry.id === 'lode-tools.tasks-planning' && compareVersions(entry.version, '0.5.0') >= 0;
  const retireCompletions = entry.id === 'lode-tools.spell-check' && compareVersions(entry.version, '0.2.0') >= 0;
  const retireImportPlugins = entry.id === 'lode-tools.import-inbox' && compareVersions(entry.version, '0.3.0') >= 0;
  const retiredIds = [];
  if (entry.id === 'lode-tools.visual-workspace' && compareVersions(entry.version, '0.7.0') >= 0) {
    retiredIds.push('lode-tools.bases-map');
  }
  if (entry.id === 'lode-tools.ebook-reader' && compareVersions(entry.version, '0.2.0') >= 0) {
    retiredIds.push('lode-tools.auto-scroll-reading');
  }
  if (retireKanban && compareVersions(entry.version, '0.6.0') >= 0) retiredIds.push('lode-tools.runbooks', 'lode-tools.meeting-notes');
  if (retireKanban) retiredIds.push('lode-tools.kanban');
  if (retireCompletions) retiredIds.push('lode-tools.completions');
  if (retireImportPlugins) retiredIds.push('lode-tools.importer', 'lode-tools.loose-files');
  if (retireImportPlugins && compareVersions(entry.version, '0.5.0') >= 0) retiredIds.push('lode-tools.reading-highlight-sync');
  return { ...catalog, plugins: plugins.filter(({ id, repository }) => !retiredIds.includes(id) || repository !== entry.repository) };
}

async function publish(folder) {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA } = process.env;
  if (!GH_TOKEN || !GITHUB_REPOSITORY || !/^[a-f0-9]{40}$/.test(GITHUB_SHA)
    || !/^lode-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(folder)) throw new Error('Invalid GitHub Actions release context.');

  const gh = (args) => execFileSync('gh', [...args, '--repo', GITHUB_REPOSITORY], { stdio: 'inherit' });
  const request = (path, options = {}) => fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${GH_TOKEN}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(30_000),
  });
  const json = async (response) => {
    if (!response.ok) throw new Error(`GitHub API returned ${response.status}: ${await response.text()}`);
    return response.json();
  };
  const readCatalog = (file) => JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  const getCatalog = async () => {
    const response = await request(`${officialCatalogPath}?ref=main`);
    if (response.status === 404) {
      const legacy = await json(await request(`${legacyCatalogPath}?ref=main`));
      return { catalog: seedOfficialCatalog(readCatalog(legacy)) };
    }
    const file = await json(response);
    return { sha: file.sha, catalog: readCatalog(file) };
  };
  const manifest = JSON.parse(readFileSync(`${folder}/manifest.json`, 'utf8'));
  const entry = releaseListing('dist', folder, GITHUB_REPOSITORY, manifest);
  const initial = await getCatalog();
  if (!withListing(initial.catalog, entry)) {
    console.log(`${entry.tag} is already listed, superseded, or blocked.`);
    return;
  }

  const releasePath = `releases/tags/${entry.tag}`;
  let release = await request(releasePath);
  if (release.status === 404) {
    // Pin the tag before uploading so a concurrent build cannot publish bytes for a different commit.
    const tag = await request('git/refs', {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/tags/${entry.tag}`, sha: GITHUB_SHA }),
    });
    if (tag.status === 422) {
      const commit = await json(await request(`commits/${entry.tag}`));
      if (commit.sha !== GITHUB_SHA) throw new Error(`${entry.tag} is already pinned to another commit.`);
    } else {
      await json(tag);
    }
    try {
      gh(['release', 'create', entry.tag, join('dist', entry.asset), join('dist', 'catalog-entry.json'),
        '--verify-tag', '--generate-notes', '--latest=false']);
    } catch (error) {
      release = await request(releasePath);
      if (!release.ok) throw error;
    }
    release = await request(releasePath);
  }
  const published = await json(release);
  if (published.draft || published.prerelease) throw new Error(`${entry.tag} is not a public stable release.`);

  const download = mkdtempSync(join(tmpdir(), 'lode-release-'));
  try {
    gh(['release', 'download', entry.tag, '--pattern', entry.asset, '--pattern', 'catalog-entry.json', '--dir', download]);
    // A retry lists the original uploaded package even if a fresh build has different bytes.
    const publishedEntry = releaseListing(download, folder, GITHUB_REPOSITORY, manifest);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { sha, catalog } = await getCatalog();
      const updated = withListing(catalog, publishedEntry);
      if (!updated) return;
      const content = Buffer.from(`${JSON.stringify(updated, null, 2)}\n`);
      if (updated.plugins.length > 2000 || content.length > 1024 * 1024) throw new Error('Official catalog is full.');
      const response = await request(officialCatalogPath, {
        method: 'PUT',
        body: JSON.stringify({
          message: `List official plugin ${entry.tag}`,
          branch: 'main',
          sha,
          content: content.toString('base64'),
        }),
      });
      const createdConcurrently = response.status === 422 && !sha
        && (await request(`${officialCatalogPath}?ref=main`)).ok;
      if ((response.status === 409 || createdConcurrently) && attempt < 7) {
        await setTimeout((attempt + 1) * 200 + Math.random() * 500);
        continue;
      }
      await json(response);
      console.log(`Listed ${entry.tag} in the official catalog.`);
      return;
    }
  } finally {
    rmSync(download, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await publish(process.argv[2]);
