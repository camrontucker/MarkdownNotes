import { useState } from 'react';
import { getAncestorIds } from '../folderTree';
import type { Folder, Note } from '../types';

type DragPayload = { type: 'note' | 'folder'; id: string };

interface SidebarProps {
  notes: Note[];
  folders: Folder[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: (folderId: string | null) => void;
  onDelete: (id: string) => void;
  onMoveNote: (noteId: string, folderId: string | null) => void;
  onMoveFolder: (folderId: string, targetFolderId: string | null) => void;
  onNewFolder: (parentId: string | null) => string;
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

function initialFor(note: Note): string {
  const t = titleFor(note).trim();
  return t.charAt(0).toUpperCase();
}

function readPayload(e: React.DragEvent): DragPayload | null {
  try {
    const raw = e.dataTransfer.getData('application/json');
    if (!raw) return null;
    return JSON.parse(raw) as DragPayload;
  } catch {
    return null;
  }
}

export function Sidebar({
  notes,
  folders,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onMoveNote,
  onMoveFolder,
  onNewFolder,
  onRenameFolder,
  onDeleteFolder,
  collapsed,
  onToggleCollapsed,
}: SidebarProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const activeAncestorFolderIds = (() => {
    const ids = new Set<string>();
    const activeFolderId = notes.find((n) => n.id === activeId)?.folderId ?? null;
    if (activeFolderId) {
      ids.add(activeFolderId);
      for (const id of getAncestorIds(folders, activeFolderId)) ids.add(id);
    }
    return ids;
  })();

  function flattenTree(): { type: 'folder' | 'note'; id: string; depth: number }[] {
    const result: { type: 'folder' | 'note'; id: string; depth: number }[] = [];
    function walk(parentId: string | null, depth: number) {
      const childFolders = folders
        .filter((f) => f.parentId === parentId)
        .sort((a, b) => a.name.localeCompare(b.name));
      const childNotes = notes
        .filter((n) => (n.folderId ?? null) === parentId)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      for (const f of childFolders) {
        result.push({ type: 'folder', id: f.id, depth });
        walk(f.id, depth + 1);
      }
      for (const n of childNotes) {
        result.push({ type: 'note', id: n.id, depth });
      }
    }
    walk(null, 0);
    return result;
  }

  if (collapsed) {
    const folderById = new Map(folders.map((f) => [f.id, f]));
    const noteById = new Map(notes.map((n) => [n.id, n]));
    return (
      <div className="sidebar collapsed">
        <button className="collapse-toggle-btn" onClick={onToggleCollapsed} title="Expand sidebar">
          »
        </button>
        <button className="new-note-btn collapsed-new-btn" onClick={() => onNew(null)} title="New note">
          +
        </button>
        <div className="collapsed-item-list">
          {flattenTree().map((item) => {
            if (item.type === 'folder') {
              const folder = folderById.get(item.id);
              if (!folder) return null;
              return (
                <button
                  key={item.id}
                  className="collapsed-icon-btn item-icon folder-icon"
                  title={folder.name}
                  onClick={() => {
                    setExpanded((prev) => ({ ...prev, [item.id]: true }));
                    onToggleCollapsed();
                  }}
                >
                  {activeAncestorFolderIds.has(item.id) ? '📂' : '📁'}
                </button>
              );
            }
            const note = noteById.get(item.id);
            if (!note) return null;
            return (
              <button
                key={item.id}
                className={`collapsed-icon-btn item-icon note-icon ${note.id === activeId ? 'active' : ''}`}
                title={titleFor(note)}
                onClick={() => onSelect(note.id)}
              >
                {initialFor(note)}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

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

  function handleDropOn(targetFolderId: string | null, e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDragOverId(null);
    const payload = readPayload(e);
    if (!payload) return;
    if (payload.type === 'note') onMoveNote(payload.id, targetFolderId);
    else if (payload.id !== targetFolderId) onMoveFolder(payload.id, targetFolderId);
  }

  function renderNote(note: Note, depth: number) {
    return (
      <div
        key={note.id}
        className={`note-item ${note.id === activeId ? 'active' : ''}`}
        style={{ paddingLeft: 12 + depth * 18 }}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/json', JSON.stringify({ type: 'note', id: note.id }));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onClick={() => onSelect(note.id)}
      >
        <span className={`item-icon note-icon ${note.id === activeId ? 'active' : ''}`}>
          {initialFor(note)}
        </span>
        <div className="note-item-text">
          <div className="note-item-title">{titleFor(note)}</div>
          <div className="note-item-preview">{previewFor(note)}</div>
        </div>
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

  function renderFolder(folder: Folder, depth: number): React.ReactNode {
    const isOpen = expanded[folder.id] ?? true;
    const childFolders = folders
      .filter((f) => f.parentId === folder.id)
      .sort((a, b) => a.name.localeCompare(b.name));
    const childNotes = notes
      .filter((n) => n.folderId === folder.id)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const isEmpty = isOpen && childFolders.length === 0 && childNotes.length === 0;

    return (
      <div key={folder.id} className="folder-group">
        <div
          className={`folder-header ${dragOverId === folder.id ? 'drag-over' : ''}`}
          style={{ paddingLeft: 10 + depth * 18 }}
          onClick={() => toggleFolder(folder.id)}
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData('application/json', JSON.stringify({ type: 'folder', id: folder.id }));
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverId(folder.id);
          }}
          onDragLeave={() => setDragOverId((cur) => (cur === folder.id ? null : cur))}
          onDrop={(e) => handleDropOn(folder.id, e)}
        >
          <span className="folder-disclosure">{isOpen ? '▾' : '▸'}</span>
          <span className="item-icon folder-icon">
            {activeAncestorFolderIds.has(folder.id) ? '📂' : '📁'}
          </span>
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
              title="New subfolder"
              onClick={(e) => {
                e.stopPropagation();
                const id = onNewFolder(folder.id);
                setExpanded((prev) => ({ ...prev, [folder.id]: true, [id]: true }));
                setRenamingId(id);
                setRenameValue('New Folder');
              }}
            >
              🗀
            </button>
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
        {isOpen && (
          <>
            {childFolders.map((f) => renderFolder(f, depth + 1))}
            {childNotes.map((n) => renderNote(n, depth + 1))}
          </>
        )}
        {isEmpty && (
          <div className="empty-state folder-empty" style={{ paddingLeft: 16 + (depth + 1) * 18 }}>
            Empty
          </div>
        )}
      </div>
    );
  }

  const rootFolders = folders.filter((f) => f.parentId === null).sort((a, b) => a.name.localeCompare(b.name));
  const rootNotes = notes.filter((n) => !n.folderId).sort((a, b) => b.updatedAt - a.updatedAt);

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
              const id = onNewFolder(null);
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
      <div
        className={`note-list ${dragOverId === 'root' ? 'drag-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverId('root');
        }}
        onDragLeave={() => setDragOverId((cur) => (cur === 'root' ? null : cur))}
        onDrop={(e) => handleDropOn(null, e)}
      >
        {rootFolders.length === 0 && rootNotes.length === 0 && (
          <div className="empty-state">No notes yet</div>
        )}
        {rootFolders.map((f) => renderFolder(f, 0))}
        {rootNotes.map((n) => renderNote(n, 0))}
      </div>
    </div>
  );
}
