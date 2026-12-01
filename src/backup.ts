import type { Folder, Note } from './types';

/** The JSON file written by Export and read by Import. */
export interface Backup {
  app: 'mdnotes';
  version: 1;
  exportedAt: string;
  notes: Note[];
  folders: Folder[];
}

export function downloadBackup(notes: Note[], folders: Folder[]) {
  const backup: Backup = { app: 'mdnotes', version: 1, exportedAt: new Date().toISOString(), notes, folders };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `notes-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

const isNote = (n: unknown): n is Note =>
  typeof n === 'object' && n !== null && typeof (n as Note).id === 'string' && typeof (n as Note).content === 'string';
const isFolder = (f: unknown): f is Folder =>
  typeof f === 'object' && f !== null && typeof (f as Folder).id === 'string' && typeof (f as Folder).name === 'string';

/** Reads a backup file; throws with a readable message if it isn't one. */
export async function readBackup(file: File): Promise<Pick<Backup, 'notes' | 'folders'>> {
  let data: Partial<Backup>;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error(`"${file.name}" is not a JSON file.`);
  }
  if (data?.app !== 'mdnotes' || !Array.isArray(data.notes) || !Array.isArray(data.folders)) {
    throw new Error(`"${file.name}" is not a notes backup.`);
  }
  return {
    notes: data.notes.filter(isNote).map((n) => ({ ...n, folderId: n.folderId ?? null })),
    folders: data.folders.filter(isFolder).map((f) => ({ ...f, parentId: f.parentId ?? null })),
  };
}

/** Adds imported items; an item with the same id as an existing one replaces it. */
export function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const ids = new Set(incoming.map((item) => item.id));
  return [...current.filter((item) => !ids.has(item.id)), ...incoming];
}
