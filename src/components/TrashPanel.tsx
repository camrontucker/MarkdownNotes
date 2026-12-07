import { useEffect, useState } from 'react';
import { deleteHistory, listVersions, type Version } from '../history/versionStore';
import { renderMarkdown } from '../markdownRender';
import { parseSketch, sketchSvg } from '../sketch';
import { noteTitle } from '../noteText';
import { ARCHIVE_ID, type BinnedFolder, type Folder, type FolderLock, type ItemRef, type Note, type NoteType, type Tombstones } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';

export interface RestoredNote {
  id: string;
  content: string;
  folderId: string | null;
  createdAt: number;
  type?: NoteType;
  title?: string;
  /** For a note from a locked folder: still encrypted (see Version). */
  sealed?: string;
  lockId?: string;
  lock?: FolderLock;
}

interface DeletedNote {
  kind: 'note';
  id: string;
  deletedAt: number;
  /** The note's last content. */
  last: Version;
  /** When the note was first recorded, for its createdAt on restore. */
  firstAt: number;
}

interface DeletedFolder {
  kind: 'folder';
  id: string;
  deletedAt: number;
  entry: BinnedFolder;
  /** The notes deleted along with it whose content this browser kept. */
  notes: DeletedNote[];
}

type BinItem = DeletedNote | DeletedFolder;

interface TrashPanelProps {
  deleted: Tombstones;
  notes: Note[];
  folders: Folder[];
  binFolders: BinnedFolder[];
  lockState: (folderId: string) => 'none' | 'locked' | 'open';
  onUnarchive: (item: ItemRef) => void;
  onDeleteArchived: (item: ItemRef) => void;
  onRestore: (note: RestoredNote) => void;
  onRestoreFolder: (entry: BinnedFolder, notes: RestoredNote[]) => void;
  onForgetFolder: (entry: BinnedFolder) => void;
  onClose: () => void;
}

const when = (at: number) =>
  new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const asRestored = (item: DeletedNote): RestoredNote => ({
  id: item.id,
  content: item.last.content,
  folderId: item.last.deletedFrom?.folderId ?? null,
  createdAt: item.firstAt,
  ...(item.last.noteType ? { type: item.last.noteType, title: item.last.title } : {}),
  ...(item.last.sealed ? { sealed: item.last.sealed, lockId: item.last.lockId, lock: item.last.lock } : {}),
});

/** A deleted note's name, by the same rule as a live note's; an encrypted one's name is encrypted too. */
const deletedTitle = (v: Version) => (v.sealed ? 'Locked note' : noteTitle({ content: v.content, type: v.noteType, title: v.title }));

