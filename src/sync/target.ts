/** Where the synced notes.json lives: a local folder or a cloud drive. */
export interface SyncTarget {
  /** Shown in the status, e.g. a folder name or "Dropbox". */
  label: string;
  /** The file's text and version, or nulls if it doesn't exist yet. */
  read(): Promise<{ text: string | null; version: string | null }>;
  /** Replaces the file; returns its new version. */
  write(text: string): Promise<string | null>;
  /** The file's current version, cheaply, to notice changes made elsewhere. */
  version(): Promise<string | null>;
}

/** Access has lapsed and needs a click (folder permission or signing in again). */
export class NeedsSignIn extends Error {
  constructor(message = 'Sign in again to keep syncing') {
    super(message);
    this.name = 'NeedsSignIn';
  }
}

export const FILE_NAME = 'notes.json';
