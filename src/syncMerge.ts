import type { NotesData } from './useNotesStore';
import type { Tombstones } from './types';

/** Tombstones older than this are dropped; a device offline longer could resurrect a deleted item. */
const TOMBSTONE_DAYS = 180;

type Item = { id: string; changedAt?: number; updatedAt?: number; createdAt: number };

const changedAt = (item: Item) => item.changedAt ?? item.updatedAt ?? item.createdAt;

function mergeTombstones(a: Tombstones, b: Tombstones): Tombstones {
  const cutoff = Date.now() - TOMBSTONE_DAYS * 86_400_000;
  const merged: Tombstones = {};
  for (const [id, at] of [...Object.entries(a), ...Object.entries(b)]) {
    if (at >= cutoff && at > (merged[id] ?? 0)) merged[id] = at;
  }
  return merged;
}

/** Per id, the most recently changed version wins; deleted items stay deleted unless changed after deletion. */
function mergeItems<T extends Item>(a: T[], b: T[], deleted: Tombstones): T[] {
  const byId = new Map<string, T>();
  for (const item of [...a, ...b]) {
    const current = byId.get(item.id);
    if (!current || changedAt(item) > changedAt(current)) byId.set(item.id, item);
  }
  return [...byId.values()].filter((item) => !(deleted[item.id] >= changedAt(item)));
}

export function mergeData(local: NotesData, remote: NotesData): NotesData {
  const deleted = mergeTombstones(local.deleted, remote.deleted);
  const folders = mergeItems(local.folders, remote.folders, deleted);
  const folderIds = new Set(folders.map((f) => f.id));
  // An item whose folder was deleted elsewhere moves to the top level rather than disappearing.
  return {
    deleted,
    folders: folders.map((f) => (f.parentId && !folderIds.has(f.parentId) ? { ...f, parentId: null } : f)),
    notes: mergeItems(local.notes, remote.notes, deleted).map((n) =>
      n.folderId && !folderIds.has(n.folderId) ? { ...n, folderId: null } : n
    ),
  };
}

/** JSON with object keys sorted, so equal data always serializes identically. */
const canonical = (value: unknown) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v
  );

/** Stable comparison of two data sets, independent of item and field order. */
export function sameData(a: NotesData, b: NotesData) {
  const key = (d: NotesData) =>
    canonical([
      [...d.notes].sort((x, y) => x.id.localeCompare(y.id)),
      [...d.folders].sort((x, y) => x.id.localeCompare(y.id)),
      Object.entries(d.deleted).sort(([x], [y]) => x.localeCompare(y)),
    ]);
  return key(a) === key(b);
}
