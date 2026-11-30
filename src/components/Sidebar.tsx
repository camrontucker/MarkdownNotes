import { useEffect, useState } from 'react';
import { getAncestorIds, wouldCreateCycle } from '../folderTree';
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
  onRenameNote: (id: string, title: string) => void;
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
  onRenameNote,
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
  const [renamingNoteId, setRenamingNoteId] = useState<string | null>(null);
  const [renameNoteValue, setRenameNoteValue] = useState('');
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [contextMenu, setContextMenu] = useState<
    { x: number; y: number; type: 'folder' | 'note'; id: string } | null
  >(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', closeOnEscape);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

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

  function currentParentOf(item: DragPayload): string | null {
    if (item.type === 'note') return notes.find((n) => n.id === item.id)?.folderId ?? null;
    return folders.find((f) => f.id === item.id)?.parentId ?? null;
  }

  function isValidTarget(targetFolderId: string | null): boolean {
    if (!dragging || dragging.type === 'note') return true;
    return !wouldCreateCycle(folders, dragging.id, targetFolderId);
  }

  function startDrag(e: React.DragEvent, item: DragPayload, label: string) {
    e.stopPropagation();
    e.dataTransfer.setData('application/json', JSON.stringify(item));
    e.dataTransfer.effectAllowed = 'move';
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = label;
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 12, 12);
    setTimeout(() => ghost.remove(), 0);
    setDragging(item);
  }

  function endDrag() {
    setDragging(null);
    setDragOverId(null);
  }

  function handleDragOverTarget(e: React.DragEvent, targetFolderId: string | null) {
    e.stopPropagation();
    const valid = isValidTarget(targetFolderId);
    if (valid) e.preventDefault();
    e.dataTransfer.dropEffect = valid ? 'move' : 'none';
    const key = targetFolderId ?? 'root';
    if (dragOverId !== key) setDragOverId(key);
  }

  function handleDropOn(targetFolderId: string | null, e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    const payload = readPayload(e);
    endDrag();
    if (!payload) return;
    if (payload.type === 'note') onMoveNote(payload.id, targetFolderId);
    else if (!wouldCreateCycle(folders, payload.id, targetFolderId)) onMoveFolder(payload.id, targetFolderId);
  }

  function startRenameNote(note: Note) {
    setRenamingNoteId(note.id);
    setRenameNoteValue(titleFor(note));
  }

  function commitRenameNote() {
    if (renamingNoteId && renameNoteValue.trim()) {
      onRenameNote(renamingNoteId, renameNoteValue.trim());
    }
    setRenamingNoteId(null);
  }

  function renderNote(note: Note, depth: number) {
    const isRenaming = renamingNoteId === note.id;
    return (
      <div
        key={note.id}
        className={`note-item ${note.id === activeId ? 'active' : ''} ${
          dragging?.id === note.id ? 'dragging' : ''
        }`}
        style={{ paddingLeft: 12 + depth * 18 }}
        draggable={!isRenaming}
        onDragStart={(e) => startDrag(e, { type: 'note', id: note.id }, titleFor(note))}
        onDragEnd={endDrag}
        onDragOver={(e) => handleDragOverTarget(e, note.folderId ?? null)}
        onDrop={(e) => handleDropOn(note.folderId ?? null, e)}
        onClick={() => !isRenaming && onSelect(note.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu({ x: e.clientX, y: e.clientY, type: 'note', id: note.id });
        }}
      >
        <span className={`item-icon note-icon ${note.id === activeId ? 'active' : ''}`}>
          {initialFor(note)}
        </span>
        {isRenaming ? (
          <input
            className="folder-rename-input"
            autoFocus
            value={renameNoteValue}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameNoteValue(e.target.value)}
            onBlur={commitRenameNote}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRenameNote();
              if (e.key === 'Escape') setRenamingNoteId(null);
            }}
          />
        ) : (
          <div className="note-item-text">
            <div className="note-item-title">{titleFor(note)}</div>
            <div className="note-item-preview">{previewFor(note)}</div>
          </div>
        )}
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
      <div
        key={folder.id}
        className={`folder-group ${
          dragOverId === folder.id ? (isValidTarget(folder.id) ? 'drop-target' : 'drop-invalid') : ''
        }`}
        onDragOver={(e) => handleDragOverTarget(e, folder.id)}
        onDrop={(e) => handleDropOn(folder.id, e)}
      >
        <div
          className={`folder-header ${dragging?.id === folder.id ? 'dragging' : ''}`}
          style={{ paddingLeft: 10 + depth * 18 }}
          onClick={() => toggleFolder(folder.id)}
          draggable={renamingId !== folder.id}
          onDragStart={(e) => startDrag(e, { type: 'folder', id: folder.id }, folder.name)}
          onDragEnd={endDrag}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu({ x: e.clientX, y: e.clientY, type: 'folder', id: folder.id });
          }}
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
        className={`note-list ${dragOverId === 'root' ? 'drop-target' : ''}`}
        onDragOver={(e) => handleDragOverTarget(e, null)}
        onDrop={(e) => handleDropOn(null, e)}
      >
        {rootFolders.length === 0 && rootNotes.length === 0 && (
          <div className="empty-state">No notes yet</div>
        )}
        {rootFolders.map((f) => renderFolder(f, 0))}
        {rootNotes.map((n) => renderNote(n, 0))}
      </div>
      {dragging && (() => {
        const name =
          dragging.type === 'note'
            ? titleFor(notes.find((n) => n.id === dragging.id) ?? ({ title: '' } as Note))
            : folders.find((f) => f.id === dragging.id)?.name ?? '';
        const targetId = dragOverId === 'root' ? null : dragOverId;
        const targetName =
          dragOverId === null ? null : targetId === null ? 'top level' : folders.find((f) => f.id === targetId)?.name;
        let message: string;
        let tone = '';
        if (dragOverId === null) {
          message = `Moving “${name}” — drop on a folder`;
        } else if (!isValidTarget(targetId)) {
          message = `Can’t move “${name}” into itself`;
          tone = 'invalid';
        } else if (currentParentOf(dragging) === targetId) {
          message = `“${name}” is already in ${targetName}`;
          tone = 'noop';
        } else {
          message = `Move “${name}” → ${targetName}`;
          tone = 'valid';
        }
        return <div className={`drag-status ${tone}`}>{message}</div>;
      })()}
      {contextMenu && contextMenu.type === 'folder' && (() => {
        const folder = folders.find((f) => f.id === contextMenu.id);
        if (!folder) return null;
        return (
          <div className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
            <button
              onClick={() => {
                startRename(folder);
                setContextMenu(null);
              }}
            >
              Rename
            </button>
            <button
              onClick={() => {
                const id = onNewFolder(folder.id);
                setExpanded((prev) => ({ ...prev, [folder.id]: true, [id]: true }));
                setRenamingId(id);
                setRenameValue('New Folder');
                setContextMenu(null);
              }}
            >
              New folder
            </button>
            <button
              onClick={() => {
                onNew(folder.id);
                setContextMenu(null);
              }}
            >
              New note
            </button>
            <button
              className="context-menu-danger"
              onClick={() => {
                onDeleteFolder(folder.id);
                setContextMenu(null);
              }}
            >
              Delete folder
            </button>
          </div>
        );
      })()}
      {contextMenu && contextMenu.type === 'note' && (() => {
        const note = notes.find((n) => n.id === contextMenu.id);
        if (!note) return null;
        return (
          <div className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
            <button
              onClick={() => {
                startRenameNote(note);
                setContextMenu(null);
              }}
            >
              Rename
            </button>
            <button
              className="context-menu-danger"
              onClick={() => {
                onDelete(note.id);
                setContextMenu(null);
              }}
            >
              Delete note
            </button>
          </div>
        );
      })()}
    </div>
  );
}
