// Startup safety for tasks.json (server/store.ts): corrupt JSON must be preserved as tasks.json.broken-<ts> rather
// than silently overwritten on the next save, and non-ENOENT read errors must refuse to start empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORE = fileURLToPath(new URL('./store.ts', import.meta.url));

function runStore(dataDir: string, code: string) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, TASKDESK_DATA: dataDir, TASKDESK_MOBILE: '0' },
    encoding: 'utf8',
  });
}

test('corrupt tasks.json is preserved as tasks.json.broken-* before any subsequent write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-storeload-'));
  try {
    const corrupt = '[{"id":"11111111","title":"Important task"';
    fs.writeFileSync(path.join(dir, 'tasks.json'), corrupt);
    const r = runStore(
      dir,
      `import * as store from ${JSON.stringify(STORE)};
       const before = store.listTasks().length;
       store.createTask({ prompt: 'new', cwd: ${JSON.stringify(dir)}, model: 'm' });
       store.flushTasks();
       console.log(JSON.stringify({ before, after: store.listTasks().length }));`,
    );
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout.trim()), { before: 0, after: 1 });
    assert.match(r.stderr, /tasks\.json\.broken-/);
    const backups = fs.readdirSync(dir).filter((f) => f.startsWith('tasks.json.broken-'));
    assert.equal(backups.length, 1, `expected one .broken backup, found: ${fs.readdirSync(dir)}`);
    assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), corrupt);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('non-array tasks.json is preserved as tasks.json.broken-* instead of crashing or silently wiping', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-storeload-'));
  try {
    const wrong = '{"not":"an-array"}';
    fs.writeFileSync(path.join(dir, 'tasks.json'), wrong);
    const r = runStore(
      dir,
      `import * as store from ${JSON.stringify(STORE)};
       console.log(store.listTasks().length);`,
    );
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), '0');
    const backups = fs.readdirSync(dir).filter((f) => f.startsWith('tasks.json.broken-'));
    assert.equal(backups.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), wrong);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('unreadable tasks.json throws on startup instead of starting empty and wiping the file', (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores chmod 000');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-storeload-'));
  const file = path.join(dir, 'tasks.json');
  const original = '[{"id":"keep-me","title":"Do not lose"}]';
  try {
    fs.writeFileSync(file, original);
    fs.chmodSync(file, 0o000);
    const r = runStore(
      dir,
      `import * as store from ${JSON.stringify(STORE)};
       console.log(store.listTasks().length);`,
    );
    assert.notEqual(r.status, 0, 'expected non-zero exit when tasks.json cannot be read');
    assert.match(r.stderr, /tasks\.json could not be read/);
    fs.chmodSync(file, 0o600);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  } finally {
    try { fs.chmodSync(file, 0o600); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('missing tasks.json (ENOENT) starts cleanly with an empty list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-storeload-'));
  try {
    const out = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', `import * as store from ${JSON.stringify(STORE)}; console.log(store.listTasks().length);`],
      { env: { ...process.env, TASKDESK_DATA: dir, TASKDESK_MOBILE: '0' }, encoding: 'utf8' },
    );
    assert.equal(out.trim(), '0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
