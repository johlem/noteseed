# Security policy

## Supported versions

Only the latest version on the `main` branch receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private form instead:
[Report a vulnerability](https://github.com/johlem/noteseed/security/advisories/new).

Helpful details:

- the version or commit you tested, with your Node.js or browser version;
- the steps to reproduce, with a minimal file if possible (use made-up notes, never your real ones);
- what an attacker could do with it.

Never send a passphrase or a personal `.noteseed` file.

This is a personal project maintained in spare time: reports are handled on a best-effort basis, with no
guaranteed response time and no paid bounty. Reporters are credited in the advisory if they wish.

## Particularly interesting

- reading or altering an encrypted `.noteseed` file without its passphrase;
- running script or making a network request from an imported file or a note;
- a passphrase or the text of a note ending up somewhere it should not.

## Out of scope

- a weak passphrase chosen by the user, or a lost one (there is no recovery by design);
- a device or browser that is already compromised.

The security design is described in the [README](README.md#security).
