// Node only: assembles the self-contained viewer page.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// JSON that is safe inside a <script> element: nothing in a note title can close the tag.
export const safeJson = (data) => JSON.stringify(data)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const sha256 = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

// The browser gets the same graph, crypto and markdown code the CLI uses, as plain script.
const asScript = (src) => src.replace(/^export \{[^}]*\};?\s*$/m, '').replace(/^import .*$/gm, '');

/**
 * @param {object|null} embedded  a knowledge bundle, an encrypted envelope, or null for an empty viewer
 */
export function renderViewer(embedded = null, { title = 'Noteseed' } = {}) {
  const lib = `${asScript(read('./graph.js'))}\n${asScript(read('./crypto.js'))}\n${asScript(read('./markdown.js'))}`;
  let html = read('../template/index.html')
    .replace(/__NOTESEED_TITLE__/g, () => escapeHtml(title))
    .replace('/*__NOTESEED_LIB__*/', () => lib)
    .replace('/*__NOTESEED_DATA__*/', () => (embedded ? safeJson(embedded) : 'null'));

  // Strict Content-Security-Policy: only this exact inline script and style may run,
  // and the page cannot load or send anything over the network.
  const script = html.match(/<script id="noteseed-app">([\s\S]*?)<\/script>/)[1];
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const csp = [
    "default-src 'none'",
    `script-src ${sha256(script)}`,
    `style-src ${sha256(style)}`,
    "img-src 'none'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return html.replace('__NOTESEED_CSP__', () => csp);
}
