import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const platform = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform];
const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch];
const suffix = windows ? '.exe' : '';
const packagedHelper = new URL(`./helpers/lode-terminal-${platform}-${arch}${suffix}`, import.meta.url);
const localHelper = new URL(`./native/target/release/lode-terminal-helper${suffix}`, import.meta.url);
const usingPackagedHelper = existsSync(packagedHelper);
const executable = fileURLToPath(usingPackagedHelper ? packagedHelper : localHelper);

function input(child, data) {
  const bytes = Buffer.from(data);
  const frame = Buffer.alloc(5);
  frame[0] = 'w'.charCodeAt(0);
  frame.writeUInt32LE(bytes.length, 1);
  child.stdin.write(Buffer.concat([frame, bytes]));
}

test('the helper resizes, runs a shell in the project, and closes on EOF', { timeout: 15_000 }, async () => {
  if (usingPackagedHelper && !windows) await chmod(executable, 0o755);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'Lode terminal ')));
  const child = spawn(executable, ['180', '24'], {
    cwd: root, windowsHide: true, env: { ...process.env, ...(windows ? {} : { SHELL: '/bin/sh', PS1: '$ ' }) },
  });
  const exit = once(child, 'close');
  let screen = '';
  let diagnostic = '';
  let started = false;
  let cursorResponses = 0;
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8').on('data', (data) => {
    screen += data;
    const queries = [...screen.matchAll(/\x1b\[6n/g)].length;
    while (cursorResponses < queries) {
      input(child, '\x1b[1;1R');
      cursorResponses++;
    }
    if (!started && (windows ? screen.includes('>') : screen.includes('$ '))) {
      started = true;
      const resize = Buffer.from([114, 160, 0, 20, 0]);
      child.stdin.write(resize);
      input(child, windows ? "Write-Output ($PWD.Path); Write-Output ('LODE_' + 'INPUT')\r" : "pwd; printf 'LODE_%s\\n' INPUT\r");
    }
    if (screen.includes('LODE_INPUT') && screen.includes(root) && !child.stdin.destroyed) child.stdin.end();
  });
  child.stderr.setEncoding('utf8').on('data', (data) => { diagnostic += data; });
  const timeout = setTimeout(() => child.kill(), 10_000);
  try {
    const [code] = await exit;
    assert.equal(code, 0, `helper exit ${code}\n${diagnostic}\n${screen}`);
    assert(screen.includes(root), screen);
    assert(screen.includes('LODE_INPUT'), screen);
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null) child.kill();
    await rm(root, { recursive: true, force: true });
  }
});
