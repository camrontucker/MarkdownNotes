import { useState } from 'react';
import type { Folder, Note } from '../types';

interface SidebarProps {
  notes: Note[];
  folders: Folder[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: (folderId: string | null) => void;
  onDelete: (id: string) => void;
  onMoveNote: (noteId: string, folderId: string | null) => void;
  onNewFolder: () => string;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

function titleFor(note: Note): string {
  return note.title.trim() || 'Untitled';
}

function previewFor(note: Note): string {
  const firstLine = note.content.split('\n').find((l) => l.trim().length > 0) ?? '';
  return firstLine.replace(/^#+\s*/, '').slice(0, 60);
}

interface NoteRowProps {
  note: Note;
  active: boolean;
  folders: Folder[];
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onMoveNote: (noteId: string, folderId: string | null) => void;
}

function NoteRow({ note, active, folders, onSelect, onDelete, onMoveNote }: NoteRowProps) {
  return (
    <div className={`note-item ${active ? 'active' : ''}`} onClick={() => onSelect(note.id)}>
      <div className="note-item-text">
        <div className="note-item-title">{titleFor(note)}</div>
        <div className="note-item-preview">{previewFor(note)}</div>
      </div>
      <select
        className="move-select"
        title="Move to folder"
        value={note.folderId ?? ''}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onMoveNote(note.id, e.target.value || null)}
      >
        <option value="">No folder</option>
        {folders.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <button
        className="delete-btn"
        title="Delete note"
        onClick={(e) => {
          e.stopPropagation();
          onDelete(note.id);
        }}
      >
        ×
      </button>
    </div>
  );
}

export function Sidebar({
  notes,
  folders,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onMoveNote,
  onNewFolder,
  onRenameFolder,
  onDeleteFolder,
  collapsed,
  onToggleCollapsed,
}: SidebarProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  if (collapsed) {
    return (
      <div className="sidebar collapsed">
        <button className="collapse-toggle-btn" onClick={onToggleCollapsed} title="Expand sidebar">
          »
        </button>
        <button className="new-note-btn collapsed-new-btn" onClick={() => onNew(null)} title="New note">
          +
        </button>
      </div>
    );
  }

  const sortedFolders = [...folders].sort((a, b) => a.name.localeCompare(b.name));
  const rootNotes = notes.filter((n) => !n.folderId).sort((a, b) => b.updatedAt - a.updatedAt);

  function toggleFolder(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function startRename(folder: Folder) {
    setRenamingId(folder.id);
    setRenameValue(folder.name);
  }

  function commitRename() {
    if (renamingId && renameValue.trim()) {
      onRenameFolder(renamingId, renameValue.trim());
    }
    setRenamingId(null);
  }

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <h1>Notes</h1>
        <div className="sidebar-header-actions">
          <button className="new-note-btn" onClick={() => onNew(null)} title="New note">
            +
          </button>
          <button
            className="collapse-toggle-btn"
            onClick={() => {
              const id = onNewFolder();
              setExpanded((prev) => ({ ...prev, [id]: true }));
              setRenamingId(id);
              setRenameValue('New Folder');
            }}
            title="New folder"
          >
            🗀
          </button>
          <button className="collapse-toggle-btn" onClick={onToggleCollapsed} title="Collapse sidebar">
            «
          </button>
        </div>
      </div>
      <div className="note-list">
        {sortedFolders.map((folder) => {
          const folderNotes = notes
            .filter((n) => n.folderId === folder.id)
            .sort((a, b) => b.updatedAt - a.updatedAt);
          const isOpen = expanded[folder.id] ?? true;
          return (
            <div key={folder.id} className="folder-group">
              <div className="folder-header" onClick={() => toggleFolder(folder.id)}>
                <span className="folder-disclosure">{isOpen ? '▾' : '▸'}</span>
                {renamingId === folder.id ? (
                  <input
                    className="folder-rename-input"
                    autoFocus
                    value={renameValue}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                  />
                ) : (
                  <span
                    className="folder-name"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startRename(folder);
                    }}
                  >
                    {folder.name}
                  </span>
                )}
                <span className="folder-actions">
                  <button
                    className="icon-btn"
                    title="New note in folder"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNew(folder.id);
                    }}
                  >
                    +
                  </button>
                  <button
                    className="icon-btn"
                    title="Delete folder"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteFolder(folder.id);
                    }}
                  >
                    ×
                  </button>
                </span>
              </div>
              {isOpen &&
                folderNotes.map((note) => (
                  <NoteRow
                    key={note.id}
                    note={note}
                    active={note.id === activeId}
                    folders={folders}
                    onSelect={onSelect}
                    onDelete={onDelete}
                    onMoveNote={onMoveNote}
                  />
                ))}
              {isOpen && folderNotes.length === 0 && <div className="empty-state folder-empty">No notes</div>}
            </div>
          );
        })}

        {rootNotes.length === 0 && sortedFolders.length === 0 && (
          <div className="empty-state">No notes yet</div>
        )}

        {rootNotes.map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            active={note.id === activeId}
            folders={folders}
            onSelect={onSelect}
            onDelete={onDelete}
            onMoveNote={onMoveNote}
          />
        ))}
      </div>
    </div>
  );
}
