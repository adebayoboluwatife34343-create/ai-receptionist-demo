// AES-256-GCM with a PBKDF2-SHA256 key derived from the firm's dashboard password.
// The same format is decrypted in the browser by dashboard.html (Web Crypto).
const subtle = globalThis.crypto.subtle;
const ITER = 250000;
const b64 = (u8) => Buffer.from(u8).toString('base64');
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
async function key(password, salt) {
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encrypt(obj, password) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, await key(password, salt), new TextEncoder().encode(JSON.stringify(obj)));
  return { v: 1, alg: 'PBKDF2-SHA256-250000/AES-256-GCM', salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
export async function decrypt(env, password) {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, await key(password, unb64(env.salt)), unb64(env.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
export async function encryptBytes(u8, password) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, await key(password, salt), u8);
  return { v: 1, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