/** Deleted notes and folders, kept in this browser until deleted forever. */
export function TrashPanel(props: TrashPanelProps) {
  const { deleted, notes, binFolders, onRestore, onRestoreFolder, onForgetFolder, onClose } = props;
  const [tab, setTab] = useState<'trash' | 'archive'>('trash');
  const [items, setItems] = useState<BinItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmForget, setConfirmForget] = useState<BinItem | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  useEffect(() => {
    let live = true;
    const present = new Set(notes.map((n) => n.id));
    const load = async (id: string, deletedAt: number): Promise<DeletedNote | null> => {
      if (present.has(id)) return null;
      const versions = await listVersions(id).catch(() => []);
      // Folders also leave tombstones; they have no versions and are skipped.
      if (versions.length === 0) return null;
      return { kind: 'note', id, deletedAt, last: versions[0], firstAt: versions[versions.length - 1].at };
    };
    // Notes deleted with a folder are listed inside that folder, not on their own.
    const inFolders = new Set(binFolders.flatMap((b) => b.noteIds));
    void (async () => {
      const loose = await Promise.all(
        Object.keys(deleted).filter((id) => !inFolders.has(id)).map((id) => load(id, deleted[id]))
      );
      const folders = await Promise.all(
        binFolders.map(async (entry): Promise<DeletedFolder> => {
          const found = await Promise.all(entry.noteIds.map((id) => load(id, entry.deletedAt)));
          return { kind: 'folder', id: entry.folders[0].id, deletedAt: entry.deletedAt, entry, notes: found.filter((n): n is DeletedNote => n !== null) };
        })
      );
      if (!live) return;
      const list = [...folders, ...loose.filter((d): d is DeletedNote => d !== null)].sort((a, b) => b.deletedAt - a.deletedAt);
      setItems(list);
      setSelectedId((s) => (list.some((d) => d.id === s) ? s : (list[0]?.id ?? null)));
    })();
    return () => {
      live = false;
    };
  }, [deleted, notes, binFolders]);

  useEffect(() => {
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && !confirmForget && !confirmEmpty && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose, confirmForget, confirmEmpty]);

  const selected = items?.find((d) => d.id === selectedId) ?? null;

  function restore(item: BinItem) {
    if (item.kind === 'note') onRestore(asRestored(item));
    else onRestoreFolder(item.entry, item.notes.map(asRestored));
  }

  async function forget(item: BinItem) {
    if (item.kind === 'note') {
      await deleteHistory(item.id);
      setItems((list) => list?.filter((d) => d.id !== item.id) ?? null);
    } else {
      await Promise.all(item.notes.map((n) => deleteHistory(n.id)));
      onForgetFolder(item.entry);
    }
    setConfirmForget(null);
  }

  /** Deletes everything in the bin forever. */
  async function emptyBin() {
    const all = items ?? [];
    await Promise.all(all.flatMap((item) => (item.kind === 'note' ? [item.id] : item.notes.map((n) => n.id))).map((id) => deleteHistory(id)));
    for (const item of all) if (item.kind === 'folder') onForgetFolder(item.entry);
    setItems([]);
    setConfirmEmpty(false);
  }

  const nameOf = (item: BinItem) => (item.kind === 'note' ? deletedTitle(item.last) : item.entry.folders[0].name);

  return (
    <>
      <div className="settings-backdrop" onMouseDown={onClose} />
      <aside className="settings-panel history-panel" aria-label="Trash">
        <header className="settings-header">
          <h2>{tab === 'trash' ? 'Trash' : 'Archive'}</h2>
          {tab === 'trash' && !!items?.length && (
            <button className="trash-forget trash-empty" onClick={() => setConfirmEmpty(true)}>
              <Icon name="trash" />
              Empty bin
            </button>
          )}
          <button className="square-btn" title="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <nav className="settings-nav trash-tabs">
          <button className={tab === 'trash' ? 'selected' : ''} aria-current={tab === 'trash' ? 'true' : undefined} onClick={() => setTab('trash')}>
            <Icon name="trash" />
            Deleted
          </button>
          <button className={tab === 'archive' ? 'selected' : ''} aria-current={tab === 'archive' ? 'true' : undefined} onClick={() => setTab('archive')}>
            <Icon name="archive" />
            Archive
          </button>
        </nav>
        {tab === 'archive' ? (
          <ArchiveView {...props} />
        ) : (
        <>
        <p className="history-hint">
          Deleted notes and folders stay here, in this browser, until you delete them forever. Restoring puts them back
          where they were (or at the top level if that place is gone).
        </p>
        {items === null ? null : items.length === 0 ? (
          <p className="history-empty">The Trash is empty.</p>
        ) : (
          <div className="history-body">
            <ul className="history-list">
              {items.map((item) => (
                <li key={item.id}>
                  <button className={selected?.id === item.id ? 'selected' : ''} onClick={() => setSelectedId(item.id)}>
                    <span className="history-when bin-name">
                      <Icon name={item.kind === 'folder' ? 'folder' : 'file'} />
                      {nameOf(item)}
                    </span>
                    <span className="history-title">Deleted {when(item.deletedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {selected && (
              <div className="history-detail">
                <div className="history-detail-bar">
                  <button className="trash-forget" onClick={() => setConfirmForget(selected)}>
                    <Icon name="x" />
                    Delete forever
                  </button>
                  <button className="history-restore" onClick={() => restore(selected)}>
                    <Icon name="undo" />
                    {selected.kind === 'folder' ? 'Restore folder' : 'Restore note'}
                  </button>
                </div>
                {selected.kind === 'note' ? (
                  selected.last.sealed ? (
                    <p className="history-empty">This note is from a locked folder and is still encrypted. Restore it, then open it with the folder's PIN.</p>
                  ) : selected.last.noteType === 'sketch' ? (
                    <div className="history-preview history-sketch" dangerouslySetInnerHTML={{ __html: sketchSvg(parseSketch(selected.last.content)) }} />
                  ) : selected.last.noteType ? (
                    <pre className="history-preview history-raw">{selected.last.content}</pre>
                  ) : (
                    <div className="history-preview markdown-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(selected.last.content) }} />
                  )
                ) : (
                  <FolderContents item={selected} />
                )}
              </div>
            )}
          </div>
        )}
        </>
        )}
      </aside>
      {confirmForget && (
        <ConfirmDialog
          message={`Delete "${nameOf(confirmForget)}" forever?`}
          detail={
            confirmForget.kind === 'folder'
              ? "The folder, its subfolders and its notes' content and history are removed from this browser. This can't be undone."
              : "Its content and version history are removed from this browser. This can't be undone."
          }
          confirmLabel="Delete forever"
          onConfirm={() => void forget(confirmForget)}
          onCancel={() => setConfirmForget(null)}
        />
      )}
      {confirmEmpty && items && (
        <ConfirmDialog
          message={`Empty the Trash?`}
          detail={`All ${items.length} item${items.length === 1 ? '' : 's'} and their version history are removed from this browser. This can't be undone.`}
          confirmLabel="Empty bin"
          onConfirm={() => void emptyBin()}
          onCancel={() => setConfirmEmpty(false)}
        />
      )}
    </>
  );
}

/** Archived notes and folders: out of the notes list, but not deleted. */
function ArchiveView({ notes, folders, lockState, onUnarchive, onDeleteArchived }: TrashPanelProps) {
  const items = [
    ...folders.filter((f) => f.parentId === ARCHIVE_ID).map((f) => ({ ref: { type: 'folder', id: f.id } as ItemRef, name: f.name, at: f.archivedAt ?? 0 })),
    ...notes.filter((n) => n.folderId === ARCHIVE_ID).map((n) => ({ ref: { type: 'note', id: n.id } as ItemRef, name: n.sealed && !n.open ? 'Locked note' : noteTitle(n), at: n.archivedAt ?? 0 })),
  ].sort((a, b) => b.at - a.at);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find((i) => i.ref.id === selectedId) ?? items[0] ?? null;
  const note = selected?.ref.type === 'note' ? notes.find((n) => n.id === selected.ref.id) : undefined;

  return (
    <>
      <p className="history-hint">
        Archived notes and folders are kept out of the notes list, here and on your other devices. Put one back to return it
        to where it was.
      </p>
      {items.length === 0 ? (
        <p className="history-empty">Nothing is archived.</p>
      ) : (
        <div className="history-body">
          <ul className="history-list">
            {items.map((item) => (
              <li key={item.ref.id}>
                <button className={selected?.ref.id === item.ref.id ? 'selected' : ''} onClick={() => setSelectedId(item.ref.id)}>
                  <span className="history-when bin-name">
                    <Icon name={item.ref.type === 'folder' ? (lockState(item.ref.id) === 'none' ? 'folder' : 'lock') : 'file'} />
                    {item.name}
                  </span>
                  <span className="history-title">{item.at ? `Archived ${when(item.at)}` : 'Archived'}</span>
                </button>
              </li>
            ))}
          </ul>
          {selected && (
            <div className="history-detail">
              <div className="history-detail-bar">
                <button className="trash-forget" onClick={() => onDeleteArchived(selected.ref)}>
                  <Icon name="trash" />
                  Delete
                </button>
                <button className="history-restore" onClick={() => onUnarchive(selected.ref)}>
                  <Icon name="undo" />
                  Put back
                </button>
              </div>
              {note ? (
                note.sealed && !note.open ? (
                  <p className="history-empty">This note is from a locked folder. Put it back, then open it with the folder's PIN.</p>
                ) : note.type === 'sketch' ? (
                  <div className="history-preview history-sketch" dangerouslySetInnerHTML={{ __html: sketchSvg(parseSketch(note.content)) }} />
                ) : note.type && note.type !== 'markdown' ? (
                  <pre className="history-preview history-raw">{note.content}</pre>
                ) : (
                  <div className="history-preview markdown-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(note.content) }} />
                )
              ) : lockState(selected.ref.id) === 'locked' ? (
                <p className="history-empty">This folder is locked. Put it back to open it with its PIN.</p>
              ) : (
                <LiveFolderContents folderId={selected.ref.id} folders={folders} notes={notes} />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** What an archived folder holds, as an indented tree. */
function LiveFolderContents({ folderId, folders, notes }: { folderId: string; folders: Folder[]; notes: Note[] }) {
  const rows: { depth: number; label: string; folder: boolean; key: string }[] = [];
  const walk = (parent: string, depth: number) => {
    for (const f of folders.filter((f) => f.parentId === parent)) {
      rows.push({ depth, label: f.name, folder: true, key: f.id });
      walk(f.id, depth + 1);
    }
    for (const n of notes.filter((n) => n.folderId === parent)) rows.push({ depth, label: n.sealed && !n.open ? 'Locked note' : noteTitle(n), folder: false, key: n.id });
  };
  walk(folderId, 0);
  return (
    <div className="bin-contents">
      {rows.length === 0 ? (
        <p className="history-empty">This folder is empty.</p>
      ) : (
        rows.map((r) => (
          <div key={r.key} className="bin-row" style={{ paddingLeft: 12 + r.depth * 16 }}>
            <Icon name={r.folder ? 'folder' : 'file'} />
            {r.label}
          </div>
        ))
      )}
    </div>
  );
}

/** What a deleted folder held, as an indented tree. */
function FolderContents({ item }: { item: DeletedFolder }) {
  const { folders } = item.entry;
  const rows: { depth: number; folder?: string; note?: string; key: string }[] = [];
  const walk = (folderId: string, depth: number) => {
    for (const f of folders.filter((f) => f.parentId === folderId)) {
      rows.push({ depth, folder: f.name, key: f.id });
      walk(f.id, depth + 1);
    }
    for (const n of item.notes.filter((n) => n.last.deletedFrom?.folderId === folderId)) {
      rows.push({ depth, note: deletedTitle(n.last), key: n.id });
    }
  };
  walk(folders[0].id, 0);
  return (
    <div className="bin-contents">
      {rows.length === 0 ? (
        <p className="history-empty">This folder was empty.</p>
      ) : (
        rows.map((r) => (
          <div key={r.key} className="bin-row" style={{ paddingLeft: 12 + r.depth * 16 }}>
            <Icon name={r.folder ? 'folder' : 'file'} />
            {r.folder ?? r.note}
          </div>
        ))
      )}
    </div>
  );
}
