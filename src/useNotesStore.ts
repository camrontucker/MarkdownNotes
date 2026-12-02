import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { useStoredList } from './storage';
import type { Folder, Note, Tombstones } from './types';

const TOMBSTONES_KEY = 'mdnotes.deleted.v1';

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

/**
 * Notes and folders in localStorage, with what sync needs: every edit stamps `changedAt`,
 * and every deletion leaves a tombstone. `replaceAll` applies synced data without re-stamping.
 */
export function useNotesStore(seed: () => Note[]) {
  const [notes, setNotesRaw] = useStoredList<Note>('mdnotes.notes.v1', { folderId: null }, seed);
  const [folders, setFoldersRaw] = useStoredList<Folder>('mdnotes.folders.v1', { parentId: null });
  const [deleted, setDeleted] = useState<Tombstones>(readTombstones);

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

  const replaceAll = useCallback(
    (data: NotesData) => {
      // Ids removed by a synced deletion already have their tombstone.
      previousIds.current = new Set([...data.notes, ...data.folders].map((item) => item.id));
      setNotesRaw(data.notes);
      setFoldersRaw(data.folders);
      setDeleted(data.deleted);
    },
    [setNotesRaw, setFoldersRaw]
  );

  return { notes, folders, deleted, setNotes, setFolders, replaceAll };
}
