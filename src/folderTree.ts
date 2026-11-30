import type { Folder, ItemRef, Note } from './types';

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

export function refOf(entry: TreeEntry): ItemRef {
  return entry.type === 'folder' ? { type: 'folder', id: entry.folder.id } : { type: 'note', id: entry.note.id };
}

const orderOf = (entry: TreeEntry) => (entry.type === 'folder' ? entry.folder.order : entry.note.order) ?? Infinity;

/**
 * A folder's direct children in display order: by their saved order, and for items that have
 * never been placed by hand, folders by name and then notes by most recently edited.
 */
export function childrenOf(folders: Folder[], notes: Note[], parentId: string | null): TreeEntry[] {
  const unordered: TreeEntry[] = [
    ...folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((folder): TreeEntry => ({ type: 'folder', folder })),
    ...notes
      .filter((n) => n.folderId === parentId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((note): TreeEntry => ({ type: 'note', note })),
  ];
  // Stable sort; equal keys (including two unset ones) keep the default order above.
  return unordered.sort((a, b) => (orderOf(a) === orderOf(b) ? 0 : orderOf(a) < orderOf(b) ? -1 : 1));
}

/**
 * New orders for the items in `parentId` after putting `item` at `index` among the others there.
 * Every sibling is renumbered so the order is fully explicit from then on.
 */
export function placeAt(folders: Folder[], notes: Note[], item: ItemRef, parentId: string | null, index?: number) {
  const siblings = childrenOf(folders, notes, parentId)
    .map(refOf)
    .filter((ref) => ref.id !== item.id);
  siblings.splice(index ?? siblings.length, 0, item);
  return new Map(siblings.map((ref, i) => [ref.id, i]));
}

export function flattenTree(folders: Folder[], notes: Note[], parentId: string | null = null): TreeEntry[] {
  return childrenOf(folders, notes, parentId).flatMap((entry): TreeEntry[] =>
    entry.type === 'folder' ? [entry, ...flattenTree(folders, notes, entry.folder.id)] : [entry]
  );
}
