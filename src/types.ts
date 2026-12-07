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
  /**
   * In a locked folder: the note's text and name, encrypted with that folder's PIN (see vault.ts).
   * Saved and synced copies then have no `content` or `title`.
   */
  sealed?: string;
  /** The locked folder whose PIN `sealed` needs. */
  lockId?: string;
  /** In memory only: `content` and `title` hold the opened text of `sealed`. */
  open?: boolean;
  /** Set while archived (in the Archive folder): the folder it was in, to go back to. */
  archivedFrom?: string | null;
  archivedAt?: number;
  /** An archived encrypted note's copy of its folder's lock, for putting it back if that folder is gone. */
  archivedLock?: FolderLock;
}

/** The Archive's folder id; it's kept out of the notes list and shown from the Trash instead. */
export const ARCHIVE_ID = 'archive';

/** A folder's PIN lock; the PIN itself isn't stored. */
export interface FolderLock {
  salt: string;
  iterations: number;
  /** A known value sealed with the PIN's key, to tell a wrong PIN. */
  check: string;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  order?: number;
  changedAt?: number;
  /** Set when the folder is locked with a PIN; its notes, and those of its subfolders, are encrypted. */
  lock?: FolderLock;
  archivedFrom?: string | null;
  archivedAt?: number;
}

/** When each deleted note or folder id was deleted, so deletions sync too. */
export type Tombstones = Record<string, number>;

/** A deleted folder in the Trash: the folder first, then any subfolders deleted with it. */
export interface BinnedFolder {
  folders: Folder[];
  /** Notes deleted along with it; their content is in version history. */
  noteIds: string[];
  deletedAt: number;
}

export type ItemRef = { type: 'note' | 'folder'; id: string };
