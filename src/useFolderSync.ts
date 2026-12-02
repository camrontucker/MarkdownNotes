import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeData, sameData } from './syncMerge';
import type { NotesData } from './useNotesStore';
import type { Folder, Note, Tombstones } from './types';

/**
 * Keeps notes in sync with a notes.json file in a folder the user picks — typically the
 * local folder of OneDrive, Google Drive, Dropbox or iCloud Drive, whose app uploads it.
 * Uses the File System Access API (Chrome and Edge on desktop).
 */

const FILE_NAME = 'notes.json';
const POLL_MS = 15_000;
const SAVE_DELAY_MS = 1_000;

// The File System Access API calls that TypeScript's DOM library doesn't declare yet.
type PermissionMode = { mode: 'readwrite' };
interface SyncFolderHandle extends FileSystemDirectoryHandle {
  queryPermission(options: PermissionMode): Promise<PermissionState>;
  requestPermission(options: PermissionMode): Promise<PermissionState>;
}
declare global {
  interface Window {
    showDirectoryPicker?: (options?: { id?: string; mode?: 'readwrite' }) => Promise<SyncFolderHandle>;
  }
}

export type SyncStatus =
  | { state: 'off' }
  | { state: 'unsupported' }
  | { state: 'needs-permission'; folder: string }
  | { state: 'syncing'; folder: string }
  | { state: 'synced'; folder: string; at: number }
  | { state: 'error'; folder: string; message: string };

// The folder handle is kept in IndexedDB (localStorage can't hold it) so the choice survives reloads.
const DB_NAME = 'mdnotes';
const STORE = 'handles';
const HANDLE_KEY = 'syncFolder';

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = run(open.result.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    };
  });
}
const loadHandle = () => withStore<SyncFolderHandle | undefined>('readonly', (s) => s.get(HANDLE_KEY));
const saveHandle = (handle: SyncFolderHandle) => withStore('readwrite', (s) => s.put(handle, HANDLE_KEY));
const clearHandle = () => withStore('readwrite', (s) => s.delete(HANDLE_KEY));

interface Store extends NotesData {
  replaceAll: (data: NotesData) => void;
}

function parseFile(text: string): NotesData {
  const data = JSON.parse(text) as { app?: string; notes?: Note[]; folders?: Folder[]; deleted?: Tombstones };
  if (data.app !== 'mdnotes' || !Array.isArray(data.notes) || !Array.isArray(data.folders)) {
    throw new Error(`${FILE_NAME} in this folder isn't a notes file.`);
  }
  return { notes: data.notes, folders: data.folders, deleted: data.deleted ?? {} };
}

export function useFolderSync(store: Store) {
  const supported = typeof window.showDirectoryPicker === 'function';
  const [handle, setHandle] = useState<SyncFolderHandle | null>(null);
  const [syncStatus, setStatus] = useState<SyncStatus>({ state: 'off' });
  const status: SyncStatus = supported ? syncStatus : { state: 'unsupported' };
  const ready = status.state === 'syncing' || status.state === 'synced' || status.state === 'error';

  // Latest local data, read by the async sync without re-creating it on every edit.
  const local = useRef<Store>(store);
  useEffect(() => {
    local.current = store;
  });
  /** lastModified of the file as of our last read or write; a different value means another device wrote it. */
  const knownVersion = useRef<number | null>(null);
  const running = useRef<Promise<void> | null>(null);

  const syncNow = useCallback(async () => {
    if (!handle) return;
    // One sync at a time; a request during a sync runs after it.
    while (running.current) await running.current;
    const run = (async () => {
      const folder = handle.name;
      setStatus({ state: 'syncing', folder });
      try {
        const fileHandle = await handle.getFileHandle(FILE_NAME, { create: true });
        const file = await fileHandle.getFile();
        const mine: NotesData = { notes: local.current.notes, folders: local.current.folders, deleted: local.current.deleted };
        const theirs = file.size > 0 ? parseFile(await file.text()) : null;
        const merged = theirs ? mergeData(mine, theirs) : mine;
        if (!sameData(merged, mine)) local.current.replaceAll(merged);
        if (!theirs || !sameData(merged, theirs)) {
          const writable = await fileHandle.createWritable();
          await writable.write(JSON.stringify({ app: 'mdnotes', version: 1, savedAt: new Date().toISOString(), ...merged }, null, 1));
          await writable.close();
        }
        knownVersion.current = (await fileHandle.getFile()).lastModified;
        setStatus({ state: 'synced', folder, at: Date.now() });
      } catch (err) {
        setStatus({ state: 'error', folder, message: (err as Error).message });
      }
    })();
    running.current = run;
    await run;
    running.current = null;
  }, [handle]);

  const activate = useCallback(async (next: SyncFolderHandle) => {
    knownVersion.current = null;
    setHandle(next);
  }, []);

  // On start, reuse the saved folder; the browser may require a click to grant access again.
  useEffect(() => {
    if (!supported) return;
    loadHandle()
      .then(async (saved) => {
        if (!saved) return;
        if ((await saved.queryPermission({ mode: 'readwrite' })) === 'granted') return activate(saved);
        setHandle(saved);
        setStatus({ state: 'needs-permission', folder: saved.name });
      })
      .catch(() => {});
  }, [supported, activate]);

  // Sync when a folder becomes active.
  useEffect(() => {
    if (handle && status.state !== 'needs-permission' && knownVersion.current === null) void syncNow();
    // Only on a new folder; status changes on every sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, syncNow]);

  // Save local edits shortly after they happen.
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void syncNow(), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
    // Edits are the trigger; the sync reads the data itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.notes, store.folders, store.deleted]);

  // Pick up changes other devices wrote: poll the file's modified time, and check on returning to the tab.
  useEffect(() => {
    if (!ready || !handle) return;
    const check = async () => {
      try {
        const file = await (await handle.getFileHandle(FILE_NAME)).getFile();
        if (file.lastModified !== knownVersion.current) void syncNow();
      } catch {
        void syncNow();
      }
    };
    const timer = setInterval(check, POLL_MS);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [ready, handle, syncNow]);

  async function chooseFolder() {
    if (!window.showDirectoryPicker) return;
    try {
      const picked = await window.showDirectoryPicker({ id: 'mdnotes-sync', mode: 'readwrite' });
      await saveHandle(picked);
      await activate(picked);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setStatus({ state: 'error', folder: '', message: (err as Error).message });
    }
  }

  async function grantAccess() {
    if (!handle) return;
    if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') {
      knownVersion.current = null;
      setStatus({ state: 'syncing', folder: handle.name });
      void syncNow();
    }
  }

  async function disconnect() {
    await clearHandle();
    setHandle(null);
    knownVersion.current = null;
    setStatus({ state: 'off' });
  }

  return { status, fileName: FILE_NAME, chooseFolder, grantAccess, disconnect, syncNow };
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function describeSync(status: SyncStatus): string {
  switch (status.state) {
    case 'off':
      return 'Saved in this browser only';
    case 'unsupported':
      return "Folder sync needs Chrome or Edge on a computer";
    case 'needs-permission':
      return `Click to resume syncing to "${status.folder}"`;
    case 'syncing':
      return `Syncing to "${status.folder}"…`;
    case 'synced':
      return `Synced to "${status.folder}" at ${time(status.at)}`;
    case 'error':
      return `Sync failed: ${status.message}`;
  }
}


export type FolderSync = ReturnType<typeof useFolderSync>;
