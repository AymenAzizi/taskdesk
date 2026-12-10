import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeTab, crumbs, openTab, splitDiff, statusWord, toggleTab, tabLabel, parentOf } from './sidepane.ts';

test('tabs: open focuses an open tab, adds a new one after the active one', () => {
  let p = openTab(null, { kind: 'changes' });
  p = openTab(p, { kind: 'files' });
  assert.equal(p.active, 1);
  p = openTab(p, { kind: 'changes' });
  assert.equal(p.active, 0);
  p = openTab(p, { kind: 'file', path: 'a/b.md' });
  assert.deepEqual(p.tabs.map(tabLabel), ['Changes', 'b.md', 'Files']);
  assert.equal(p.active, 1);
});

test('tabs: close picks the neighbour; the last one closes the pane', () => {
  const p = { tabs: [{ kind: 'changes' as const }, { kind: 'files' as const }, { kind: 'file' as const, path: 'x' }], active: 1 };
  assert.equal(closeTab(p, 1)?.active, 0);
  assert.equal(closeTab(p, 0)?.active, 0);
  assert.equal(closeTab(p, 2)?.active, 1);
  assert.equal(closeTab({ tabs: [{ kind: 'files' }], active: 0 }, 0), null);
});

test('toggle: the key of the active tab closes the pane', () => {
  const p = openTab(null, { kind: 'files' });
  assert.equal(toggleTab(p, { kind: 'files' }), null);
  assert.equal(toggleTab(p, { kind: 'changes' })?.tabs.length, 2);
});

test('paths', () => {
  assert.deepEqual(crumbs('docs/a.md'), [{ name: 'docs', path: 'docs' }, { name: 'a.md', path: 'docs/a.md' }]);
  assert.equal(parentOf('docs/a.md'), 'docs');
  assert.equal(parentOf('a.md'), '');
});

test('splitDiff: per file with counts', () => {
  const d = `diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -1,2 +1,2 @@
 keep
-old
+new
diff --git a/img.png b/img.png
Binary files a/img.png and b/img.png differ
diff --git a/n.md b/n.md
new file mode 100644
--- /dev/null
+++ b/n.md
@@ -0,0 +1 @@
+hi
\\ No newline at end of file
`;
  const f = splitDiff(d);
  assert.deepEqual(f.map((x) => [x.path, x.adds, x.dels]), [['a.ts', 1, 1], ['img.png', 0, 0], ['n.md', 1, 0]]);
  assert.deepEqual(f[0].lines.map((l) => l.kind), ['hunk', 'ctx', 'del', 'add']);
  assert.equal(f[1].lines[0].kind, 'meta');
});

test('splitDiff: keeps hunk lines starting with -- or ++ and does not hijack the file path', () => {
  const d = `diff --git a/query.sql b/query.sql
index 1..2 100644
--- a/query.sql
+++ b/query.sql
@@ -1,3 +1,4 @@
 SELECT 1;
--- old SQL comment
+-- new SQL comment
+++ b/not-a-file.sql
+++ note
`;
  const [f] = splitDiff(d);
  assert.equal(f.path, 'query.sql');
  assert.equal(f.adds, 3);
  assert.equal(f.dels, 1);
  assert.deepEqual(f.lines, [
    { kind: 'hunk', text: '@@ -1,3 +1,4 @@' },
    { kind: 'ctx', text: 'SELECT 1;' },
    { kind: 'del', text: '-- old SQL comment' },
    { kind: 'add', text: '-- new SQL comment' },
    { kind: 'add', text: '++ b/not-a-file.sql' },
    { kind: 'add', text: '++ note' },
  ]);
});

test('statusWord', () => {
  assert.equal(statusWord('??'), 'New');
  assert.equal(statusWord('M'), 'Changed');
  assert.equal(statusWord('D'), 'Deleted');
});
