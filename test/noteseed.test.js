import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '../src/frontmatter.js';
import { validateBundle, buildGraph, mergeBundles, FORMAT } from '../src/graph.js';
import { encryptJson, decryptJson, isEncrypted } from '../src/crypto.js';
import { safeJson, renderViewer } from '../src/render.js';
import { scanFolder } from '../src/scan.js';

const bundle = (notes) => ({ format: FORMAT, version: 1, title: 'T', notes });

test('frontmatter: inline lists, block lists, quotes', () => {
  const { data, body } = parseFrontmatter('---\ntitle: "Hello"\nnotions: [a, b]\ntags:\n  - c\n  - d\n---\n# Body\n');
  assert.equal(data.title, 'Hello');
  assert.deepEqual(data.notions, ['a', 'b']);
  assert.deepEqual(data.tags, ['c', 'd']);
  assert.equal(body, '# Body\n');
});

test('frontmatter: none present', () => {
  assert.deepEqual(parseFrontmatter('# Just text').data, {});
});

test('graph: shared notions and links make weighted edges, sorted by date', () => {
  const g = buildGraph(bundle([
    { id: 'b.md', title: 'B', notions: ['x'], date: '2026-02-01', links: ['a.md'] },
    { id: 'a.md', title: 'A', notions: ['x', 'y'], date: '2026-01-01' },
    { id: 'c.md', title: 'C', notions: ['y'], date: '2026-03-01' },
  ]));
  assert.deepEqual(g.notes.map((n) => n.title), ['A', 'B', 'C']);
  assert.deepEqual(g.edges.sort(), [[0, 1, 3], [0, 2, 1]]);
});

test('validate: rejects foreign files and cleans untrusted fields', () => {
  assert.throws(() => validateBundle({ notes: [] }), /Not a Noteseed/);
  const b = validateBundle(bundle([
    { id: 'x', title: 'Ok\u0000', notions: ['A', 42, '#b'.slice(1)], url: 'javascript:alert(1)' },
    { id: 'x', title: 'duplicate id' },
    { title: 'no id' },
  ]));
  assert.equal(b.notes.length, 1);
  assert.equal(b.notes[0].title, 'Ok');
  assert.deepEqual(b.notes[0].notions, ['a', 'b']);
  assert.equal(b.notes[0].url, '');
});

test('merge: later files win on the same id', () => {
  const m = mergeBundles([
    bundle([{ id: '1', title: 'old' }, { id: '2', title: 'two' }]),
    bundle([{ id: '1', title: 'new' }]),
  ]);
  assert.deepEqual(m.notes.map((n) => n.title).sort(), ['new', 'two']);
});

test('crypto: round trip, wrong passphrase, tampered header', async () => {
  const data = bundle([{ id: 'a', title: 'secret' }]);
  const env = await encryptJson(data, 'correct horse battery');
  assert.ok(isEncrypted(env));
  assert.ok(!JSON.stringify(env).includes('secret'));
  assert.deepEqual(await decryptJson(env, 'correct horse battery'), data);
  await assert.rejects(decryptJson(env, 'wrong passphrase!!'), /Wrong passphrase/);
  await assert.rejects(decryptJson({ ...env, kdf: { ...env.kdf, iterations: 1000 } }, 'x'), /safe bounds/);
  await assert.rejects(decryptJson({ ...env, kdf: { ...env.kdf, iterations: 600001 } }, 'correct horse battery'), /Wrong passphrase/);
});

test('render: titles cannot break out of the data script', () => {
  const evil = '</script><script>alert(1)</script>';
  assert.ok(!safeJson({ t: evil }).includes('</script>'));
  const html = renderViewer(validateBundle(bundle([{ id: 'a', title: evil }])), { title: evil });
  assert.equal(html.split('</script>').length - 1, 2);
  assert.match(html, /script-src 'sha256-/);
});

test('scan: example notes resolve wiki-links to ids', () => {
  const b = scanFolder(new URL('../examples/notes', import.meta.url).pathname, { useGit: false });
  assert.equal(b.notes.length, 40);
  const nc = b.notes.find((n) => n.title === 'netcat');
  assert.deepEqual(nc.links, ['network/tcpdump.md']);
  assert.equal(nc.theme, 'network');
});
