import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '../src/frontmatter.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateBundle, buildGraph, mergeBundles, saveNote, deleteNote, noteToMarkdown, FORMAT } from '../src/graph.js';
import { encryptJson, decryptJson, isEncrypted } from '../src/crypto.js';
import { safeJson, renderViewer } from '../src/render.js';
import { parseMarkdown } from '../src/markdown.js';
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

test('edit: add, update and delete a note', () => {
  const start = validateBundle(bundle([{ id: 'Net/DNS.md', title: 'DNS', theme: 'net', links: [] }]));
  const add = saveNote(start, { title: 'Été à l’école', theme: 'Net', notions: ['A'], date: '2026-05-01', body: 'See [[dns]]' });
  assert.equal(add.id, 'net/ete-a-l-ecole.md');
  assert.deepEqual(add.bundle.notes[1].links, ['Net/DNS.md']);
  assert.equal(buildGraph(add.bundle).edges.length, 1);
  const twin = saveNote(add.bundle, { title: 'Été à l’école', theme: 'net' });
  assert.equal(twin.id, 'net/ete-a-l-ecole-2.md');
  const upd = saveNote(add.bundle, { ...add.bundle.notes[1], title: 'School' });
  assert.equal(upd.id, add.id);
  assert.equal(upd.bundle.notes.length, 2);
  assert.equal(upd.bundle.notes[1].title, 'School');
  const del = deleteNote(upd.bundle, 'Net/DNS.md');
  assert.deepEqual(del.notes.map((n) => [n.title, n.links]), [['School', []]]);
  assert.equal(start.notes.length, 1, 'the original bundle is untouched');
  assert.throws(() => saveNote(start, { title: '  ' }), /needs a title/);
  assert.throws(() => saveNote(start, { id: 'gone', title: 'x' }), /no longer exists/);
  assert.equal(buildGraph(deleteNote(start, 'Net/DNS.md')).notes.length, 0);
});

test('markdown: an exported note reads back the same', () => {
  const b = validateBundle(bundle([
    { id: 'net/a.md', title: 'He said "yes": #1, [ok] \\ é', theme: 'net', notions: ['a, b', 'c#', 'plain'], date: '2026-02-03', url: 'https://example.org/a', body: '# A\n\n---\ntitle: no\n---\nSee [[B]]\n\tcode', links: ['net/b.md', 'net/c.md'] },
    { id: 'net/b.md', title: 'B', theme: 'net', date: '2026-01-01' },
    { id: 'net/c.md', title: 'C', theme: 'net', date: '2026-01-02' },
  ]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteseed-'));
  for (const n of b.notes) { const f = noteToMarkdown(b, n.id); fs.writeFileSync(path.join(dir, f.name), f.text); }
  const back = scanFolder(dir, { useGit: false, withText: true }).notes.find((n) => n.id === 'a.md');
  const a = b.notes[0];
  for (const k of ['title', 'theme', 'notions', 'date', 'url']) assert.deepEqual(back[k], a[k], k);
  assert.deepEqual(back.links, ['b.md', 'c.md']);
  assert.equal(back.body, `${a.body}\n\nRelated: [[C]]`);
  fs.rmSync(dir, { recursive: true });
});

test('text: stored only on request', () => {
  const dir = new URL('../examples/notes', import.meta.url).pathname;
  assert.ok(scanFolder(dir, { useGit: false }).notes.every((n) => !('body' in n)));
  assert.ok(scanFolder(dir, { useGit: false, withText: true }).notes.every((n) => n.body));
});

test('scan: `created` is used when there is no `date`', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteseed-'));
  fs.writeFileSync(path.join(dir, 'a.md'), '---\ncreated: 2026-03-04\n---\n');
  fs.writeFileSync(path.join(dir, 'b.md'), '---\ncreated: 2026-03-04\ndate: 2026-05-06\n---\n');
  assert.deepEqual(scanFolder(dir, { useGit: false }).notes.map((n) => n.date), ['2026-03-04', '2026-05-06']);
  fs.rmSync(dir, { recursive: true });
});

test('markdown view: structure, wiki-links, and no HTML', () => {
  const md = ['# T', '', 'A **b *c*** `<i>` <span class="k1" onclick="x()">d</span> ==e== [[Some Note|label]] [l](https://a.b/c_d_e)', '',
    '- one', '  - two', '1. three', '', '| a | b\\|c |', '|---|---|', '| 1 | 2 |', '', '```js', '**raw** <b>', '```', '', '> [!warning] Careful', '> text', '', '<script>alert(1)</script>'].join('\n');
  const b = parseMarkdown(md);
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'list', 'table', 'pre', 'quote', 'p']);
  const flat = JSON.stringify(b);
  assert.ok(!flat.includes('span') && !flat.includes('onclick') && !flat.includes('<script'));
  assert.ok(b[1].c.some((x) => x.t === 'code' && x.v === '<i>'));
  assert.ok(b[1].c.some((x) => x.t === 'wiki' && x.target === 'some note' && x.v === 'label'));
  assert.ok(b[1].c.some((x) => x.t === 'link' && x.href === 'https://a.b/c_d_e'));
  assert.deepEqual(b[2].items.map((x) => [x.depth, x.mark]), [[0, '•'], [1, '•'], [0, '1.']]);
  assert.equal(b[3].head[1][0].v, 'b|c');
  assert.equal(b[4].v, '**raw** <b>');
  assert.equal(b[5].title[0].v, 'Careful');
});

test('markdown view: hostile text stays fast', () => {
  for (const s of ['*', '**a', '[', '[[', '==x', '<a ', '`', '> ', '_a ', '- ', '|', '![', '# ', '<!--']) {
    const t = Date.now();
    parseMarkdown(s.repeat(Math.floor(200000 / s.length)));
    assert.ok(Date.now() - t < 3000, `${JSON.stringify(s)} took ${Date.now() - t} ms`);
  }
});

test('markdown view: split tags cannot join into a new one', () => {
  const show = (src) => { const flat = (c) => c.map((x) => x.v ?? flat(x.c)).join(''); return parseMarkdown(src).map((b) => flat(b.c)).join('|'); };
  for (const src of ['a <scr<script>ipt>x</scr</script>ipt> b', 'a <im<b>g src=x onerror=y> b', '<<b>svg/onload=x>', '<!-<!-- x -->- y -->', '**<scr<b>ipt>x**']) {
    const tree = parseMarkdown(src);
    // Whatever text is left is only ever text: the tree has no node type for HTML.
    const types = new Set(); const walk = (c) => c.forEach((x) => { types.add(x.t); if (x.c) walk(x.c); }); walk(tree);
    assert.ok([...types].every((t) => ['p', 'text', 'strong'].includes(t)), src);
  }
  assert.equal(show('x <span title="https://a.b/c_d_e">ok</span> <b>*it*</b><br>y 1 < 2'), 'x ok it\ny 1 < 2');
});
