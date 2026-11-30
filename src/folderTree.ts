import type { Folder, Note } from './types';

export type TreeEntry = { type: 'folder'; folder: Folder } | { type: 'note'; note: Note };

/** The folder itself followed by each of its ancestors, ending at a top-level folder. */
export function pathTo(folders: Folder[], folderId: string | null): string[] {
  const parentById = new Map(folders.map((f) => [f.id, f.parentId]));
  const path: string[] = [];
  for (let id = folderId; id; id = parentById.get(id) ?? null) path.push(id);
  return path;
}

export function wouldCreateCycle(folders: Folder[], folderId: string, targetId: string | null): boolean {
  return pathTo(folders, targetId).includes(folderId);
}

export function childrenOf(folders: Folder[], notes: Note[], parentId: string | null) {
  return {
    folders: folders.filter((f) => f.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name)),
    notes: notes.filter((n) => n.folderId === parentId).sort((a, b) => b.updatedAt - a.updatedAt),
  };
}

export function flattenTree(folders: Folder[], notes: Note[], parentId: string | null = null): TreeEntry[] {
  const children = childrenOf(folders, notes, parentId);
  return [
    ...children.folders.flatMap((folder): TreeEntry[] => [
      { type: 'folder', folder },
      ...flattenTree(folders, notes, folder.id),
    ]),
    ...children.notes.map((note): TreeEntry => ({ type: 'note', note })),
  ];
}
