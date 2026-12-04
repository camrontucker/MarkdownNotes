/** What kind of text a note holds; decides its editor and preview. Unset means Markdown (notes from before types). */
export type NoteType = 'markdown' | 'json' | 'yaml' | 'xml' | 'csv' | 'text' | 'sketch';

export interface Note {
  id: string;
  content: string;
  type?: NoteType;
  /** The name of a non-Markdown note (a Markdown note's name is its first line). */
  title?: string;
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

/** A deleted folder in the recycle bin: the folder first, then any subfolders deleted with it. */
export interface BinnedFolder {
  folders: Folder[];
  /** Notes deleted along with it; their content is in version history. */
  noteIds: string[];
  deletedAt: number;
}

export type ItemRef = { type: 'note' | 'folder'; id: string };
