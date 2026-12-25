#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { scanFolder } from '../src/scan.js';
import { validateBundle, mergeBundles, buildGraph } from '../src/graph.js';
import { isEncrypted, encryptJson, decryptJson } from '../src/crypto.js';
import { renderViewer } from '../src/render.js';

const HELP = `Noteseed — plant notes, grow a brain

Your knowledge lives in a data file (.noteseed), separate from the viewer page.
Data files can be encrypted (AES-256-GCM, passphrase via PBKDF2-SHA-256).

Commands:
  noteseed export <notes-folder> -o <file>   Scan markdown notes into a knowledge file
  noteseed encrypt <file> -o <file>          Encrypt a knowledge file
  noteseed decrypt <file> -o <file>          Decrypt a knowledge file
  noteseed merge <file>... -o <file>         Merge knowledge files (later files win)
  noteseed viewer -o <page.html> [--embed <file>]
                                            Write the viewer page, empty (open a file in it)
                                            or with a data file embedded as-is
  noteseed build <notes-folder> -o <page.html>
                                            Shortcut: export + viewer with the data embedded
  noteseed stats <file>                      Count notes, links and themes

Options:
  -o, --out <file>         Output file
  --encrypt                Encrypt the output (export, merge, build)
  --title <text>           Title (default: folder name)
  --base-url <url>         Make nodes clickable: <url>/<note path with --ext>
  --ext <ext>              Extension for note links (default: .html)
  --with-text              Also store the text of the notes, to read and edit them
                           in the viewer (export, build; consider --encrypt)
  --no-git                 Do not read note dates from git history
  --passphrase-file <f>    Read the passphrase from a file (first line)
  -h, --help               Show this help

Passphrase: from NOTESEED_PASSPHRASE, --passphrase-file, or typed at the prompt.
It is never accepted as a command-line argument (it would leak into shell history).

Note frontmatter (all optional): title, theme, notions (or tags), date (or created), url
Notes sharing a notion, or linked with [[wiki-links]], are connected.
`;

const FLAGS_WITH_VALUE = new Set(['-o', '--out', '--title', '--base-url', '--ext', '--passphrase-file', '--embed']);

function parseArgs(argv) {
  const opts = { ext: '.html', git: true, encrypt: false, positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (FLAGS_WITH_VALUE.has(a)) {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${a}`);
      const v = argv[++i];
      const name = { '-o': 'out', '--out': 'out', '--title': 'title', '--base-url': 'baseUrl', '--ext': 'ext', '--passphrase-file': 'passFile', '--embed': 'embed' }[a];
      opts[name] = v;
    } else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--encrypt') opts.encrypt = true;
    else if (a === '--with-text') opts.withText = true;
    else if (a === '--no-git') opts.git = false;
    else if (a === '--passphrase' || a.startsWith('--passphrase=')) {
      throw new Error('Passphrases are not accepted as arguments: use NOTESEED_PASSPHRASE, --passphrase-file or the prompt');
    } else if (a.startsWith('-')) throw new Error(`Unknown option: ${a}`);
    else opts.positional.push(a);
  }
  return opts;
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin, stderr } = process;
    if (!stdin.isTTY) return reject(new Error('No passphrase: set NOTESEED_PASSPHRASE or use --passphrase-file'));
    stderr.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stderr.write('\n');
        resolve(value);
      } else if (ch === '\u0003') {
        stdin.setRawMode(false); stderr.write('\n'); process.exit(130);
      } else if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
      else value += ch;
    };
    stdin.on('data', onData);
  });
}

async function getPassphrase(opts, { confirm = false } = {}) {
  if (process.env.NOTESEED_PASSPHRASE) return process.env.NOTESEED_PASSPHRASE;
  if (opts.passFile) return fs.readFileSync(opts.passFile, 'utf8').split(/\r?\n/)[0];
  const p = await promptHidden('Passphrase: ');
  if (confirm) {
    if (p.length < 12) throw new Error('Use a passphrase of at least 12 characters');
    if ((await promptHidden('Repeat passphrase: ')) !== p) throw new Error('Passphrases do not match');
  }
  return p;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Cannot read ${file}: ${e.message}`);
  }
}

