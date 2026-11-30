import type { Folder } from './types';

export function getAncestorIds(folders: Folder[], folderId: string | null): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const ancestors: string[] = [];
  let current = folderId ? byId.get(folderId)?.parentId ?? null : null;
  while (current) {
    ancestors.push(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return ancestors;
}

/** True if moving `folderId` to become a child of `targetId` would create a cycle. */
export function wouldCreateCycle(folders: Folder[], folderId: string, targetId: string | null): boolean {
  if (targetId === null) return false;
  if (targetId === folderId) return true;
  return getAncestorIds(folders, targetId).includes(folderId);
}
