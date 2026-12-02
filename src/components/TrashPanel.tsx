import { useEffect, useState } from 'react';
import { deleteHistory, listVersions, type Version } from '../history/versionStore';
import { renderMarkdown } from '../markdownRender';
import { titleOf } from '../noteText';
import type { Note, Tombstones } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';

interface DeletedNote {
  id: string;
  deletedAt: number;
  /** The note's last content. */
  last: Version;
  /** When the note was first recorded, for its createdAt on restore. */
  firstAt: number;
}

interface TrashPanelProps {
  deleted: Tombstones;
  notes: Note[];
  onRestore: (note: { id: string; content: string; folderId: string | null; createdAt: number }) => void;
  onClose: () => void;
}

const when = (at: number) =>
  new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Notes deleted here or on another synced device whose content this browser kept. */
export function TrashPanel({ deleted, notes, onRestore, onClose }: TrashPanelProps) {
  const [items, setItems] = useState<DeletedNote[] | null>(null);
  const [selected, setSelected] = useState<DeletedNote | null>(null);
  const [confirmForget, setConfirmForget] = useState<DeletedNote | null>(null);

  useEffect(() => {
    let live = true;
    const present = new Set(notes.map((n) => n.id));
    const ids = Object.keys(deleted).filter((id) => !present.has(id));
    void Promise.all(
      ids.map(async (id): Promise<DeletedNote | null> => {
        const versions = await listVersions(id).catch(() => []);
        // Folders also leave tombstones; they have no versions and are skipped.
        if (versions.length === 0) return null;
        return { id, deletedAt: deleted[id], last: versions[0], firstAt: versions[versions.length - 1].at };
      })
    ).then((found) => {
      if (!live) return;
      const list = found.filter((d): d is DeletedNote => d !== null).sort((a, b) => b.deletedAt - a.deletedAt);
      setItems(list);
      setSelected((s) => list.find((d) => d.id === s?.id) ?? list[0] ?? null);
    });
    return () => {
      live = false;
    };
  }, [deleted, notes]);

  useEffect(() => {
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && !confirmForget && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose, confirmForget]);

  function restore(item: DeletedNote) {
    onRestore({ id: item.id, content: item.last.content, folderId: item.last.deletedFrom?.folderId ?? null, createdAt: item.firstAt });
  }

  async function forget(item: DeletedNote) {
    await deleteHistory(item.id);
    setItems((list) => list?.filter((d) => d.id !== item.id) ?? null);
    setSelected((s) => (s?.id === item.id ? null : s));
    setConfirmForget(null);
  }

  return (
    <>
      <div className="settings-backdrop" onMouseDown={onClose} />
      <aside className="settings-panel history-panel" aria-label="Recently deleted">
        <header className="settings-header">
          <h2>Recently deleted</h2>
          <button className="square-btn" title="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <p className="history-hint">
          Deleted notes stay here, in this browser, until you delete them forever. Restoring brings a note back to its
          folder (or the top level if that folder is gone), with its version history.
        </p>
        {items === null ? null : items.length === 0 ? (
          <p className="history-empty">No deleted notes.</p>
        ) : (
          <div className="history-body">
            <ul className="history-list">
              {items.map((item) => (
                <li key={item.id}>
                  <button className={selected?.id === item.id ? 'selected' : ''} onClick={() => setSelected(item)}>
                    <span className="history-when">{titleOf(item.last.content)}</span>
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
                    Restore note
                  </button>
                </div>
                <div className="history-preview markdown-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(selected.last.content) }} />
              </div>
            )}
          </div>
        )}
      </aside>
      {confirmForget && (
        <ConfirmDialog
          message={`Delete "${titleOf(confirmForget.last.content)}" forever?`}
          detail="Its content and version history are removed from this browser. This can't be undone."
          confirmLabel="Delete forever"
          onConfirm={() => void forget(confirmForget)}
          onCancel={() => setConfirmForget(null)}
        />
      )}
    </>
  );
}
