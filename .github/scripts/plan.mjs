import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';

const { BASE_SHA, GITHUB_OUTPUT, PLUGIN_FOLDER } = process.env;
const changedFiles = BASE_SHA && !/^0+$/.test(BASE_SHA)
  ? execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', BASE_SHA, 'HEAD'], { encoding: 'utf8' }).split('\0')
  : [];
const checkAll = !BASE_SHA || /^0+$/.test(BASE_SHA)
  || changedFiles.some((file) => /^(shared|\.github\/(scripts|workflows))\//.test(file));
const changedFolders = new Set(changedFiles.map((file) => file.split('/')[0]));
const plugins = [];
const ids = new Set();
for (const directory of readdirSync('.', { withFileTypes: true })) {
  const folder = directory.name;
  if (!directory.isDirectory() || !/^lode-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(folder)
    || !existsSync(`${folder}/manifest.json`)) continue;
  const { id } = JSON.parse(readFileSync(`${folder}/manifest.json`, 'utf8'));
  if (ids.has(id)) throw new Error(`Duplicate official plugin ID: ${id}`);
  ids.add(id);
  if (PLUGIN_FOLDER ? PLUGIN_FOLDER !== folder : !checkAll && !changedFolders.has(folder)) continue;
  plugins.push({ folder, native: existsSync(`${folder}/native/Cargo.toml`) });
}
if (PLUGIN_FOLDER && !plugins.length) throw new Error(`Unknown official plugin folder: ${PLUGIN_FOLDER}`);
const output = `plugins=${JSON.stringify(plugins)}`;
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${output}\n`);
else console.log(output);
