import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { deleteHistory, openSealedVersions, rekeySealedVersions, sealDeletedVersions } from './history/versionStore';
import { useStoredList } from './storage';
import { ARCHIVE_ID, type Folder, type FolderLock, type Note, type Tombstones } from './types';
import { createLock, openLock, openNote, sealNote, secretOf } from './vault';

const TOMBSTONES_KEY = 'mdnotes.deleted.v1';
/** Open locked folders lock again after this long without a tap or key press. */
const IDLE_LOCK_MS = 5 * 60_000;

export interface NotesData {
  notes: Note[];
  folders: Folder[];
  deleted: Tombstones;
}

/** Marks every item that is new or changed (a different object than before) with `changedAt`. */
function stamp<T extends { id: string; changedAt?: number }>(prev: T[], next: T[]): T[] {
  const before = new Map(prev.map((item) => [item.id, item]));
  const now = Date.now();
  return next.map((item) => (before.get(item.id) === item ? item : { ...item, changedAt: now }));
}

const resolve = <T,>(update: SetStateAction<T>, prev: T) =>
  typeof update === 'function' ? (update as (p: T) => T)(prev) : update;

function readTombstones(): Tombstones {
  try {
    return JSON.parse(localStorage.getItem(TOMBSTONES_KEY) ?? '{}') as Tombstones;
  } catch {
    return {};
  }
}

/** A note as saved, synced and exported: a locked note keeps only its sealed text. */
function savedNote(note: Note): Note {
  if (!note.sealed && note.open === undefined) return note;
  const { open: _open, ...rest } = note;
  return note.sealed ? { ...rest, content: '', title: undefined } : rest;
}
const savedNotes = (notes: Note[]) => notes.map(savedNote);

/** A locked note whose text isn't open (its folder's PIN hasn't been entered). */
export const isLockedNote = (note: Note) => !!note.sealed && !note.open;

/** The locked folder a folder is in (itself, or the nearest above it), or null. */
export function lockedFolderOf(folders: Folder[], folderId: string | null): string | null {
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (let id = folderId, steps = 0; id && steps < 1000; steps++) {
    const folder = byId.get(id);
    if (!folder) return null;
    if (folder.lock) return folder.id;
    id = folder.parentId;
  }
  return null;
}

/** Whether a folder is the Archive or inside it. */
function inArchive(folders: Folder[], folderId: string | null): boolean {
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (let id = folderId, steps = 0; id && steps < 1000; steps++) {
    if (id === ARCHIVE_ID) return true;
    id = byId.get(id)?.parentId ?? null;
  }
  return false;
}

/**
 * The locked folder whose PIN a note is under: the one it's in, or for an archived note that was
 * in one, that folder still (archiving doesn't decrypt it).
 */
export function noteLockOf(folders: Folder[], note: Note): string | null {
  const direct = lockedFolderOf(folders, note.folderId);
  if (direct) return direct;
  if (!inArchive(folders, note.folderId)) return null;
  if (note.sealed && note.lockId) return folders.some((f) => f.id === note.lockId && f.lock) ? note.lockId : null;
  // A plain note archived from a folder that has since been locked is encrypted with it too.
  return note.sealed || note.archivedFrom === undefined ? null : lockedFolderOf(folders, note.archivedFrom);
}

/** For a note sealed while archived: a copy of its folder's lock, so it can still be put back if that folder goes. */
const archivedLockOf = (folders: Folder[], note: Note, lockId: string) =>
  inArchive(folders, note.folderId) ? { archivedLock: folders.find((f) => f.id === lockId)?.lock } : {};

type Patch ={ id: string; check: (note: Note) => boolean; patch: Partial<Note> };

/**
 * Notes and folders in localStorage, with what sync needs: every edit stamps `changedAt`,
 * and every deletion leaves a tombstone. `replaceAll` applies synced data without re-stamping.
 *
 * Notes in a locked folder are saved sealed (see vault.ts). While its PIN is entered, the folder's key
 * is held in memory and its notes' text is open in `notes`; every change is sealed again as it happens.
 */
