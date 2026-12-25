// Node only: reads a folder of markdown notes and turns it into a Noteseed knowledge bundle.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseFrontmatter } from './frontmatter.js';
import { FORMAT, validateBundle, wikiTargets } from './graph.js';

const SKIP_DIRS = new Set(['node_modules']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(full);
  }
  return out;
}

// Date each file was first added, from git history, in one `git log` call.
// execFileSync with an argument array: no shell, so folder names cannot inject commands.
function gitAddedDates(root) {
  const dates = new Map();
  try {
    const opts = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 };
    const top = execFileSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], opts).trim();
    const log = execFileSync('git', ['-C', root, 'log', '--diff-filter=A', '--format=@@%aI', '--name-only', '--', '.'], opts);
    let current = null;
    for (const line of log.split('\n')) {
      if (line.startsWith('@@')) current = line.slice(2);
      // Newest first: keep overwriting so the oldest "added" date wins.
      else if (line.trim() && current) dates.set(path.resolve(top, line.trim()), current);
    }
  } catch {
    // Not a git repository, or git missing: fall back to frontmatter / file dates.
  }
  return dates;
}

const listOf = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : [])
  .map((s) => s.trim().replace(/^#/, '').toLowerCase())
  .filter(Boolean);

const validDate = (s) => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function scanFolder(root, { useGit = true, title, baseUrl = '', ext = '.html', withText = false } = {}) {
  const absRoot = path.resolve(root);
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) throw new Error(`Not a folder: ${root}`);
  const gitDates = useGit ? gitAddedDates(absRoot) : new Map();
  const base = baseUrl ? baseUrl.replace(/\/?$/, '/') : '';

  const raw = walk(absRoot).map((file) => {
    const { data, body } = parseFrontmatter(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(absRoot, file).split(path.sep).join('/');
    const stem = path.basename(file, path.extname(file));
    const heading = body.match(/^#\s+(.+)$/m);
    const firstDir = rel.includes('/') ? rel.split('/')[0] : null;
    const date = validDate(data.date) || validDate(data.created) || validDate(gitDates.get(file)) || fs.statSync(file).mtime;
    const links = wikiTargets(body);
    return {
      id: rel,
      stem: stem.toLowerCase(),
      title: String(data.title || (heading && heading[1].trim()) || stem),
      theme: String(data.theme || firstDir || 'notes').toLowerCase(),
      notions: [...new Set([...listOf(data.notions), ...listOf(data.tags)])],
      rawLinks: links,
      date: date.toISOString(),
      ...(withText ? { body: body.trim() } : {}),
      url: typeof data.url === 'string' && data.url ? data.url : base ? base + rel.replace(/\.md$/i, ext).split('/').map(encodeURIComponent).join('/') : '',
    };
  });

  // Resolve [[wiki-links]] (by file name or title) to note ids, so the bundle stands on its own.
  const index = new Map();
  raw.forEach((n) => { index.set(n.stem, n.id); index.set(n.title.toLowerCase(), n.id); });

  return validateBundle({
    format: FORMAT,
    version: 1,
    title: title || path.basename(absRoot),
    exportedAt: new Date().toISOString(),
    notes: raw.map(({ stem, rawLinks, ...n }) => ({
      ...n,
      links: [...new Set(rawLinks.map((l) => index.get(l)).filter(Boolean))],
    })),
  });
}
