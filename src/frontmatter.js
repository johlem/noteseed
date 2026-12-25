// Minimal frontmatter reader: supports the small YAML subset notes actually use.
//   key: value
//   key: [a, b, c]
//   key:
//     - a
//     - b
// Anything fancier is ignored rather than guessed.

const unquote = (s) => {
  const t = s.trim();
  if (t.length > 1 && t.startsWith('"') && t.endsWith('"')) {
    try { return String(JSON.parse(t)); } catch { /* not JSON-style escapes: just drop the quotes */ }
  }
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
};

export function parseFrontmatter(source) {
  const src = source.replace(/^﻿/, '');
  if (!/^---\r?\n/.test(src)) return { data: {}, body: src };
  const close = src.search(/\r?\n---[ \t]*(\r?\n|$)/);
  if (close < 0) return { data: {}, body: src };

  const block = src.slice(src.indexOf('\n') + 1, close);
  const rest = src.slice(close).replace(/^\r?\n---[ \t]*(\r?\n)?/, '');
  const data = {};
  let key = null;

  for (const line of block.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s*-\s+(.*)$/);
    if (item && key) {
      if (!Array.isArray(data[key])) data[key] = [];
      data[key].push(unquote(item[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    key = kv[1].toLowerCase();
    const value = kv[2].trim();
    if (value === '') data[key] = [];
    else if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value.slice(1, -1).split(',').map(unquote).filter(Boolean);
    } else data[key] = unquote(value);
  }
  return { data, body: rest };
}
