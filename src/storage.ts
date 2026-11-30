import type { Folder, Note } from './types';

const NOTES_KEY = 'mdnotes.notes.v1';
const FOLDERS_KEY = 'mdnotes.folders.v1';

export function loadNotes(): Note[] {
  const raw = localStorage.getItem(NOTES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Note[];
    return parsed.map((n) => ({ folderId: null, ...n }));
  } catch {
    return [];
  }
}

export function saveNotes(notes: Note[]): void {
  localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
}

export function loadFolders(): Folder[] {
  const raw = localStorage.getItem(FOLDERS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Folder[];
    return parsed.map((f) => ({ parentId: null, ...f }));
  } catch {
    return [];
  }
}

export function saveFolders(folders: Folder[]): void {
  localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
}
