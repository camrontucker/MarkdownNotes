import { useCallback, useState, type ReactNode } from 'react';
import { childrenOf, flattenTree, pathTo, wouldCreateCycle } from '../folderTree';
import { initialOf, previewOf, titleOf } from '../noteText';
import type { Folder, ItemRef, Note } from '../types';
import { CollapsedRail } from './CollapsedRail';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { RenameInput } from './RenameInput';

/** A folder id, or null for the top level. */
type Target = string | null;

interface SidebarProps {
  notes: Note[];
  folders: Folder[];
  activeId: string | null;
  width: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSelect: (id: string) => void;
  onCreateNote: (folderId: Target) => void;
  onCreateFolder: (parentId: Target) => string;
  onRename: (item: ItemRef, name: string) => void;
  onMove: (item: ItemRef, target: Target) => void;
  onDelete: (item: ItemRef) => void;
}

const indent = (depth: number) => ({ paddingLeft: 12 + depth * 18 });

function setDragGhost(e: React.DragEvent, label: string) {
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.textContent = label;
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, 12, 12);
  setTimeout(() => ghost.remove());
}

export function Sidebar({
  notes,
  folders,
  activeId,
  width,
  collapsed,
  onToggleCollapsed,
  onSelect,
  onCreateNote,
  onCreateFolder,
  onRename,
  onMove,
  onDelete,
}: SidebarProps) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [renaming, setRenaming] = useState<ItemRef | null>(null);
  const [menu, setMenu] = useState<{ item: ItemRef; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<ItemRef | null>(null);
  // undefined: the pointer isn't over any drop target.
  const [hover, setHover] = useState<Target | undefined>(undefined);
  const closeMenu = useCallback(() => setMenu(null), []);

  const noteById = new Map(notes.map((n) => [n.id, n]));
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const activeNote = activeId ? noteById.get(activeId) : undefined;
  const openFolderIds = new Set(pathTo(folders, activeNote?.folderId ?? null));

  function nameOf(item: ItemRef): string {
    if (item.type === 'note') return titleOf(noteById.get(item.id)?.content ?? '');
    return folderById.get(item.id)?.name ?? '';
  }

  function parentOf(item: ItemRef): Target {
    const parent = item.type === 'note' ? noteById.get(item.id)?.folderId : folderById.get(item.id)?.parentId;
    return parent ?? null;
  }

  function openFolders(ids: string[]) {
    setClosed((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
  }

  function toggleFolder(id: string) {
    setClosed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function createNoteIn(folderId: Target) {
    onCreateNote(folderId);
    openFolders(pathTo(folders, folderId));
  }

  function createFolderIn(parentId: Target) {
    const id = onCreateFolder(parentId);
    openFolders(pathTo(folders, parentId));
    setRenaming({ type: 'folder', id });
  }

  function actionsFor(item: ItemRef): MenuAction[] {
    const rename = { label: 'Rename', run: () => setRenaming(item) };
    if (item.type === 'note') {
      return [rename, { label: 'Delete note', icon: '×', danger: true, run: () => onDelete(item) }];
    }
    return [
      rename,
      { label: 'New folder', icon: '🗀', run: () => createFolderIn(item.id) },
      { label: 'New note', icon: '+', run: () => createNoteIn(item.id) },
      { label: 'Delete folder', icon: '×', danger: true, run: () => onDelete(item) },
    ];
  }

  function canDrop(target: Target): boolean {
    return dragging?.type !== 'folder' || !wouldCreateCycle(folders, dragging.id, target);
  }

  function endDrag() {
    setDragging(null);
    setHover(undefined);
  }

  /** Drag-source and context-menu handlers shared by every row in the tree. */
  function itemProps(item: ItemRef) {
    return {
      draggable: renaming?.id !== item.id,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', nameOf(item));
        setDragGhost(e, nameOf(item));
        setDragging(item);
      },
      onDragEnd: endDrag,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ item, x: e.clientX, y: e.clientY });
      },
    };
  }

  function dropZone(target: Target) {
    return {
      onDragOver: (e: React.DragEvent) => {
        e.stopPropagation();
        if (canDrop(target)) e.preventDefault();
        setHover(target);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (dragging) onMove(dragging, target);
        endDrag();
      },
    };
  }

  function dropClass(target: Target): string {
    if (!dragging || hover !== target) return '';
    return canDrop(target) ? 'drop-target' : 'drop-invalid';
  }

  function dropStatus(item: ItemRef): { tone: string; message: string } {
    const name = `“${nameOf(item)}”`;
    if (hover === undefined) return { tone: '', message: `Moving ${name} — drop on a folder` };
    if (!canDrop(hover)) return { tone: 'invalid', message: `Can’t move ${name} into itself` };
    const where = hover === null ? 'top level' : folderById.get(hover)?.name;
    if (parentOf(item) === hover) return { tone: 'noop', message: `${name} is already in ${where}` };
    return { tone: 'valid', message: `Move ${name} → ${where}` };
  }

  function renderRenameInput(item: ItemRef) {
    return (
      <RenameInput
        initial={nameOf(item)}
        onCommit={(name) => {
          onRename(item, name);
          setRenaming(null);
        }}
        onCancel={() => setRenaming(null)}
      />
    );
  }

  function renderActions(item: ItemRef) {
    return (
      <span className="row-actions">
        {actionsFor(item)
          .filter((action) => action.icon)
          .map((action) => (
            <button
              key={action.label}
              className={`icon-btn ${action.danger ? 'danger' : ''}`}
              title={action.label}
              onClick={(e) => {
                e.stopPropagation();
                action.run();
              }}
            >
              {action.icon}
            </button>
          ))}
      </span>
    );
  }

  function renderNote(note: Note, depth: number) {
    const item: ItemRef = { type: 'note', id: note.id };
    const active = note.id === activeId;
    return (
      <div
        key={note.id}
        className={`note-item ${active ? 'active' : ''} ${dragging?.id === note.id ? 'dragging' : ''}`}
        style={indent(depth)}
        onClick={() => onSelect(note.id)}
        {...itemProps(item)}
        {...dropZone(note.folderId)}
      >
        <span className={`note-icon ${active ? 'active' : ''}`}>{initialOf(note.content)}</span>
        {renaming?.id === note.id ? (
          renderRenameInput(item)
        ) : (
          <div className="note-item-text">
            <div className="note-item-title">{titleOf(note.content)}</div>
            <div className="note-item-preview">{previewOf(note.content)}</div>
          </div>
        )}
        {renderActions(item)}
      </div>
    );
  }

  function renderFolder(folder: Folder, depth: number) {
    const item: ItemRef = { type: 'folder', id: folder.id };
    const open = !closed.has(folder.id);
    return (
      <div key={folder.id} className={`folder-group ${dropClass(folder.id)}`} {...dropZone(folder.id)}>
        <div
          className={`folder-header ${dragging?.id === folder.id ? 'dragging' : ''}`}
          style={indent(depth)}
          onClick={() => toggleFolder(folder.id)}
          {...itemProps(item)}
        >
          <span className="folder-disclosure">{open ? '▾' : '▸'}</span>
          <span className="folder-icon">{openFolderIds.has(folder.id) ? '📂' : '📁'}</span>
          {renaming?.id === folder.id ? (
            renderRenameInput(item)
          ) : (
            <span
              className="folder-name"
              onDoubleClick={(e) => {
                e.stopPropagation();
                setRenaming(item);
              }}
            >
              {folder.name}
            </span>
          )}
          {renderActions(item)}
        </div>
        {open && renderChildren(folder.id, depth + 1)}
      </div>
    );
  }

  function renderChildren(parentId: Target, depth: number): ReactNode {
    const children = childrenOf(folders, notes, parentId);
    if (children.folders.length + children.notes.length === 0) {
      return (
        <div className="empty-state" style={indent(depth)}>
          {parentId ? 'Empty' : 'No notes yet'}
        </div>
      );
    }
    return (
      <>
        {children.folders.map((f) => renderFolder(f, depth))}
        {children.notes.map((n) => renderNote(n, depth))}
      </>
    );
  }

  if (collapsed) {
    return (
      <CollapsedRail
        entries={flattenTree(folders, notes)}
        activeId={activeId}
        openFolderIds={openFolderIds}
        onExpand={onToggleCollapsed}
        onNewNote={() => onCreateNote(null)}
        onSelectNote={onSelect}
        onOpenFolder={(id) => {
          openFolders(pathTo(folders, id));
          onToggleCollapsed();
        }}
      />
    );
  }

  const status = dragging && dropStatus(dragging);

  return (
    <div className="sidebar" style={{ width }}>
      <div className="sidebar-header">
        <h1>Notes</h1>
        <div className="sidebar-header-actions">
          <button className="new-note-btn" title="New note" onClick={() => createNoteIn(null)}>
            +
          </button>
          <button className="square-btn" title="New folder" onClick={() => createFolderIn(null)}>
            🗀
          </button>
          <button className="square-btn" title="Collapse sidebar" onClick={onToggleCollapsed}>
            «
          </button>
        </div>
      </div>
      <div className={`note-list ${dropClass(null)}`} {...dropZone(null)}>
        {renderChildren(null, 0)}
      </div>
      {status && <div className={`drag-status ${status.tone}`}>{status.message}</div>}
      {menu && <ContextMenu x={menu.x} y={menu.y} actions={actionsFor(menu.item)} onClose={closeMenu} />}
    </div>
  );
}
