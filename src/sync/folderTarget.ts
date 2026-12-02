import { FILE_NAME, NeedsSignIn, type SyncTarget } from './target';

/**
 * A notes.json in a folder the user picks — typically inside OneDrive, Google Drive, Dropbox
 * or iCloud Drive, whose desktop app uploads it. File System Access API (Chrome, Edge).
 */

type PermissionMode = { mode: 'readwrite' };
export interface SyncFolderHandle extends FileSystemDirectoryHandle {
  queryPermission(options: PermissionMode): Promise<PermissionState>;
  requestPermission(options: PermissionMode): Promise<PermissionState>;
}
declare global {
  interface Window {
    showDirectoryPicker?: (options?: { id?: string; mode?: 'readwrite' }) => Promise<SyncFolderHandle>;
  }
}

export const folderSupported = () => typeof window.showDirectoryPicker === 'function';

// The handle is kept in IndexedDB (localStorage can't hold it) so the choice survives reloads.
function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('mdnotes', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = run(open.result.transaction('handles', mode).objectStore('handles'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    };
  });
}
const loadHandle = () => withStore<SyncFolderHandle | undefined>('readonly', (s) => s.get('syncFolder'));
const saveHandle = (handle: SyncFolderHandle) => withStore('readwrite', (s) => s.put(handle, 'syncFolder'));
export const forgetFolder = () => withStore('readwrite', (s) => s.delete('syncFolder')).catch(() => {});

function folderTarget(handle: SyncFolderHandle): SyncTarget {
  const file = async (create: boolean) => {
    if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') throw new NeedsSignIn();
    return handle.getFileHandle(FILE_NAME, { create });
  };
  const versionOf = (f: File) => String(f.lastModified);
  return {
    label: `"${handle.name}" folder`,
    async read() {
      const f = await (await file(true)).getFile();
      return f.size > 0 ? { text: await f.text(), version: versionOf(f) } : { text: null, version: null };
    },
    async write(text) {
      const fileHandle = await file(true);
      const writable = await fileHandle.createWritable();
      await writable.write(text);
      await writable.close();
      return versionOf(await fileHandle.getFile());
    },
    async version() {
      try {
        return versionOf(await (await file(false)).getFile());
      } catch (err) {
        if (err instanceof NeedsSignIn) throw err;
        return null;
      }
    },
  };
}

/** Asks the user for a folder. */
export async function pickFolder(): Promise<SyncTarget> {
  const handle = await window.showDirectoryPicker!({ id: 'mdnotes-sync', mode: 'readwrite' });
  await saveHandle(handle);
  return folderTarget(handle);
}

/** The previously chosen folder, if any; it may still need permission (see resume). */
export async function savedFolder(): Promise<{ target: SyncTarget; granted: boolean } | null> {
  const handle = await loadHandle().catch(() => undefined);
  if (!handle) return null;
  return { target: folderTarget(handle), granted: (await handle.queryPermission({ mode: 'readwrite' })) === 'granted' };
}

/** Re-grants access to the saved folder; must run from a click. */
export async function resumeFolder(): Promise<SyncTarget | null> {
  const handle = await loadHandle().catch(() => undefined);
  if (!handle || (await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return null;
  return folderTarget(handle);
}
