import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildManifest, publicManifest } from '../dist/index.js';

const fixture = new URL('fixtures/agent-workspace', import.meta.url).pathname;

test('buildManifest indexes markdown and text fixtures deterministically', async () => {
  const manifest = await buildManifest({ root: fixture });
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.stats.documents, 4);
  assert.deepEqual(manifest.documents.map((doc) => doc.path), [
    'docs/architecture.mdx',
    'docs/runbook.md',
    'memory/2026-05-04.md',
    'notes/onboarding.txt'
  ]);
  assert.equal(manifest.documents.find((doc) => doc.path === 'docs/runbook.md')?.title, 'Release runbook');
});

test('publicManifest removes raw content from exported manifest', async () => {
  const manifest = await buildManifest({ root: fixture });
  const exported = publicManifest(manifest);
  assert.equal('content' in exported.documents[0], false);
  assert.equal(exported.documents[0].preview.length > 0, true);
});

test('buildManifest extracts ATX and both Setext heading levels', async () => {
  const manifest = await buildManifest({ root: new URL('fixtures/headings', import.meta.url).pathname });
  const documents = Object.fromEntries(manifest.documents.map((document) => [document.path, document]));

  assert.deepEqual(documents['atx.md'].headings, ['ATX title', 'ATX section']);
  assert.deepEqual(documents['atx-closing-hashes.md'].headings, ['Topic', 'Topic with ### in text']);
  assert.equal(documents['atx-closing-hashes.md'].title, 'Topic');
  assert.equal(documents['atx.md'].title, 'ATX title');
  assert.deepEqual(documents['setext-h1.md'].headings, ['Setext title', 'Details']);
  assert.equal(documents['setext-h1.md'].title, 'Setext title');
  assert.deepEqual(documents['setext-h2.md'].headings, ['Secondary title', 'Next section']);
  assert.equal(documents['setext-h2.md'].title, 'Secondary title');
  assert.deepEqual(documents['front-matter.md'].headings, ['Actual Heading', 'Deployment notes']);
  assert.equal(documents['front-matter.md'].title, 'Actual Heading');
  assert.deepEqual(documents['fenced-code.md'].headings, ['Real title', 'Real section']);
  assert.equal(documents['fenced-code.md'].title, 'Real title');
});

test('buildManifest keeps first deterministic symlink alias and avoids directory loops', async (t) => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'docneedle-symlinks-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'source', 'nested'), { recursive: true });
  await fs.writeFile(path.join(root, 'source', 'guide.md'), '# Linked guide\n');
  await fs.writeFile(path.join(root, 'source', 'other.md'), '# Other\n');
  await fs.symlink(path.join(root, 'source', 'other.md'), path.join(root, 'source', 'alias.md'), 'file');
  await fs.writeFile(path.join(root, 'source', 'nested', 'detail.md'), '# Detail\n');
  await fs.symlink(path.join(root, 'source'), path.join(root, 'linked'), 'dir');
  await fs.symlink(root, path.join(root, 'source', 'nested', 'back-to-root'), 'dir');

  const manifest = await buildManifest({ root });
  assert.deepEqual(manifest.documents.map((doc) => doc.path), [
    'linked/alias.md',
    'linked/guide.md',
    'linked/nested/detail.md'
  ]);
});


test('buildManifest excludes external directory symlinks and nested traversal', async (t) => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'docneedle-boundary-'));
  const root = path.join(parent, 'root');
  const outside = path.join(parent, 'outside');
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'inside', 'nested'), { recursive: true });
  await fs.mkdir(path.join(outside, 'nested'), { recursive: true });
  await fs.writeFile(path.join(root, 'inside', 'kept.md'), '# In root\n');
  await fs.writeFile(path.join(outside, 'secret.md'), '# Outside secret\n');
  await fs.writeFile(path.join(outside, 'nested', 'secret.md'), '# Nested outside secret\n');
  await fs.symlink(outside, path.join(root, 'outside-link'), 'dir');
  await fs.symlink(path.join(outside, 'nested'), path.join(root, 'inside', 'nested', 'outside-link'), 'dir');

  const manifest = await buildManifest({ root });
  assert.deepEqual(manifest.documents.map((doc) => doc.path), ['inside/kept.md']);
  assert.equal(JSON.stringify(manifest).includes('Outside secret'), false);
});
