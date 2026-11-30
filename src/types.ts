export interface Note {
  id: string;
  content: string;
  folderId: string | null;
  createdAt: number;
  updatedAt: number;
  /** Position among its siblings; unset items follow ordered ones (see childrenOf). */
  order?: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  order?: number;
}

export type ItemRef = { type: 'note' | 'folder'; id: string };
