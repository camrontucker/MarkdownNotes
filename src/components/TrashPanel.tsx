import { useEffect, useState, type ReactNode } from 'react';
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
  /** Which tab shows (it's in the address: #trash or #archive). */
  tab: 'trash' | 'archive';
  onTab: (tab: 'trash' | 'archive') => void;
  deleted: Tombstones;
  notes: Note[];
  folders: Folder[];
  binFolders: BinnedFolder[];
  lockState: (folderId: string) => 'none' | 'locked' | 'open';
  onUnarchive: (items: ItemRef[]) => void;
  /** Moves archived items to the Trash. */
  onDeleteArchived: (items: ItemRef[]) => void;
  /** Restores deleted notes, and deleted folders with the notes deleted along with them. */
  onRestore: (notes: RestoredNote[], folders: { entry: BinnedFolder; notes: RestoredNote[] }[]) => void;
  onForgetFolders: (entries: BinnedFolder[]) => void;
  onClose: () => void;
}

/**
 * A list of items to preview one at a time and tick several of, for acting on them together.
 * `checked` holds ticked ids; the actions apply to those, or to the previewed item when none are ticked.
 */
function PickList<T>({
  items,
  idOf,
  label,
  previewId,
  onPreview,
  checked,
  onChecked,
  children,
}: {
  items: T[];
  idOf: (item: T) => string;
  label: string;
  previewId: string | null;
  onPreview: (id: string) => void;
  checked: Set<string>;
  onChecked: (ids: Set<string>) => void;
  children: (item: T) => ReactNode;
}) {
  const ticked = items.filter((i) => checked.has(idOf(i))).length;
  const all = ticked > 0 && ticked === items.length;
  const toggle = (id: string) => {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    onChecked(next);
  };
  return (
    <div className="history-list pick-list">
      <label className="pick-all">
        <input
          type="checkbox"
          checked={all}
          ref={(box) => {
            if (box) box.indeterminate = ticked > 0 && !all;
          }}
          onChange={() => onChecked(all ? new Set() : new Set(items.map(idOf)))}
          aria-label={`Select all ${label}`}
        />
        {ticked ? `${ticked} selected` : 'Select all'}
      </label>
      <ul>
        {items.map((item) => {
          const id = idOf(item);
          return (
            <li key={id} className={[checked.has(id) && 'checked', previewId === id && 'selected'].filter(Boolean).join(' ')}>
              <input type="checkbox" className="pick-box" checked={checked.has(id)} onChange={() => toggle(id)} aria-label="Select" />
              <button aria-current={previewId === id ? 'true' : undefined} onClick={() => onPreview(id)}>
                {children(item)}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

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
  const { tab, onTab, deleted, notes, binFolders, onRestore, onForgetFolders, onClose } = props;
  const [items, setItems] = useState<BinItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmForget, setConfirmForget] = useState<BinItem[] | null>(null);
  const [confirmArchiveDelete, setConfirmArchiveDelete] = useState(false);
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
    const dialogOpen = !!confirmForget || confirmEmpty || confirmArchiveDelete;
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && !dialogOpen && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose, confirmForget, confirmEmpty, confirmArchiveDelete]);

  const selected = items?.find((d) => d.id === selectedId) ?? null;
  const ticked = items?.filter((d) => checked.has(d.id)) ?? [];
  /** What the buttons act on: the ticked items, or the one being previewed. */
  const targets = ticked.length ? ticked : selected ? [selected] : [];

  function switchTab(next: 'trash' | 'archive') {
    onTab(next);
    setChecked(new Set());
  }

  function restore(list: BinItem[]) {
    const loose = list.filter((d): d is DeletedNote => d.kind === 'note').map(asRestored);
    const folders = list.filter((d): d is DeletedFolder => d.kind === 'folder').map((d) => ({ entry: d.entry, notes: d.notes.map(asRestored) }));
    onRestore(loose, folders);
  }

  /** Deletes items forever: their version history, and the folders' Trash entries. */
  async function forget(list: BinItem[]) {
    await Promise.all(list.flatMap((item) => (item.kind === 'note' ? [item.id] : item.notes.map((n) => n.id))).map((id) => deleteHistory(id)));
    const entries = list.filter((d): d is DeletedFolder => d.kind === 'folder').map((d) => d.entry);
    if (entries.length) onForgetFolders(entries);
    const gone = new Set(list.map((d) => d.id));
    setItems((all) => all?.filter((d) => !gone.has(d.id)) ?? null);
    setChecked(new Set());
    setConfirmForget(null);
  }

  /** Deletes everything in the bin forever. */
  async function emptyBin() {
    await forget(items ?? []);
    setConfirmEmpty(false);
  }

  const nameOf = (item: BinItem) => (item.kind === 'note' ? deletedTitle(item.last) : item.entry.folders[0].name);
  const forgetFolders = confirmForget?.filter((d) => d.kind === 'folder').length ?? 0;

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
          <button className={tab === 'trash' ? 'selected' : ''} aria-current={tab === 'trash' ? 'true' : undefined} onClick={() => switchTab('trash')}>
            <Icon name="trash" />
            Deleted
          </button>
          <button className={tab === 'archive' ? 'selected' : ''} aria-current={tab === 'archive' ? 'true' : undefined} onClick={() => switchTab('archive')}>
            <Icon name="archive" />
            Archive
          </button>
        </nav>
        {tab === 'archive' ? (
          <ArchiveView
            {...props}
            checked={checked}
            onChecked={setChecked}
            confirmDelete={confirmArchiveDelete}
            onConfirmDelete={setConfirmArchiveDelete}
          />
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
            <PickList items={items} idOf={(d) => d.id} label="deleted items" previewId={selected?.id ?? null} onPreview={setSelectedId} checked={checked} onChecked={setChecked}>
              {(item) => (
                <>
                  <span className="history-when bin-name">
                    <Icon name={item.kind === 'folder' ? 'folder' : 'file'} />
                    {nameOf(item)}
                  </span>
                  <span className="history-title">Deleted {when(item.deletedAt)}</span>
                </>
              )}
            </PickList>
            {selected && (
              <div className="history-detail">
                <div className="history-detail-bar">
                  <button className="trash-forget" onClick={() => setConfirmForget(targets)}>
                    <Icon name="x" />
                    {ticked.length > 1 ? `Delete ${ticked.length} forever` : 'Delete forever'}
                  </button>
                  <button className="history-restore" onClick={() => restore(targets)}>
                    <Icon name="undo" />
                    {ticked.length > 1 ? `Restore ${ticked.length}` : targets[0].kind === 'folder' ? 'Restore folder' : 'Restore note'}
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
          message={
            confirmForget.length === 1
              ? `Delete "${nameOf(confirmForget[0])}" forever?`
              : `Delete ${[plural(confirmForget.length - forgetFolders, 'note'), plural(forgetFolders, 'folder')].filter((s) => !s.startsWith('0 ')).join(' and ')} forever?`
          }
          detail={
            forgetFolders
              ? `${confirmForget.length === 1 ? 'The folder' : 'They'}, with any subfolders and the content and history of the notes inside, are removed from this browser. This can't be undone.`
              : `${confirmForget.length === 1 ? 'Its' : 'Their'} content and version history are removed from this browser. This can't be undone.`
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
function ArchiveView({
  notes,
  folders,
  lockState,
  onUnarchive,
  onDeleteArchived,
  checked,
  onChecked,
  confirmDelete,
  onConfirmDelete,
}: TrashPanelProps & { checked: Set<string>; onChecked: (ids: Set<string>) => void; confirmDelete: boolean; onConfirmDelete: (open: boolean) => void }) {
  const items = [
    ...folders.filter((f) => f.parentId === ARCHIVE_ID).map((f) => ({ ref: { type: 'folder', id: f.id } as ItemRef, name: f.name, at: f.archivedAt ?? 0 })),
    ...notes.filter((n) => n.folderId === ARCHIVE_ID).map((n) => ({ ref: { type: 'note', id: n.id } as ItemRef, name: n.sealed && !n.open ? 'Locked note' : noteTitle(n), at: n.archivedAt ?? 0 })),
  ].sort((a, b) => b.at - a.at);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find((i) => i.ref.id === selectedId) ?? items[0] ?? null;
  const note = selected?.ref.type === 'note' ? notes.find((n) => n.id === selected.ref.id) : undefined;
  const ticked = items.filter((i) => checked.has(i.ref.id));
  const targets = (ticked.length ? ticked : selected ? [selected] : []).map((i) => i.ref);
  const tickedFolders = ticked.filter((i) => i.ref.type === 'folder').length;
  const done = () => onChecked(new Set());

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
          <PickList items={items} idOf={(i) => i.ref.id} label="archived items" previewId={selected?.ref.id ?? null} onPreview={setSelectedId} checked={checked} onChecked={onChecked}>
            {(item) => (
              <>
                <span className="history-when bin-name">
                  <Icon name={item.ref.type === 'folder' ? (lockState(item.ref.id) === 'none' ? 'folder' : 'lock') : 'file'} />
                  {item.name}
                </span>
                <span className="history-title">{item.at ? `Archived ${when(item.at)}` : 'Archived'}</span>
              </>
            )}
          </PickList>
          {selected && (
            <div className="history-detail">
              <div className="history-detail-bar">
                <button
                  className="trash-forget"
                  onClick={() => {
                    if (targets.length > 1) onConfirmDelete(true);
                    else onDeleteArchived(targets);
                  }}
                >
                  <Icon name="trash" />
                  {ticked.length > 1 ? `Delete ${ticked.length}` : 'Delete'}
                </button>
                <button
                  className="history-restore"
                  onClick={() => {
                    onUnarchive(targets);
                    done();
                  }}
                >
                  <Icon name="undo" />
                  {ticked.length > 1 ? `Put back ${ticked.length}` : 'Put back'}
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
      {confirmDelete && (
        <ConfirmDialog
          message={`Delete ${[plural(ticked.length - tickedFolders, 'note'), plural(tickedFolders, 'folder')].filter((s) => !s.startsWith('0 ')).join(' and ')}?`}
          detail={`They move to the Trash${tickedFolders ? ', each folder with everything in it' : ''}. You can restore them from there.`}
          confirmLabel="Delete"
          onConfirm={() => {
            onDeleteArchived(targets);
            onConfirmDelete(false);
            done();
          }}
          onCancel={() => onConfirmDelete(false)}
        />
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
