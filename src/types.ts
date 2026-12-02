export interface Note {
  id: string;
  content: string;
  folderId: string | null;
  createdAt: number;
  updatedAt: number;
  /** Position among its siblings; unset items follow ordered ones (see childrenOf). */
  order?: number;
  /** Last change of any kind (content, name, position); newest wins when syncing. */
  changedAt?: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  order?: number;
  changedAt?: number;
}

/** When each deleted note or folder id was deleted, so deletions sync too. */
export type Tombstones = Record<string, number>;

export type ItemRef = { type: 'note' | 'folder'; id: string };