async function loadBundle(file, opts) {
  const obj = readJson(file);
  return validateBundle(isEncrypted(obj) ? await decryptJson(obj, await getPassphrase(opts)) : obj);
}

async function writeData(bundle, opts) {
  if (!opts.out) throw new Error('Missing -o <file>');
  const out = opts.encrypt ? await encryptJson(bundle, await getPassphrase(opts, { confirm: true })) : bundle;
  writeFile(opts.out, JSON.stringify(out, null, opts.encrypt ? 0 : 2));
  return out;
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o600 });
}

function summary(bundle) {
  const g = buildGraph(bundle);
  return `${g.notes.length} notes · ${g.edges.length} links · ${g.themes.length} themes`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const [cmd, ...args] = opts.positional;
  if (opts.help || !cmd) return process.stdout.write(HELP);

  const scan = (folder) => scanFolder(folder, { useGit: opts.git, title: opts.title, baseUrl: opts.baseUrl, ext: opts.ext, withText: opts.withText });

  switch (cmd) {
    case 'export': {
      if (!args[0]) throw new Error('Usage: noteseed export <notes-folder> -o <file>');
      const bundle = scan(args[0]);
      await writeData(bundle, opts);
      return console.log(`✓ ${summary(bundle)}${opts.encrypt ? ' · encrypted' : ''} → ${opts.out}`);
    }
    case 'encrypt': {
      if (!args[0]) throw new Error('Usage: noteseed encrypt <file> -o <file>');
      const obj = readJson(args[0]);
      if (isEncrypted(obj)) throw new Error(`${args[0]} is already encrypted`);
      await writeData(validateBundle(obj), { ...opts, encrypt: true });
      return console.log(`✓ encrypted → ${opts.out}`);
    }
    case 'decrypt': {
      if (!args[0]) throw new Error('Usage: noteseed decrypt <file> -o <file>');
      const bundle = await loadBundle(args[0], opts);
      await writeData(bundle, { ...opts, encrypt: false });
      return console.log(`✓ ${summary(bundle)} → ${opts.out}`);
    }
    case 'merge': {
      if (args.length < 2) throw new Error('Usage: noteseed merge <file> <file>... -o <file>');
      const bundles = [];
      for (const f of args) bundles.push(await loadBundle(f, opts));
      const merged = mergeBundles(bundles, opts.title || bundles[0].title);
      await writeData(merged, opts);
      return console.log(`✓ ${summary(merged)} → ${opts.out}`);
    }
    case 'viewer': {
      if (!opts.out) throw new Error('Missing -o <page.html>');
      let embedded = null;
      if (opts.embed) {
        embedded = readJson(opts.embed);
        if (!isEncrypted(embedded)) embedded = validateBundle(embedded);
      }
      writeFile(opts.out, renderViewer(embedded, { title: opts.title || 'Noteseed' }));
      return console.log(`✓ viewer${embedded ? (isEncrypted(embedded) ? ' + encrypted data' : ' + data') : ' (empty)'} → ${opts.out}`);
    }
    case 'build': {
      if (!args[0] || !opts.out) throw new Error('Usage: noteseed build <notes-folder> -o <page.html>');
      const bundle = scan(args[0]);
      const embedded = opts.encrypt ? await encryptJson(bundle, await getPassphrase(opts, { confirm: true })) : bundle;
      writeFile(opts.out, renderViewer(embedded, { title: opts.title || bundle.title }));
      return console.log(`✓ ${summary(bundle)}${opts.encrypt ? ' · encrypted' : ''} → ${opts.out}`);
    }
    case 'stats': {
      if (!args[0]) throw new Error('Usage: noteseed stats <file>');
      return console.log(summary(await loadBundle(args[0], opts)));
    }
    default:
      throw new Error(`Unknown command: ${cmd} (see noteseed --help)`);
  }
}

main().catch((err) => {
  console.error(`noteseed: ${err.message}`);
  process.exit(1);
});
