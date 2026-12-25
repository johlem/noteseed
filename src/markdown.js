// Shared by the tests (Node) and the viewer page: no imports, no DOM, no HTML output.
// Turns markdown into a plain tree. The page builds elements from it with textContent,
// so nothing in a note can become live HTML. HTML tags in notes are dropped, their text kept.
// Every repetition below is bounded: notes come from untrusted files.

const MD_ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&nbsp;': '\u00a0' };
const MD_INLINE = new RegExp([
  '\\\\([\\\\`*_{}\\[\\]()#+.!|=>-])', //                                   1 escaped character
  '`([^`]{1,500})`', //                                                      2 code
  '\\[\\[([^\\]|#]{1,300})(?:#[^\\]|]{0,300})?(?:\\|([^\\]]{1,300}))?\\]\\]', // 3 wiki target, 4 label
  '(!?)\\[([^\\]]{0,500})\\]\\(([^()\\s]{1,2000})(?:\\s"[^"]{0,300}")?\\)', //   5 image mark, 6 label, 7 address
  '\\*\\*((?:(?!\\*\\*)[^]){1,1000})\\*\\*', //                              8 strong
  '==((?:(?!==)[^]){1,1000})==', //                                          9 highlight
  '(?<![\\p{L}\\p{N}*])\\*(?![\\s*]|<\\/)([^*]{1,1000})\\*(?!\\*)', //           10 emphasis
  '(?<![\\p{L}\\p{N}_])_(?![\\s_]|<\\/)([^_]{1,1000})_(?![\\p{L}\\p{N}_])', //   11 emphasis
  '(https?:\\/\\/[^\\s<>()"\'`|]{1,2000})', //                              12 bare address
  '(<br\\s?\\/?>)', //                                                     13 line break
  '<!--[^]{0,2000}?-->|<\\/?[a-zA-Z][^<>]{0,500}>', //                       any other tag or comment: skipped
].join('|'), 'giu');

const mdText = (s) => s.replace(/&(?:lt|gt|amp|quot|nbsp|#39);/g, (m) => MD_ENTITIES[m]);

// Tags are recognised while reading, like any other mark, and simply not added to the tree. Nothing is
// cut out of the text first, so the pieces around a tag can never join up and form a new one.
function mdInline(text, depth = 0) {
  const out = [];
  const push = (s) => { if (s) out.push({ t: 'text', v: mdText(s) }); };
  const inner = (s) => (depth < 4 ? mdInline(s, depth + 1) : [{ t: 'text', v: mdText(s) }]);
  let last = 0;
  for (const m of text.matchAll(MD_INLINE)) {
    push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) out.push({ t: 'text', v: m[1] });
    else if (m[2]) out.push({ t: 'code', v: m[2] });
    else if (m[3]) out.push({ t: 'wiki', target: m[3].trim().toLowerCase(), v: (m[4] || m[3]).trim() });
    else if (m[7]) {
      if (m[5]) out.push({ t: 'text', v: `[image: ${m[6] || 'no description'}]` });
      else out.push({ t: 'link', href: m[7], c: inner(m[6] || m[7]) });
    } else if (m[8]) out.push({ t: 'strong', c: inner(m[8]) });
    else if (m[9]) out.push({ t: 'mark', c: inner(m[9]) });
    else if (m[10] || m[11]) out.push({ t: 'em', c: inner(m[10] || m[11]) });
    else if (m[12]) {
      const href = m[12].replace(/[.,;:!?]+$/, '');
      out.push({ t: 'link', href, c: [{ t: 'text', v: href }] });
      push(m[12].slice(href.length));
    } else if (m[13]) out.push({ t: 'text', v: '\n' });
  }
  push(text.slice(last));
  return out;
}

const MD_ITEM = /^(\s{0,40})([-*+]|\d{1,9}[.)])\s(.*)$/;
const mdIsRule = (l) => l.length < 200 && /^([-*_])\1{2,}$/.test(l.replace(/\s/g, ''));
const mdIsDivider = (l) => l !== undefined && l.length < 2000 && /^[\s:|-]+$/.test(l) && l.includes('-') && l.includes('|');

function mdCells(line) {
  const cells = ['']; let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cells[cells.length - 1] += '|'; i++; }
    else if (s[i] === '|') cells.push('');
    else cells[cells.length - 1] += s[i];
  }
  return cells.map((c) => mdInline(c.trim()));
}

function parseMarkdown(source, depth = 0) {
  const lines = source.split('\n');
  const blocks = [];
  let para = [];
  const flush = () => {
    if (!para.length) return;
    const c = mdInline(para.join('\n'));
    if (c.some((x) => x.t !== 'text' || x.v.trim())) blocks.push({ t: 'p', c });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s{0,3}(`{3,20}|~{3,20})/);
    if (fence) {
      flush();
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      blocks.push({ t: 'pre', v: code.join('\n') });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const head = line.match(/^(#{1,6})\s(.*)$/);
    if (head) { flush(); blocks.push({ t: 'h', level: head[1].length, c: mdInline(head[2].trim()) }); continue; }
    if (mdIsRule(line)) { flush(); blocks.push({ t: 'hr' }); continue; }
    if (/^\s{0,3}>/.test(line)) {
      flush();
      const quote = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s{0,3}> ?/, ''));
      i--;
      const call = quote[0].match(/^\[!\w{1,30}\][-+]?(.*)$/);
      const body = (call ? quote.slice(1) : quote).join('\n');
      blocks.push({ t: 'quote', title: call ? mdInline(call[1].trim()) : null, c: depth < 4 ? parseMarkdown(body, depth + 1) : [{ t: 'p', c: mdInline(body) }] });
      continue;
    }
    if (line.includes('|') && mdIsDivider(lines[i + 1])) {
      flush();
      const table = { t: 'table', head: mdCells(line), rows: [] };
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) table.rows.push(mdCells(lines[i]).slice(0, 50));
      i--;
      blocks.push(table);
      continue;
    }
    if (MD_ITEM.test(line)) {
      flush();
      const items = [];
      for (; i < lines.length && lines[i].trim(); i++) {
        const it = lines[i].match(MD_ITEM);
        if (it) items.push({ depth: Math.min(5, Math.floor(it[1].replace(/\t/g, '    ').length / 2)), mark: /\d/.test(it[2]) ? it[2] : '•', text: it[3] });
        else items[items.length - 1].text += `\n${lines[i].trim()}`;
      }
      i--;
      blocks.push({ t: 'list', items: items.map(({ text, ...x }) => ({ ...x, c: mdInline(text) })) });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

export { parseMarkdown };
