import { useEffect, useRef } from 'react';
import type { FolderLock, Note } from '../types';
import { addVersion, latestVersion } from './versionStore';

/** A version is saved once edits pause this long… */
const IDLE_MS = 5_000;
/** …and at most this often per note, so a typing session becomes a few versions, not hundreds. */
const MIN_GAP_MS = 5 * 60_000;

/**
 * Records versions of notes as they change (by typing, toolbar commands, import or sync):
 * - the content a note had before its first change this session, so there's always a way back;
 * - then a checkpoint after each pause in editing, at most every few minutes.
 */
export function useVersionCapture(notes: Note[], isPrivate: (note: Note) => boolean, lockOf: (note: Note) => FolderLock | undefined) {
  const previous = useRef(new Map(notes.map((n) => [n.id, n])));
  /** Notes whose pre-edit content was already recorded this session. */
  const based = useRef(new Set<string>());
  /** Last saved version per note: when, and what. */
  const saved = useRef(new Map<string, { at: number; content: string }>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** The latest isPrivate, for checkpoints due after a folder was locked. */
  const privateNow = useRef(isPrivate);
  useEffect(() => {
    privateNow.current = isPrivate;
  });

  /** lockOf as of the last run, when the notes in `previous` were current. */
  const lockBefore = useRef(lockOf);

  useEffect(() => {
    const before = previous.current;
    previous.current = new Map(notes.map((n) => [n.id, n]));
    const lockOfBefore = lockBefore.current;
    lockBefore.current = lockOf;

    // A deleted note's last content is kept, so it can be restored from Recently deleted.
    const present = new Set(notes.map((n) => n.id));
    // Notes in locked folders aren't recorded as they change (history is plain text); a deleted one is
    // kept encrypted, with its folder's lock, so it can be restored from the Trash.
    for (const [id, old] of before) {
      if (present.has(id)) continue;
      if (isPrivate(old)) {
        if (old.sealed) {
          const kind = old.type && old.type !== 'markdown' ? { noteType: old.type } : {};
          // The folders as they were (a folder deleted along with the note is gone from the current ones).
          const lock = lockOfBefore(old) ?? lockOf(old);
          void addVersion(id, '', undefined, { deletedFrom: { folderId: old.folderId }, sealed: old.sealed, lockId: old.lockId, lock, ...kind });
        }
        continue;
      }
      const kind = old.type && old.type !== 'markdown' ? { noteType: old.type, title: old.title } : {};
      void addVersion(id, old.content, undefined, { deletedFrom: { folderId: old.folderId }, ...kind });
    }

    for (const note of notes) {
      const old = before.get(note.id);
      if (!old || old.content === note.content || isPrivate(note) || isPrivate(old)) continue;

      if (!based.current.has(note.id)) {
        based.current.add(note.id);
        void recordBase(note.id, old);
      }

      clearTimeout(timers.current.get(note.id));
      timers.current.set(
        note.id,
        setTimeout(() => {
          timers.current.delete(note.id);
          const current = previous.current.get(note.id);
          if (current && !privateNow.current(current)) void checkpoint(note.id, current.content);
        }, IDLE_MS)
      );
    }
    // isPrivate follows the folders, which change along with the notes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  // Clear pending timers when the app unmounts.
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  async function recordBase(noteId: string, old: Note) {
    const latest = await latestVersion(noteId).catch(() => undefined);
    if (latest?.content === old.content) {
      saved.current.set(noteId, { at: latest.at, content: latest.content });
      return;
    }
    await addVersion(noteId, old.content, old.updatedAt);
    // The pre-edit state doesn't count toward the gap: the first checkpoint can follow soon after.
    saved.current.set(noteId, { at: 0, content: old.content });
  }

  async function checkpoint(noteId: string, content: string) {
    const last = saved.current.get(noteId);
    if (last?.content === content || (last && Date.now() - last.at < MIN_GAP_MS)) return;
    await addVersion(noteId, content);
    saved.current.set(noteId, { at: Date.now(), content });
  }
}
