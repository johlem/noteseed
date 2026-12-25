# Noteseed — plant notes, grow a brain

Noteseed turns a folder of markdown notes into a living brain map. Each note is a glowing node,
notes that share an idea are linked, and the brain grows note by note in the order you wrote them.

![Noteseed demo](docs/screenshot.png)

- **Your data stays yours.** Knowledge lives in a separate data file (`.noteseed`) you can export,
  import, merge — and encrypt.
- **Encrypted end to end.** AES-256-GCM with a key derived from your passphrase. Decryption happens
  in the page, on your device.
- **One static page, no server, no network.** The viewer is a single HTML file with a strict
  Content-Security-Policy: it cannot load or send anything.
- **Browse by theme.** Isolate a theme on the map, or open the full list of its notes, filter it, and
  click a note to find it on the map.
- **Search and read.** Press `/` to search titles, notions and text, then read the note and follow its links.
- **Explore.** Zoom with the wheel, a pinch or the buttons, drag to turn the brain, Shift + drag to move it.
  Titles appear as you get closer.
- **Edit in the page.** Add, change, delete and undo; export one note as markdown, or everything.
- **No dependencies.** Node 20+ and nothing else.

## Quick start

```sh
git clone https://github.com/johlem/noteseed && cd noteseed
node bin/noteseed.js build examples/notes -o demo.html
# open demo.html in your browser
```

## How notes become a brain

Every `.md` file is a node. Frontmatter is optional:

```markdown
---
title: SSH tunnels
theme: network                 # default: first folder name
notions: [ssh, encryption, ports]   # or: tags
date: 2026-10-12               # or: created; default: first git commit of the file, then file date
url: https://example.org/ssh   # optional: where to read the note
---

# SSH tunnels
Forward a port through [[Reverse proxy]] ...
```

- Two notes are **linked** when they share a notion, or when one `[[wiki-links]]` to the other.
- The **growth order** comes from `date`, else from git history (`git log`), so you can replay how
  your knowledge actually grew.
- A notion used by more than 60 notes (e.g. `todo`) is ignored for links, so it doesn't connect everything.

## Data and viewer are separate

```
 notes/*.md ──export──▶ knowledge.noteseed ──open in──▶ viewer.html
                         (plain or encrypted)
```

| Command | What it does |
|---|---|
| `noteseed export <notes> -o k.noteseed [--encrypt]` | Scan notes into a knowledge file |
| `noteseed encrypt k.json -o k.noteseed` | Encrypt a knowledge file |
| `noteseed decrypt k.noteseed -o k.json` | Decrypt it |
| `noteseed merge a.noteseed b.noteseed -o all.noteseed` | Merge files (later files win on the same note) |
| `noteseed viewer -o viewer.html` | Empty viewer: open or drop a knowledge file in it |
| `noteseed viewer -o page.html --embed k.noteseed` | Viewer with a data file inside (encrypted stays encrypted) |
| `noteseed build <notes> -o page.html [--encrypt]` | Shortcut: export + viewer in one step |
| `noteseed stats k.noteseed` | Count notes, links and themes |

Options: `--with-text` (also store the text of the notes, to read and edit them in the viewer), `--title`, `--base-url <url>` (makes nodes clickable, linking to `<url>/<note path>.html`),
`--ext`, `--no-git`, `--passphrase-file`. Run `noteseed --help` for details.

In the viewer you can also **open a file** (button or drag and drop) and **export** the loaded
knowledge, encrypted or not.

**Keyboard:** `/` search · `N` new note · `+` `−` `0` zoom · arrow keys turn the map when it has focus ·
`Ctrl`+`Enter` saves the note you are editing.

### Editing notes in the viewer

Press **New note**, or open a note and press **Edit**; **Expand** gives the text the whole window. You can change its title, theme, date, notions, text, links and address, delete it, or **export it as a
`.md` file** that `noteseed export` reads back.

- **Changes stay in the page's memory until you export the knowledge.** The page says "not exported yet"
  and the browser warns you before closing. Next time, open the exported file.
- **Your markdown files are never modified.** To combine a new scan with notes edited in the page, put the
  edited file last: `noteseed merge scan.noteseed edited.noteseed -o all.noteseed`. A note deleted in the
  page comes back if its markdown file is still in the folder.
- Without `--with-text`, the text of scanned notes is not in the file. Don't replace an original with the
  `.md` exported from such a note: it would be empty.

### Publishing a protected page

```sh
noteseed build notes/ -o public/index.html --encrypt
```

The page is safe to host on any static site: without the passphrase it shows only the unlock screen.
Add `?embed` to the URL to show the brain alone, e.g. as a landing-page hero in an iframe.

## Security

- **Encryption:** AES-256-GCM; key from PBKDF2-SHA-256 with 600 000 iterations and a random 16-byte
  salt; random 12-byte IV per file; the file header is authenticated, so it cannot be altered unnoticed.
  The same WebCrypto code runs in the CLI and the browser.
- **Passphrases** are read from `NOTESEED_PASSPHRASE`, `--passphrase-file` or a hidden prompt —
  never from a command-line argument, which would end up in shell history. There is no recovery:
  lose the passphrase, lose the file.
- **What is stored:** titles, themes, notions, dates, links and optional URLs. The text
  of a note is stored only if you scan with `--with-text` or write it in the viewer.
  Titles and notions are still sensitive: encrypt if they are.
- **Imported files are untrusted:** unknown fields are dropped, sizes are capped, URLs must be
  `http(s)` or relative, and everything is rendered as text (no HTML injection).
  Notes are shown with a small built-in markdown reader: HTML tags inside a note are dropped, never run.
- **The viewer** runs under a hash-based Content-Security-Policy (`default-src 'none'`, no network),
  sends no referrer and loads no external fonts or scripts.
- Output files are written with `0600` permissions.

Found a problem? Please report it privately: see [SECURITY.md](SECURITY.md).

## Development

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
npm test        # node:test, no dependencies
npm run demo    # rebuild docs/demo.html from examples/notes
```

Limits: the 2D canvas renderer is comfortable up to a few hundred notes; a WebGL renderer for
thousands is on the roadmap.

## Licence

[Apache License 2.0](LICENSE) © 2026 Johnny Lemarquis (JOHLEM). Keep the [NOTICE](NOTICE) file with any redistribution, mark the files you change, and use your own name for a derived product.

---

An independent project by [johlem.net](https://johlem.net)
