import type { FolderLock, NoteType } from '../types';

/**
 * Past versions of each note, kept in this browser's IndexedDB (they can outgrow localStorage).
 * History is per browser: it isn't part of the synced notes.json.
 */

export interface Version {
  id?: number;
  noteId: string;
  /** When this content was current (ms). */
  at: number;
  content: string;
  /** Set on the version saved when a note is deleted: the folder it was in. */
  deletedFrom?: { folderId: string | null };
  /** Also set on that version, for non-Markdown notes: their kind and name, so a restore brings them back as they were. */
  noteType?: NoteType;
  title?: string;
  /**
   * Set instead of `content` when the deleted note was in a locked folder: its encrypted text, the
   * folder whose PIN opens it, and that folder's lock, so it can be restored even if the folder is gone.
   */
  sealed?: string;
  lockId?: string;
  lock?: FolderLock;
}

/** Newest versions kept per note; older ones are thinned out (see prune). */
const KEEP_RECENT = 50;
const KEEP_MAX = 200;

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('mdnotes-history', 1);
    open.onupgradeneeded = () => {
      const store = open.result.createObjectStore('versions', { keyPath: 'id', autoIncrement: true });
      store.createIndex('noteId', 'noteId');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(mode: IDBTransactionMode) {
  return (await db()).transaction('versions', mode).objectStore('versions');
}

/** All versions of a note, newest first. */
export async function listVersions(noteId: string): Promise<Version[]> {
  const all = await request<Version[]>((await store('readonly')).index('noteId').getAll(noteId));
  return all.sort((a, b) => b.at - a.at);
}

export async function latestVersion(noteId: string): Promise<Version | undefined> {
  return (await listVersions(noteId))[0];
}

export async function addVersion(noteId: string, content: string, at = Date.now(), extra: Partial<Version> = {}) {
  await request((await store('readwrite')).add({ ...extra, noteId, content, at }));
  await prune(noteId);
}

/**
 * Keeps the newest KEEP_RECENT versions as they are; older than that, one per hour for a day
 * back and one per day before that, up to KEEP_MAX in all.
 */
async function prune(noteId: string) {
  const versions = await listVersions(noteId);
  if (versions.length <= KEEP_RECENT) return;
  const keep = new Set(versions.slice(0, KEEP_RECENT).map((v) => v.id));
  const seen = new Set<string>();
  const dayAgo = Date.now() - 86_400_000;
  for (const v of versions.slice(KEEP_RECENT)) {
    const bucket = v.at > dayAgo ? `h${Math.floor(v.at / 3_600_000)}` : `d${Math.floor(v.at / 86_400_000)}`;
    if (!seen.has(bucket) && keep.size < KEEP_MAX) {
      seen.add(bucket);
      keep.add(v.id);
    }
  }
  const removing = versions.filter((v) => !keep.has(v.id));
  if (removing.length === 0) return;
  const s = await store('readwrite');
  await Promise.all(removing.map((v) => request(s.delete(v.id!))));
}

/**
 * Encrypts again the deleted notes kept from a locked folder (see Version.sealed) after its PIN changed:
 * `reseal` turns old sealed text into new, and `lock` replaces the copy of the folder's lock.
 * Records that the old key can't open (an older lock) are left as they are.
 */
export async function rekeySealedVersions(lockId: string, reseal: (sealed: string) => Promise<string>, lock: FolderLock) {
  const all = await request<Version[]>((await store('readonly')).getAll());
  const redone = await Promise.all(
    all.filter((v) => v.sealed && v.lockId === lockId).map((v) => reseal(v.sealed!).then((sealed): Version => ({ ...v, sealed, lock }), () => null))
  );
  const s = await store('readwrite');
  await Promise.all(redone.filter((v) => v !== null).map((v) => request(s.put(v))));
}

/**
 * After a folder's PIN is removed: its deleted notes kept encrypted become plain text, like its notes,
 * so a later PIN can encrypt them again (see sealDeletedVersions). `open` decrypts with the folder's key.
 */
export async function openSealedVersions(lockId: string, open: (sealed: string) => Promise<{ content: string; title?: string }>) {
  const all = await request<Version[]>((await store('readonly')).getAll());
  const opened = await Promise.all(
    all
      .filter((v) => v.sealed && v.lockId === lockId)
      .map((v) =>
        open(v.sealed!).then(
          ({ content, title }): Version => ({ ...v, content, title: v.noteType ? title : undefined, sealed: undefined, lockId: undefined, lock: undefined }),
          () => null
        )
      )
  );
  const s = await store('readwrite');
  await Promise.all(opened.filter((v) => v !== null).map((v) => request(s.put(v))));
}

/**
 * When a folder gets a PIN: deleted notes (not in `live`) that were last in it and are kept as plain text
 * are encrypted with `seal`, and their older plain versions are removed, as for the folder's own notes.
 */
export async function sealDeletedVersions(
  wasInFolder: (folderId: string | null) => boolean,
  live: Set<string>,
  seal: (secret: { content: string; title?: string }) => Promise<string>,
  lockId: string,
  lock: FolderLock
) {
  const all = await request<Version[]>((await store('readonly')).getAll());
  const byNote = new Map<string, Version[]>();
  for (const v of all) if (!live.has(v.noteId)) byNote.set(v.noteId, [...(byNote.get(v.noteId) ?? []), v]);
  const writes: { put: Version; remove: number[] }[] = [];
  for (const versions of byNote.values()) {
    const last = versions.reduce((a, b) => (b.at > a.at ? b : a));
    if (!last.deletedFrom || last.sealed || !wasInFolder(last.deletedFrom.folderId)) continue;
    const sealed = await seal({ content: last.content, title: last.title });
    writes.push({
      put: { ...last, content: '', title: undefined, sealed, lockId, lock },
      remove: versions.filter((v) => v !== last).map((v) => v.id!),
    });
  }
  if (!writes.length) return;
  const s = await store('readwrite');
  await Promise.all(writes.flatMap((w) => [request(s.put(w.put)), ...w.remove.map((id) => request(s.delete(id)))]));
}

/** Permanently removes every version of a note. */
export async function deleteHistory(noteId: string) {
  const s = await store('readwrite');
  const keys = await request(s.index('noteId').getAllKeys(noteId));
  await Promise.all(keys.map((key) => request(s.delete(key))));
}