export function useNotesStore(seed: () => Note[]) {
  const [notes, setNotesRaw] = useStoredList<Note>('mdnotes.notes.v1', { folderId: null }, seed, savedNotes);
  const [folders, setFoldersRaw] = useStoredList<Folder>('mdnotes.folders.v1', { parentId: null });
  const [deleted, setDeleted] = useState<Tombstones>(readTombstones);
  /** Keys of the locked folders whose PIN was entered this session. */
  const [keys, setKeys] = useState<ReadonlyMap<string, CryptoKey>>(() => new Map());
  /** The lock (by its salt) each held key was made for. */
  const keySalt = useRef(new Map<string, string>());

  useEffect(() => {
    localStorage.setItem(TOMBSTONES_KEY, JSON.stringify(deleted));
  }, [deleted]);

  // Record a tombstone for every id that disappears.
  const previousIds = useRef(new Set([...notes, ...folders].map((item) => item.id)));
  useEffect(() => {
    const ids = new Set([...notes, ...folders].map((item) => item.id));
    const gone = [...previousIds.current].filter((id) => !ids.has(id));
    previousIds.current = ids;
    if (gone.length === 0) return;
    const now = Date.now();
    setDeleted((prev) => {
      const next = { ...prev };
      for (const id of gone) next[id] ??= now;
      return next;
    });
  }, [notes, folders]);

  const setNotes = useCallback(
    (update: SetStateAction<Note[]>) => setNotesRaw((prev) => stamp(prev, resolve(update, prev))),
    [setNotesRaw]
  );
  const setFolders = useCallback(
    (update: SetStateAction<Folder[]>) => setFoldersRaw((prev) => stamp(prev, resolve(update, prev))),
    [setFoldersRaw]
  );

  const latest = useRef({ notes, folders, keys });
  useEffect(() => {
    latest.current = { notes, folders, keys };
  });

  const replaceAll = useCallback(
    (data: NotesData) => {
      // Ids removed by a synced deletion already have their tombstone.
      previousIds.current = new Set([...data.notes, ...data.folders].map((item) => item.id));
      // A synced note with the same sealed text as here keeps its open text (which may hold an edit
      // still being sealed); others are opened by the effect below if their key is here.
      const here = new Map(latest.current.notes.map((n) => [n.id, n]));
      setNotesRaw(
        data.notes.map((n) => {
          const mine = here.get(n.id);
          return n.sealed && mine?.open && mine.sealed === n.sealed ? { ...n, content: mine.content, title: mine.title, open: true } : n;
        })
      );
      setFoldersRaw(data.folders);
      setDeleted(data.deleted);
    },
    [setNotesRaw, setFoldersRaw]
  );

  /** What each note's `sealed` holds (see vault.secretOf), so a note is sealed again only once it changes. */
  const sealedSecret = useRef(new Map<string, string>());
  /** Work already started, by note id and what it's for, so each keystroke doesn't start it again. */
  const pending = useRef(new Set<string>());

  const applyPatches = useCallback(
    (patches: Patch[]) => {
      if (!patches.length) return;
      setNotesRaw((prev) => {
        const byId = new Map(patches.map((p) => [p.id, p]));
        return prev.map((n) => {
          const p = byId.get(n.id);
          return p && p.check(n) ? { ...n, ...p.patch } : n;
        });
      });
    },
    [setNotesRaw]
  );

  // Keep each note's sealed state in step with its folder: open notes whose key is here, seal new and
  // changed text in open locked folders, and drop the seal of notes no longer in a locked folder.
  useEffect(() => {
    const now: Patch[] = [];
    const later: Promise<Patch | null>[] = [];
    for (const note of notes) {
      const lockId = noteLockOf(folders, note);
      if (note.sealed && !note.open) {
        const key = keys.get(note.lockId ?? '');
        const job = `open:${note.id}:${note.sealed}`;
        if (!key || pending.current.has(job)) continue;
        pending.current.add(job);
        const sealed = note.sealed;
        later.push(
          openNote(key, sealed)
            .then((secret) => {
              sealedSecret.current.set(note.id, secretOf(secret));
              return { id: note.id, check: (n: Note) => n.sealed === sealed && !n.open, patch: { ...secret, open: true } };
            })
            .catch(() => null)
            .finally(() => pending.current.delete(job))
        );
        continue;
      }
      if (!lockId) {
        if (note.sealed || note.lockId || note.open) {
          now.push({ id: note.id, check: (n) => n.sealed === note.sealed, patch: { sealed: undefined, lockId: undefined, open: undefined, changedAt: Date.now() } });
        }
        continue;
      }
      // Plain text in a locked folder that isn't open (e.g. synced from an older copy) is sealed once it's opened.
      const key = keys.get(lockId);
      if (!key) continue;
      const secret = secretOf(note);
      if (note.sealed && note.lockId === lockId && sealedSecret.current.get(note.id) === secret) continue;
      const job = `seal:${note.id}:${lockId}:${secret}`;
      if (pending.current.has(job)) continue;
      pending.current.add(job);
      const wasSealed = !!note.sealed;
      later.push(
        sealNote(key, note)
          .then((sealed) => ({
            id: note.id,
            check: (n: Note) => secretOf(n) === secret && noteLockOf(latest.current.folders, n) === lockId,
            // Sealing a plain note changes what's saved, so it's a change to sync.
            patch: { sealed, lockId, open: true, ...archivedLockOf(folders, note, lockId), ...(wasSealed ? {} : { changedAt: Date.now() }) },
          }))
          .then((p) => {
            sealedSecret.current.set(note.id, secret);
            return p;
          })
          .catch(() => null)
          .finally(() => pending.current.delete(job))
      );
    }
    applyPatches(now);
    if (later.length) void Promise.all(later).then((done) => applyPatches(done.filter((p): p is Patch => !!p)));
  }, [notes, folders, keys, applyPatches]);

  /** Seals the current text of every note in a locked folder, then keeps only the sealed text. */
  const closeFolder = useCallback(
    async (lockId: string, key: CryptoKey) => {
      const { notes: current, folders: currentFolders } = latest.current;
      const inside = current.filter((n) => noteLockOf(currentFolders, n) === lockId && (n.open || !n.sealed));
      const sealed = await Promise.all(inside.map((n) => sealNote(key, n).then((s) => [n.id, s] as const)));
      const byId = new Map(sealed.map(([id, s]) => [id, { s }]));
      setNotesRaw((prev) =>
        prev.map((n) => {
          const done = byId.get(n.id);
          if (done) {
            const changed = !n.sealed;
            sealedSecret.current.delete(n.id);
            // An edit made in the moment it took to seal is lost rather than left open.
            return { ...n, sealed: done.s, lockId, content: '', title: undefined, open: undefined, ...archivedLockOf(currentFolders, n, lockId), ...(changed ? { changedAt: Date.now() } : {}) };
          }
          return n.lockId === lockId && n.open ? { ...n, content: '', title: undefined, open: undefined } : n;
        })
      );
      setKeys((prev) => {
        const next = new Map(prev);
        next.delete(lockId);
        return next;
      });
    },
    [setNotesRaw]
  );

  /** Encrypts the folder's deleted notes kept in plain text (from before it had this PIN) with its key. */
  const sealTrash = useCallback(async (folderId: string, key: CryptoKey, lock: FolderLock) => {
    const { notes: current, folders: currentFolders } = latest.current;
    await sealDeletedVersions(
      (from) => lockedFolderOf(currentFolders, from) === folderId,
      new Set(current.map((n) => n.id)),
      (secret) => sealNote(key, secret),
      folderId,
      lock
    ).catch(() => undefined);
  }, []);

  /** Locks a folder with a new PIN; its notes are sealed and their saved history removed. */
  const addLock = useCallback(
    async (folderId: string, pin: string) => {
      const { lock, key } = await createLock(pin);
      setFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, lock } : f)));
      latest.current = { ...latest.current, folders: latest.current.folders.map((f) => (f.id === folderId ? { ...f, lock } : f)) };
      const inside = latest.current.notes.filter((n) => noteLockOf(latest.current.folders, n) === folderId);
      await closeFolder(folderId, key);
      // Earlier versions are kept in plain text in this browser's history, so they go.
      await Promise.all(inside.map((n) => deleteHistory(n.id).catch(() => undefined)));
      await sealTrash(folderId, key, lock);
    },
    [closeFolder, setFolders, sealTrash]
  );

  /** Opens a locked folder; false for a wrong PIN. */
  const unlock = useCallback(async (folderId: string, pin: string) => {
    const lock = latest.current.folders.find((f) => f.id === folderId)?.lock;
    const key = lock && (await openLock(lock, pin));
    if (!key) return false;
    keySalt.current.set(folderId, lock.salt);
    setKeys((prev) => new Map(prev).set(folderId, key));
    return true;
  }, []);

  /**
   * Gives an open folder a new PIN. Everything under its lock is encrypted again with the new one: its
   * notes, the notes archived from it, and its notes in the Trash. False if the folder isn't open.
   */
  const changePin = useCallback(
    async (folderId: string, pin: string) => {
      const oldKey = latest.current.keys.get(folderId);
      if (!oldKey || !latest.current.folders.find((f) => f.id === folderId)?.lock) return false;
      const { lock, key } = await createLock(pin);
      const { notes: current, folders: currentFolders } = latest.current;
      const inside = current.filter((n) => noteLockOf(currentFolders, n) === folderId);
      const done = await Promise.all(
        inside.map(async (n) => {
          const secret = n.sealed && !n.open ? await openNote(oldKey, n.sealed).catch(() => null) : { content: n.content, title: n.title };
          return secret && { id: n.id, secret, text: secretOf(secret), sealed: await sealNote(key, secret) };
        })
      );
      const byId = new Map(done.filter((d) => !!d).map((d) => [d.id, d]));
      const withLock = currentFolders.map((f) => (f.id === folderId ? { ...f, lock } : f));
      setFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, lock } : f)));
      keySalt.current.set(folderId, lock.salt);
      setKeys((prev) => new Map(prev).set(folderId, key));
      setNotesRaw((prev) =>
        prev.map((n) => {
          const d = byId.get(n.id);
          // A note edited meanwhile is sealed again with the new key by the effect above.
          if (!d || (n.open && secretOf(n) !== d.text)) return n;
          sealedSecret.current.set(n.id, d.text);
          return { ...n, ...d.secret, sealed: d.sealed, lockId: folderId, open: true, ...archivedLockOf(withLock, n, folderId), changedAt: Date.now() };
        })
      );
      latest.current = { ...latest.current, folders: withLock };
      await rekeySealedVersions(folderId, async (sealed) => sealNote(key, await openNote(oldKey, sealed)), lock).catch(() => undefined);
      await sealTrash(folderId, key, lock);
      return true;
    },
    [setFolders, setNotesRaw, sealTrash]
  );

  // A PIN changed on another device (a new lock synced here) closes the folder: its notes now need the new PIN.
  useEffect(() => {
    const stale = [...keys.keys()].filter((id) => {
      const salt = folders.find((f) => f.id === id)?.lock?.salt;
      return salt && salt !== keySalt.current.get(id);
    });
    if (!stale.length) return;
    setNotesRaw((prev) => prev.map((n) => (n.open && n.lockId && stale.includes(n.lockId) ? { ...n, content: '', title: undefined, open: undefined } : n)));
    setKeys((prev) => new Map([...prev].filter(([id]) => !stale.includes(id))));
  }, [folders, keys, setNotesRaw]);

  const lockNow = useCallback(
    async (folderId: string) => {
      const key = latest.current.keys.get(folderId);
      if (key) await closeFolder(folderId, key);
    },
    [closeFolder]
  );

  const lockAll = useCallback(async () => {
    await Promise.all([...latest.current.keys].map(([id, key]) => closeFolder(id, key)));
  }, [closeFolder]);

  /**
   * Removes an open folder's lock; its notes go back to plain text, and so do its notes in the Trash
   * (while its key is still here), so a later PIN encrypts them all again.
   */
  const removeLock = useCallback(
    async (folderId: string) => {
      const key = latest.current.keys.get(folderId);
      setFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, lock: undefined } : f)));
      if (key) await openSealedVersions(folderId, (sealed) => openNote(key, sealed)).catch(() => undefined);
    },
    [setFolders]
  );

  // Open folders lock again after a while without use.
  useEffect(() => {
    if (keys.size === 0) return;
    let timer = setTimeout(() => void lockAll(), IDLE_LOCK_MS);
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void lockAll(), IDLE_LOCK_MS);
    };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, restart, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, restart));
    };
  }, [keys, lockAll]);

  /** Notes as saved: what sync, export and the file on disk get. */
  const saved = useMemo(() => savedNotes(notes), [notes]);
  const lockState = useCallback(
    (folderId: string): 'none' | 'locked' | 'open' => (!folders.find((f) => f.id === folderId)?.lock ? 'none' : keys.has(folderId) ? 'open' : 'locked'),
    [folders, keys]
  );

  return { notes, saved, folders, deleted, setNotes, setFolders, replaceAll, lockState, addLock, unlock, changePin, lockNow, removeLock };
}
