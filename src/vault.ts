import type { FolderLock } from './types';

/**
 * Encryption for locked folders, all in the browser. A folder's PIN makes an AES-GCM key (PBKDF2,
 * SHA-256); each note in the folder is stored as its sealed (encrypted) text and name. The PIN itself
 * isn't kept: `check` is a known value sealed with the key, so a wrong PIN fails to open it.
 */

/** Slow on purpose: each guess at a PIN costs this much work. */
const ITERATIONS = 600_000;
const CHECK = 'mdnotes-lock';

export const PIN_PATTERN = /^\d{4,6}$/;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function deriveKey(pin: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function sealText(key: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv);
  out.set(data, iv.length);
  return toBase64(out);
}

async function openText(key: CryptoKey, sealed: string): Promise<string> {
  const bytes = fromBase64(sealed);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return new TextDecoder().decode(plain);
}

/** A new lock for a folder, and its key. */
export async function createLock(pin: string): Promise<{ lock: FolderLock; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(pin, salt, ITERATIONS);
  return { lock: { salt: toBase64(salt), iterations: ITERATIONS, check: await sealText(key, CHECK) }, key };
}

/** The folder's key, or null for a wrong PIN. */
export async function openLock(lock: FolderLock, pin: string): Promise<CryptoKey | null> {
  const key = await deriveKey(pin, fromBase64(lock.salt), lock.iterations);
  try {
    return (await openText(key, lock.check)) === CHECK ? key : null;
  } catch {
    return null;
  }
}

/** What a locked note keeps secret: its text, and the name of a non-Markdown note. */
export interface NoteSecret {
  content: string;
  title?: string;
}

export const secretOf = (note: NoteSecret) => JSON.stringify({ content: note.content, title: note.title });

export const sealNote = (key: CryptoKey, note: NoteSecret) => sealText(key, secretOf(note));

export async function openNote(key: CryptoKey, sealed: string): Promise<NoteSecret> {
  const { content, title } = JSON.parse(await openText(key, sealed)) as NoteSecret;
  return { content, title: title ?? undefined };
}
