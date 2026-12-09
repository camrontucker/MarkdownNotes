import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { searchNotes } from '../noteSearch';
import { childrenOf, flattenTree, pathTo, refOf, wouldCreateCycle } from '../folderTree';
import { NOTE_TYPES, noteTitle } from '../noteText';
import type { Folder, ItemRef, Note, NoteType } from '../types';
import { NoteBadge } from './NoteBadge';
import { CollapsedRail } from './CollapsedRail';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { Icon } from './Icon';
import { RenameInput } from './RenameInput';
import { MOBILE_QUERY, useMediaQuery } from '../useMediaQuery';

/** A folder id, or null for the top level. */
type Target = string | null;

/** A context-menu action; those with an icon also get a row button unless `menuOnly`. */
type RowAction = MenuAction & { menuOnly?: boolean };

/** Where a dragged item would land: in `parent` at `index` (the end when omitted), shown beside a row or on a folder. */
interface Drop {
  parent: Target;
  index?: number;
  beside?: { ref: ItemRef; position: 'before' | 'after' };
}

interface SidebarProps {
  notes: Note[];
  folders: Folder[];
  activeId: string | null;
  width: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** eveal: text to select in the editor, when opening a search result. */
  onSelect: (id: string, reveal?: string) => void;
  onCreateNote: (folderId: Target, type?: NoteType) => void;
  onCreateFolder: (parentId: Target) => string;
  onRename: (item: ItemRef, name: string) => void;
  onMove: (item: ItemRef, target: Target, index?: number) => void;
  onDelete: (item: ItemRef) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  footer?: ReactNode;
  onOpenTrash: () => void;
  /** Copies a note's address (…#note/<id>), which opens it directly. */
  onCopyLink: (noteId: string) => void;
  /** Whether a folder has a PIN lock, and if so whether it's open. */
  lockState: (folderId: string) => 'none' | 'locked' | 'open';
  /** Whether a folder can get a PIN (no folder above or below it has one). */
  canLock: (folderId: string) => boolean;
  /** Whether an item may move into a folder, as far as locks go. */
  canMoveInto: (item: ItemRef, target: Target) => boolean;
  /** `then` runs when a PIN prompt closes, whether the PIN was entered or not. */
  onFolderLock: (folderId: string, action: 'set' | 'unlock' | 'change' | 'lock' | 'remove', then?: () => void) => void;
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
  onExport,
  onImport,
  footer,
  onOpenTrash,
  onCopyLink,
  lockState,
  canLock,
  canMoveInto,
  onFolderLock,
}: SidebarProps) {
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [notesMenu, setNotesMenu] = useState<{ x: number; y: number } | null>(null);
  const [kindsMenu, setKindsMenu] = useState<{ x: number; y: number } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchNotes(query, notes, folders), [query, notes, folders]);

  // Ctrl/Cmd+Shift+F jumps to search from anywhere.
  useEffect(() => {
    const focusSearch = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [renaming, setRenaming] = useState<ItemRef | null>(null);
  const [menu, setMenu] = useState<{ item: ItemRef; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<ItemRef | null>(null);
  // undefined: the pointer isn't over any drop target.
  const [hover, setHover] = useState<Drop | undefined>(undefined);
  const closeMenu = useCallback(() => setMenu(null), []);

  const noteById = new Map(notes.map((n) => [n.id, n]));
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const openFolderIds = new Set(folders.filter((f) => !closed.has(f.id)).map((f) => f.id));

  function nameOf(item: ItemRef): string {
    if (item.type === 'note') {
      const note = noteById.get(item.id);
      return note ? noteTitle(note) : '';
    }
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

  function createNoteIn(folderId: Target, type?: NoteType) {
    onCreateNote(folderId, type);
    openFolders(pathTo(folders, folderId));
  }

  /** Menu items for creating the other kinds of note (the + buttons make Markdown notes). */
  const otherKinds = (folderId: Target) =>
    NOTE_TYPES.filter((t) => t.id !== 'markdown').map((t) => ({
      label: `New ${/^[A-Z]+$/.test(t.label) ? t.label : t.label.toLowerCase()} note`,
      icon: <Icon name={t.icon} />,
      menuOnly: true,
      run: () => createNoteIn(folderId, t.id),
    }));

  function createFolderIn(parentId: Target, locked = false) {
    const id = onCreateFolder(parentId);
    openFolders(pathTo(folders, parentId));
    // A locked one asks for its PIN first, then gets its name (a cancelled PIN leaves a plain folder).
    if (locked) onFolderLock(id, 'set', () => setRenaming({ type: 'folder', id }));
    else setRenaming({ type: 'folder', id });
  }

  function actionsFor(item: ItemRef): RowAction[] {
    const rename = { label: 'Rename', icon: <Icon name="pencil" />, menuOnly: true, run: () => setRenaming(item) };
    if (item.type === 'note') {
      return [
        rename,
        { label: 'Copy link', icon: <Icon name="link" />, menuOnly: true, run: () => onCopyLink(item.id) },
        { label: 'Delete note', icon: '×', danger: true, run: () => onDelete(item) },
      ];
    }
    const lock = lockState(item.id);
    if (lock === 'locked') {
      return [
        { label: 'Unlock…', icon: <Icon name="unlock" />, menuOnly: true, run: () => onFolderLock(item.id, 'unlock') },
        rename,
        // Its notes go along still encrypted (to the Trash or the Archive), so it needn't be unlocked first.
        { label: 'Delete or archive…', icon: '×', danger: true, menuOnly: true, divider: true, run: () => onDelete(item) },
      ];
    }
    const lockActions: RowAction[] =
      lock === 'open'
        ? [
            { label: 'Lock now', icon: <Icon name="lock" />, menuOnly: true, divider: true, run: () => onFolderLock(item.id, 'lock') },
            { label: 'Change PIN…', icon: <Icon name="pencil" />, menuOnly: true, run: () => onFolderLock(item.id, 'change') },
            { label: 'Remove PIN', icon: <Icon name="unlock" />, menuOnly: true, run: () => onFolderLock(item.id, 'remove') },
          ]
        : canLock(item.id)
          ? [{ label: 'Lock with PIN…', icon: <Icon name="lock" />, menuOnly: true, divider: true, run: () => onFolderLock(item.id, 'set') }]
          : [];
    return [
      rename,
      { label: 'New folder', icon: <Icon name="folder" />, run: () => createFolderIn(item.id) },
      { label: 'New note', icon: '+', run: () => createNoteIn(item.id) },
      ...otherKinds(item.id),
      ...lockActions,
      { label: 'Delete folder', icon: '×', danger: true, divider: lockActions.length > 0, run: () => onDelete(item) },
    ];
  }

  function canDrop(target: Target): boolean {
    if (!dragging) return false;
    return (dragging.type !== 'folder' || !wouldCreateCycle(folders, dragging.id, target)) && canMoveInto(dragging, target);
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

  function dropHandlers(dropAt: (e: React.DragEvent) => Drop) {
    return {
      onDragOver: (e: React.DragEvent) => {
        e.stopPropagation();
        const drop = dropAt(e);
        if (canDrop(drop.parent)) e.preventDefault();
        setHover(drop);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const drop = dropAt(e);
        if (dragging && canDrop(drop.parent)) onMove(dragging, drop.parent, drop.index);
        endDrag();
      },
    };
  }

  /** Dropping on empty space in a folder (or the list) moves the item to its end. */
  const dropZone = (target: Target) => dropHandlers(() => ({ parent: target }));

  /**
   * Dropping on a row places the item above or below it by pointer height; the middle of a
   * folder row moves it inside (first if the folder is open, so it lands where it's shown).
   */
  function rowDrop(item: ItemRef, parent: Target, folderOpen?: boolean) {
    return dropHandlers((e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const fraction = (e.clientY - rect.top) / rect.height;
      const isFolder = item.type === 'folder';
      const position =
        !isFolder ? (fraction < 0.5 ? 'before' : 'after')
        : fraction < 0.3 ? 'before'
        : fraction > 0.7 && !folderOpen ? 'after'
        : 'into';
      if (position === 'into') return { parent: item.id, index: folderOpen ? 0 : undefined };
      const siblings = childrenOf(folders, notes, parent)
        .map(refOf)
        .filter((ref) => ref.id !== dragging?.id);
      const at = siblings.findIndex((ref) => ref.id === item.id);
      const index = at === -1 ? undefined : at + (position === 'after' ? 1 : 0);
      return { parent, index, beside: { ref: item, position } };
    });
  }

  function dropClass(target: Target): string {
    if (!dragging || !hover || hover.beside || hover.parent !== target) return '';
    return canDrop(target) ? 'drop-target' : 'drop-invalid';
  }

  function besideClass(id: string): string {
    if (!dragging || hover?.beside?.ref.id !== id) return '';
    return `drop-${hover.beside.position}`;
  }

  function dropStatus(item: ItemRef): { tone: string; message: string } {
    const name = `“${nameOf(item)}”`;
    if (hover === undefined) return { tone: '', message: `Moving ${name} — drop on a folder or between items` };
    if (!canDrop(hover.parent)) return { tone: 'invalid', message: `Can’t move ${name} into itself` };
    if (hover.beside) {
      const where = hover.beside.position === 'before' ? 'above' : 'below';
      return { tone: 'valid', message: `Move ${name} ${where} “${nameOf(hover.beside.ref)}”` };
    }
    const where = hover.parent === null ? 'top level' : folderById.get(hover.parent)?.name;
    if (parentOf(item) === hover.parent && hover.index === undefined)
      return { tone: 'noop', message: `${name} is already in ${where}` };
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

  /** A row shows its one quick action as a button; with several, a "…" button opens them all as a menu. */
  function renderActions(item: ItemRef) {
    const quick = actionsFor(item).filter((action) => action.icon && !action.menuOnly);
    if (quick.length > 1) {
      return (
        <span className="row-actions">
          <button
            className={`icon-btn ${menu?.item.id === item.id ? 'open' : ''}`}
            title="More actions"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (menu?.item.id === item.id) return setMenu(null);
              const rect = e.currentTarget.getBoundingClientRect();
              setMenu({ item, x: rect.left, y: rect.bottom + 4 });
            }}
          >
            …
          </button>
        </span>
      );
    }
    return (
      <span className="row-actions">
        {quick.map((action) => (
            <button
              key={action.label}
              className={`icon-btn ${action.danger ? 'danger' : ''}`}
              title={action.label}
              onClick={(e) => {
                e.stopPropagation();
                action.run?.();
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
        className={`note-item ${active ? 'active' : ''} ${dragging?.id === note.id ? 'dragging' : ''} ${besideClass(note.id)}`}
        style={indent(depth)}
        onClick={() => onSelect(note.id)}
        {...itemProps(item)}
        {...rowDrop(item, note.folderId)}
      >
        <NoteBadge note={note} className={`note-icon ${active ? 'active' : ''}`} />
        {renaming?.id === note.id ? (
          renderRenameInput(item)
        ) : (
          <span className="note-item-title">{noteTitle(note)}</span>
        )}
        {renderActions(item)}
      </div>
    );
  }

  function renderFolder(folder: Folder, depth: number) {
    const item: ItemRef = { type: 'folder', id: folder.id };
    const lock = lockState(folder.id);
    // A locked folder shows closed; clicking it asks for the PIN.
    const open = lock !== 'locked' && !closed.has(folder.id);
    return (
      <div key={folder.id} className={`folder-group ${dropClass(folder.id)}`} {...dropZone(folder.id)}>
        <div
          className={`folder-header ${lock === 'locked' ? 'locked' : ''} ${dragging?.id === folder.id ? 'dragging' : ''} ${besideClass(folder.id)}`}
          style={indent(depth)}
          title={lock === 'locked' ? 'Locked: click to enter the PIN' : undefined}
          onClick={() => (lock === 'locked' ? onFolderLock(folder.id, 'unlock') : toggleFolder(folder.id))}
          {...itemProps(item)}
          {...rowDrop(item, folder.parentId, open)}
        >
          <span className="folder-icon">
            <Icon name={lock === 'locked' ? 'lock' : open ? 'folder-open' : 'folder'} />
          </span>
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
          {lock === 'open' && (
            <span className="folder-lock-mark" title="Locked folder, open until it locks again">
              <Icon name="unlock" />
            </span>
          )}
          <span className={`folder-disclosure ${open ? '' : 'closed'}`}>
            <Icon name="chevron-down" />
          </span>
          {renderActions(item)}
        </div>
        {open && renderChildren(folder.id, depth + 1)}
      </div>
    );
  }

  function renderChildren(parentId: Target, depth: number): ReactNode {
    const children = childrenOf(folders, notes, parentId);
    if (children.length === 0) {
      return (
        <div className="empty-state" style={indent(depth)}>
          <span>{parentId ? 'Empty' : 'No notes yet'}</span>
          {/* Quick adds, right where the new item will appear. */}
          <span className="empty-actions">
            <button className="icon-btn" title="New note here" onClick={() => createNoteIn(parentId)}>
              <Icon name="file-plus" />
            </button>
            <button className="icon-btn" title="New folder here" onClick={() => createFolderIn(parentId)}>
              <Icon name="folder-plus" />
            </button>
            {parentId && (
              <button className="icon-btn danger" title="Delete folder" onClick={() => onDelete({ type: 'folder', id: parentId })}>
                <Icon name="trash" />
              </button>
            )}
          </span>
        </div>
      );
    }
    return (
      <>
        {children.map((entry) =>
          entry.type === 'folder' ? renderFolder(entry.folder, depth) : renderNote(entry.note, depth)
        )}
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
          <div className="new-note-split">
            <button className="new-note-btn" title="New note" onClick={() => createNoteIn(null)}>
              +
            </button>
            <button
              className={`new-note-btn new-note-more ${kindsMenu ? 'open' : ''}`}
              title="New note of another kind, or a folder"
              onClick={(e) => {
                if (kindsMenu) return setKindsMenu(null);
                const rect = e.currentTarget.parentElement!.getBoundingClientRect();
                setKindsMenu({ x: rect.left, y: rect.bottom + 4 });
              }}
            >
              <Icon name="chevron-down" />
            </button>
          </div>
          <button
            className={`square-btn ${notesMenu ? 'open' : ''}`}
            title="More"
            onClick={(e) => {
              if (notesMenu) return setNotesMenu(null);
              const rect = e.currentTarget.getBoundingClientRect();
              setNotesMenu({ x: rect.left, y: rect.bottom + 4 });
            }}
          >
            …
          </button>
          <input
            ref={importInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onImport(file);
            }}
          />
          {/* On a phone the list is a panel over the note, so this closes it. */}
          <button className="square-btn" title={mobile ? 'Close' : 'Hide sidebar'} onClick={onToggleCollapsed}>
            <Icon name={mobile ? 'x' : 'sidebar'} />
          </button>
        </div>
      </div>
      <div className="search-box">
        <Icon name="search" />
        <input
          ref={searchInput}
          type="search"
          placeholder="Search notes"
          title="Search notes (Ctrl+Shift+F)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('');
            if (e.key === 'Enter' && results[0]) onSelect(results[0].note.id, results[0].firstMatch || undefined);
          }}
        />
      </div>
      {query.trim() ? (
        <div className="note-list search-results">
          <div className="search-count">
            {results.length === 0 ? 'No matching notes' : `${results.length} note${results.length === 1 ? '' : 's'}`}
          </div>
          {results.map((r) => (
            <button
              key={r.note.id}
              className={`search-result ${r.note.id === activeId ? 'active' : ''}`}
              onClick={() => onSelect(r.note.id, r.firstMatch || undefined)}
            >
              <span className="search-result-title">
                {r.title}
                <span className="search-result-count">{r.matches}</span>
              </span>
              {r.path && <span className="search-result-path">{r.path}</span>}
              <span className="search-result-snippet">
                {r.snippet.map((part, i) => (part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className={`note-list ${dropClass(null)}`} {...dropZone(null)}>
          {renderChildren(null, 0)}
        </div>
      )}
      {status && <div className={`drag-status ${status.tone}`}>{status.message}</div>}
      {footer}
      {menu && <ContextMenu x={menu.x} y={menu.y} actions={actionsFor(menu.item)} onClose={closeMenu} />}
      {kindsMenu && (
        <ContextMenu
          x={kindsMenu.x}
          y={kindsMenu.y}
          onClose={() => setKindsMenu(null)}
          actions={[
            { label: 'New Markdown note', icon: <Icon name="markdown" />, run: () => createNoteIn(null) },
            ...otherKinds(null),
            { label: 'New folder', icon: <Icon name="folder" />, run: () => createFolderIn(null), divider: true },
            { label: 'New locked folder', icon: <Icon name="lock" />, run: () => createFolderIn(null, true) },
          ]}
        />
      )}
      {notesMenu && (
        <ContextMenu
          x={notesMenu.x}
          y={notesMenu.y}
          onClose={() => setNotesMenu(null)}
          actions={[
            { label: 'Export all notes', icon: <Icon name="download" />, run: onExport },
            { label: 'Import notes…', icon: <Icon name="upload" />, run: () => importInput.current?.click() },
            { label: 'Trash', icon: <Icon name="trash" />, run: onOpenTrash, divider: true },
          ]}
        />
      )}
    </div>
  );
}
