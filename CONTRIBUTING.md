# Contributing to Noteseed

Thanks for your interest! Bug reports, ideas, documentation fixes and code are all welcome.

## Reporting a bug or suggesting an idea

Open an [issue](https://github.com/johlem/noteseed/issues). For a bug, say what you did, what you expected
and what happened, with your Node.js or browser version. Use made-up notes in your examples.

For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Changing the code

You need Node.js 20 or later. There is nothing to install.

```sh
git clone https://github.com/johlem/noteseed && cd noteseed
npm test        # all tests must pass
npm run demo    # rebuilds docs/demo.html, to check the viewer in your browser
```

For a large change, open an issue first so we can agree on the direction. Then send a pull request that:

- does one thing, and explains why;
- adds or updates a test when the behaviour changes;
- updates the README when a command or an option changes.

## Project principles

- **No dependencies.** Node.js and the browser only.
- **No network.** The viewer loads and sends nothing; do not relax its Content-Security-Policy.
- **Imported files are untrusted.** Validate them and render them as text.
- **No real data.** No personal notes, secrets or client information in code, tests or examples.

## Licence of contributions

Noteseed is under the [Apache License 2.0](LICENSE). Unless you state otherwise, what you submit is
contributed under the same licence (section 5), and you keep the copyright on your work. Only submit work
that you have the right to share.
