// Shared by the CLI (Node) and the viewer page (browser): no imports, no Node APIs.
// The viewer receives this file's source at build time, so there is one implementation.

const FORMAT = 'noteseed-knowledge';
const LIMITS = { notes: 20000, title: 200, notions: 64, notion: 80, links: 256, text: 2000, body: 200000 };

const PALETTE = [
  '#b69cff', '#6ea8fe', '#5eead4', '#f9a8d4', '#fdba74', '#86efac',
  '#fde047', '#fca5a5', '#67e8f9', '#c4b5fd', '#fcd34d', '#a5b4fc',
];

// A notion shared by a huge share of notes ("todo", "draft") would link everything to everything.
const MAX_NOTES_PER_NOTION = 60;

const isStr = (v) => typeof v === 'string';
const cleanStr = (v, max) => (isStr(v) ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const cleanList = (v, maxItems, maxLen) => (Array.isArray(v) ? v : [])
  .filter(isStr).map((s) => cleanStr(s, maxLen).toLowerCase()).filter(Boolean).slice(0, maxItems);
// Ids keep their case: "Network/DNS.md" and "network/dns.md" can be two files.
const cleanIds = (v) => [...new Set((Array.isArray(v) ? v : []).map((s) => cleanStr(s, LIMITS.text)).filter(Boolean))].slice(0, LIMITS.links);
const cleanBody = (v) => (isStr(v) ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, LIMITS.body) : '');
const safeUrl = (u) => (isStr(u) && /^(https?:\/\/|\/|\.\/|\.\.\/)[^\s<>"']*$/.test(u) ? u.slice(0, LIMITS.text) : '');

// Imported files are untrusted: keep only known fields, with known types and bounded sizes.
function validateBundle(input) {
  if (!input || typeof input !== 'object' || input.format !== FORMAT) {
    throw new Error('Not a Noteseed knowledge file');
  }
  if (input.version !== 1) throw new Error(`Unsupported Noteseed file version: ${input.version}`);
  if (!Array.isArray(input.notes)) throw new Error('Knowledge file has no notes list');
  if (input.notes.length > LIMITS.notes) throw new Error(`Too many notes (max ${LIMITS.notes})`);

  const seen = new Set();
  const notes = [];
  for (const n of input.notes) {
    if (!n || typeof n !== 'object') continue;
    const id = cleanStr(n.id, LIMITS.text);
    const title = cleanStr(n.title, LIMITS.title);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const d = isStr(n.date) && !Number.isNaN(Date.parse(n.date)) ? new Date(n.date).toISOString().slice(0, 10) : '1970-01-01';
    const body = cleanBody(n.body);
    notes.push({
      id,
      title,
      theme: cleanStr(n.theme, LIMITS.notion).toLowerCase() || 'notes',
      notions: [...new Set(cleanList(n.notions, LIMITS.notions, LIMITS.notion))],
      links: cleanIds(n.links),
      date: d,
      url: safeUrl(n.url),
      ...(body.trim() ? { body } : {}), // optional: most knowledge files hold no text
    });
  }
  return {
    format: FORMAT,
    version: 1,
    title: cleanStr(input.title, LIMITS.title) || 'Noteseed',
    exportedAt: isStr(input.exportedAt) ? cleanStr(input.exportedAt, 40) : '',
    notes,
  };
}

// Later files win when two notes share an id.
function mergeBundles(bundles, title) {
  const byId = new Map();
  for (const b of bundles) for (const n of validateBundle(b).notes) byId.set(n.id, n);
  return validateBundle({
    format: FORMAT, version: 1, title: title || 'Noteseed', exportedAt: new Date().toISOString(),
    notes: [...byId.values()],
  });
}

// ---------- editing: each function returns a new, validated bundle ----------

const slugify = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'note';

const withNotes = (bundle, notes) => validateBundle({ ...bundle, exportedAt: new Date().toISOString(), notes });

// [[wiki-links]] in a text, as lowercase targets (note title or file name).
const wikiTargets = (text) => [...text.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].map((m) => m[1].trim().toLowerCase());
const fileStem = (id) => id.split('/').pop().replace(/\.md$/i, '');

// Adds the note, or replaces the one with the same id. Links written in the text are resolved.
function saveNote(bundleInput, note) {
  const bundle = validateBundle(bundleInput);
  const title = cleanStr(note.title, LIMITS.title);
  if (!title) throw new Error('A note needs a title');
  const at = note.id ? bundle.notes.findIndex((n) => n.id === note.id) : -1;
  if (note.id && at < 0) throw new Error('This note no longer exists');
  let id = note.id;
  if (!id) {
    if (bundle.notes.length >= LIMITS.notes) throw new Error(`Too many notes (max ${LIMITS.notes})`);
    const used = new Set(bundle.notes.map((n) => n.id.toLowerCase()));
    const base = `${slugify(cleanStr(note.theme, LIMITS.notion) || 'notes')}/${slugify(title)}`;
    id = `${base}.md`;
    for (let k = 2; used.has(id.toLowerCase()); k++) id = `${base}-${k}.md`;
  }
  const byName = new Map();
  bundle.notes.forEach((n) => { byName.set(fileStem(n.id).toLowerCase(), n.id); });
  bundle.notes.forEach((n) => { byName.set(n.title.toLowerCase(), n.id); });
  const links = [...(note.links || []), ...wikiTargets(note.body || '').map((t) => byName.get(t))].filter((l) => l && l !== id);
  const next = { ...note, id, title, links };
  const notes = [...bundle.notes];
  if (at < 0) notes.push(next); else notes[at] = next;
  return { bundle: withNotes(bundle, notes), id };
}

// Removes the note and every link that pointed to it.
function deleteNote(bundleInput, id) {
  const bundle = validateBundle(bundleInput);
  return withNotes(bundle, bundle.notes.filter((n) => n.id !== id)
    .map((n) => ({ ...n, links: n.links.filter((l) => l !== id) })));
}

// One note as a markdown file that `noteseed export` reads back.
function noteToMarkdown(bundleInput, id) {
  const { notes } = validateBundle(bundleInput);
  const note = notes.find((n) => n.id === id);
  if (!note) throw new Error('This note no longer exists');
  const list = note.notions.map((x) => `\n  - ${JSON.stringify(x)}`).join('');
  const head = ['---', `title: ${JSON.stringify(note.title)}`, `theme: ${JSON.stringify(note.theme)}`,
    ...(list ? [`notions:${list}`] : []), `date: ${note.date}`, ...(note.url ? [`url: ${JSON.stringify(note.url)}`] : []), '---', ''];
  const body = note.body ? note.body.trim() : `# ${note.title}`;
  const written = new Set(wikiTargets(body));
  const missing = note.links.map((l) => notes.find((n) => n.id === l)).filter(Boolean)
    .filter((n) => !written.has(n.title.toLowerCase()) && !written.has(fileStem(n.id).toLowerCase()))
    .map((n) => (/[\]|#]/.test(n.title) ? fileStem(n.id) : n.title)).filter((t) => !/[\]|#]/.test(t));
  const related = missing.length ? `\n\nRelated: ${missing.map((t) => `[[${t}]]`).join(', ')}` : '';
  return { name: `${slugify(fileStem(note.id))}.md`, text: `${head.join('\n')}\n${body}${related}\n` };
}

// "ai" → "AI", "grc" → "GRC", "reverse_engineering" → "Reverse engineering"
const prettyTheme = (id) => (id.length <= 3 ? id.toUpperCase() : id.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));

// Notes sorted by date (so the brain grows in order); edges between notes
// that share a notion (weight 1 per notion) or link to each other (weight 2).
function buildGraph(bundleInput) {
  const bundle = validateBundle(bundleInput);
  const notes = [...bundle.notes].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const themeIds = [...new Set(notes.map((n) => n.theme))].sort();
  const themes = themeIds.map((id, i) => ({ id, name: prettyTheme(id), color: PALETTE[i % PALETTE.length] }));

  const edges = new Map();
  const addEdge = (i, j, w) => {
    if (i === j) return;
    const key = i < j ? `${i},${j}` : `${j},${i}`;
    edges.set(key, (edges.get(key) || 0) + w);
  };

  const byNotion = new Map();
  notes.forEach((n, i) => n.notions.forEach((t) => {
    if (!byNotion.has(t)) byNotion.set(t, []);
    byNotion.get(t).push(i);
  }));
  for (const members of byNotion.values()) {
    if (members.length > MAX_NOTES_PER_NOTION) continue;
    for (let a = 0; a < members.length; a++) {
      for (let b = a + 1; b < members.length; b++) addEdge(members[a], members[b], 1);
    }
  }

  const index = new Map(notes.map((n, i) => [n.id, i]));
  notes.forEach((n, i) => n.links.forEach((l) => {
    const j = index.get(l);
    if (j !== undefined) addEdge(i, j, 2);
  }));

  return {
    title: bundle.title,
    themes,
    notes,
    edges: [...edges].map(([k, w]) => [...k.split(',').map(Number), w]),
  };
}

export { FORMAT, validateBundle, mergeBundles, buildGraph, saveNote, deleteNote, noteToMarkdown, wikiTargets };
