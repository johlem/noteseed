// Shared by the CLI (Node 18+) and the viewer page: WebCrypto only, no imports.
//
// Encrypted file = JSON envelope:
//   AES-256-GCM, key from the passphrase with PBKDF2-SHA-256 (600 000 iterations),
//   random 16-byte salt and 12-byte IV per file. The envelope header is bound to the
//   ciphertext as additional authenticated data, so it cannot be altered unnoticed.

const ENC_FORMAT = 'noteseed-encrypted';
const KDF_ITERATIONS = 600000;
const MIN_ITERATIONS = 100000;
const MAX_ITERATIONS = 5000000;

const subtle = () => {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error('WebCrypto is not available (needs Node 18+ or a modern browser over https/file)');
  return c.subtle;
};

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const headerAad = (env) => new TextEncoder().encode(
  JSON.stringify([env.format, env.version, env.kdf.name, env.kdf.hash, env.kdf.iterations, env.kdf.salt, env.cipher.name, env.cipher.iv]),
);

async function deriveKey(passphrase, salt, iterations) {
  if (!passphrase) throw new Error('A passphrase is required');
  const base = await subtle().importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function isEncrypted(obj) {
  return !!obj && typeof obj === 'object' && obj.format === ENC_FORMAT;
}

async function encryptJson(data, passphrase) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const env = {
    format: ENC_FORMAT,
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
  };
  const key = await deriveKey(passphrase, salt, KDF_ITERATIONS);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: headerAad(env) },
    key,
    new TextEncoder().encode(JSON.stringify(data)),
  );
  return { ...env, data: toB64(new Uint8Array(ct)) };
}

async function decryptJson(env, passphrase) {
  if (!isEncrypted(env) || env.version !== 1) throw new Error('Not a Noteseed encrypted file');
  const { kdf, cipher } = env;
  if (!kdf || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || !cipher || cipher.name !== 'AES-GCM') {
    throw new Error('Unsupported encryption settings');
  }
  if (!Number.isInteger(kdf.iterations) || kdf.iterations < MIN_ITERATIONS || kdf.iterations > MAX_ITERATIONS) {
    throw new Error('Refusing key-derivation settings outside safe bounds');
  }
  let salt, iv, ct;
  try {
    salt = fromB64(kdf.salt); iv = fromB64(cipher.iv); ct = fromB64(env.data);
  } catch {
    throw new Error('Damaged encrypted file');
  }
  if (salt.length < 16 || iv.length !== 12) throw new Error('Damaged encrypted file');
  const key = await deriveKey(passphrase, salt, kdf.iterations);
  let plain;
  try {
    plain = await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: headerAad(env) }, key, ct);
  } catch {
    throw new Error('Wrong passphrase, or the file was modified');
  }
  return JSON.parse(new TextDecoder().decode(plain));
}

export { ENC_FORMAT, isEncrypted, encryptJson, decryptJson };
