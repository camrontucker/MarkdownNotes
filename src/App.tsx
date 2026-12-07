import { lazy, Suspense, useCallback, useState } from 'react';
import { downloadBackup, mergeById, readBackup } from './backup';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Editor } from './components/Editor';
import { ResizeHandle } from './components/ResizeHandle';
import { Sidebar } from './components/Sidebar';
import { SettingsButton } from './components/Settings';
import { TrashPanel } from './components/TrashPanel';
import { SyncBanner } from './components/SyncBanner';
import { isMobileScreen, MOBILE_QUERY, useMediaQuery } from './useMediaQuery';
import { placeAt, wouldCreateCycle } from './folderTree';
import { noteTitle, renamed, starterContent, titleOf, typeOf } from './noteText';
import { NoteTypeButton } from './components/NoteTypeButton';
import { SketchNoteEditor } from './components/SketchNoteEditor';
import { useStoredList, useStoredNumber } from './storage';
import { useSync } from './useSync';
import { useNotesStore } from './useNotesStore';
import { useVersionCapture } from './history/useVersionCapture';
import { HistoryButton } from './components/HistoryPanel';
import { Icon } from './components/Icon';
import type { BinnedFolder, Folder, ItemRef, Note, NoteType } from './types';
import { useSettings } from './useSettings';
import { showPreviewPane } from './mobilePane';
import './App.css';

function newNote(folderId: string | null, type: NoteType = 'markdown'): Note {
  const now = Date.now();
  const kind = type === 'markdown' ? {} : { type, title: 'Untitled' };
  return { id: crypto.randomUUID(), content: starterContent(type), ...kind, folderId, createdAt: now, updatedAt: now, order: firstOrder() };
}

/** JSON and plain-text notes load their editor the first time one is opened. */
const CodeNoteEditor = lazy(() => import('./components/CodeNoteEditor'));

/** An order below any assigned so far (those count up from 0), so new items appear first. */
const firstOrder = () => -Date.now();

function patchById<T extends { id: string }>(list: T[], id: string, patch: Partial<T>): T[] {
  return list.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

function App() {
  const store = useNotesStore(() => [newNote(null)]);
  const { notes, folders, setNotes, setFolders } = store;
  const [trashOpen, setTrashOpen] = useState(false);
  /** Deleted folders, so they can be restored from the Trash (deleted notes live in version history). */
  const [binFolders, setBinFolders] = useStoredList<BinnedFolder>('mdnotes.binFolders.v1', {});
  /** Text to select in the editor after opening a search result; 
 makes each request new. */
  const [reveal, setReveal] = useState<{ text: string; n: number } | null>(null);
  const closeTrash = useCallback(() => setTrashOpen(false), []);
  const sync = useSync(store);
  useVersionCapture(notes);
  const [activeId, setActiveId] = useState<string | null>(() => notes[0]?.id ?? null);
  const mobile = useMediaQuery(MOBILE_QUERY);
  // Phones start with the notes list folded away, leaving the screen to the note.
  const [collapsed, setCollapsed] = useState(isMobileScreen);
  const [sidebarWidth, setSidebarWidth] = useStoredNumber('mdnotes.sidebarWidth', 280);
  const settings = useSettings();

  const [pendingDelete, setPendingDelete] = useState<ItemRef | null>(null);
  /** The "Also delete everything inside it" choice; off each time the prompt opens. */
  const [deleteContents, setDeleteContents] = useState(false);
  const cancelDelete = useCallback(() => {
    setPendingDelete(null);
    setDeleteContents(false);
  }, []);
  const [pendingImport, setPendingImport] = useState<{ name: string; notes: Note[]; folders: Folder[] } | null>(null);
  const cancelImport = useCallback(() => setPendingImport(null), []);

  async function startImport(file: File) {
    try {
      setPendingImport({ name: file.name, ...(await readBackup(file)) });
    } catch (err) {
      alert((err as Error).message);
    }
  }

  function importPrompt({ name, notes: incoming, folders: incomingFolders }: NonNullable<typeof pendingImport>) {
    const existing = new Set([...notes, ...folders].map((item) => item.id));
    const replaced = [...incoming, ...incomingFolders].filter((item) => existing.has(item.id)).length;
    return {
      message: `Import ${incoming.length} notes and ${incomingFolders.length} folders from "${name}"?`,
      detail: replaced
        ? `${replaced === 1 ? '1 item already exists' : `${replaced} items already exist`} here and will be replaced by the imported version. Everything else is kept.`
        : 'They will be added alongside your current notes.',
      confirmLabel: 'Import',
    };
  }

  const activeNote = notes.find((n) => n.id === activeId);

  function deletePrompt(item: ItemRef) {
    if (item.type === 'note') {
      const note = notes.find((n) => n.id === item.id);
      return { message: `Delete "${note ? noteTitle(note) : ''}"?`, detail: 'It moves to the Trash (in the … menu), where you can restore it.', confirmLabel: 'Delete note', hasContents: false };
    }
    const name = folders.find((f) => f.id === item.id)?.name ?? '';
    const { folderIds, noteIds } = contentsOf(item.id);
    const hasContents = folderIds.size > 1 || noteIds.size > 0;
    return {
      message: `Delete folder "${name}"?`,
      detail: !hasContents
        ? 'The folder is empty. It goes to the Trash.'
        : deleteContents
          ? `Its ${[count(noteIds.size, 'note'), count(folderIds.size - 1, 'subfolder')].filter((s) => !s.startsWith('0 ')).join(' and ')} will be deleted too. You can restore it all from the Trash.`
          : 'Its notes and folders will move up a level; they are not deleted. The folder goes to the Trash.',
      confirmLabel: 'Delete folder',
      hasContents,
    };
  }

  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  /** The folder itself, every folder below it, and every note in any of them. */
  function contentsOf(folderId: string) {
    const folderIds = new Set([folderId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const f of folders) {
        if (f.parentId && folderIds.has(f.parentId) && !folderIds.has(f.id)) {
          folderIds.add(f.id);
          grew = true;
        }
      }
    }
    const noteIds = new Set(notes.filter((n) => n.folderId && folderIds.has(n.folderId)).map((n) => n.id));
    return { folderIds, noteIds };
  }

  function editNote(id: string, content: string) {
    setNotes((prev) => patchById(prev, id, { content, updatedAt: Date.now() }));
  }

  /**
   * Changes a note's kind; the text stays as it is. Leaving Markdown keeps its heading as the name;
   * coming back to Markdown, the name becomes the heading again unless the text already starts with one.
   */
  function changeType(note: Note, type: NoteType) {
    const from = typeOf(note);
    if (from === type) return;
    let patch: Partial<Note>;
    if (type === 'markdown') {
      const hasHeading = /^\s*#/.test(note.content);
      patch = { type: undefined, title: undefined, content: hasHeading ? note.content : `# ${noteTitle(note)}\n\n${note.content}` };
    } else {
      patch = { type, title: from === 'markdown' ? titleOf(note.content) : note.title };
    }
    setNotes((prev) => patchById(prev, note.id, { ...patch, updatedAt: Date.now() }));
  }

  function createNote(folderId: string | null, type?: NoteType) {
    const note = newNote(folderId, type);
    setNotes((prev) => [note, ...prev]);
    setActiveId(note.id);
    // On a phone the open list covers the note; a new note shows straight away, in the preview.
    if (mobile) {
      setCollapsed(true);
      showPreviewPane();
    }
  }

  function createFolder(parentId: string | null): string {
    const folder: Folder = { id: crypto.randomUUID(), name: 'New Folder', parentId, createdAt: Date.now(), order: firstOrder() };
    setFolders((prev) => [...prev, folder]);
    return folder.id;
  }

  function rename(item: ItemRef, name: string) {
    if (item.type === 'folder') setFolders((prev) => patchById(prev, item.id, { name }));
    else {
      const note = notes.find((n) => n.id === item.id);
      if (note) setNotes((prev) => patchById(prev, item.id, { ...renamed(note, name), updatedAt: Date.now() }));
    }
  }

  /** Moves an item into `target` at `index` among its children (the end when omitted). */
  function move(item: ItemRef, target: string | null, index?: number) {
    if (item.type === 'folder' && wouldCreateCycle(folders, item.id, target)) return;
    const orders = placeAt(folders, notes, item, target, index);
    const reorder = <T extends { id: string; order?: number }>(list: T[], parentKey: keyof T) =>
      list.map((entry) => {
        if (!orders.has(entry.id)) return entry;
        const moved = entry.id === item.id ? { [parentKey]: target } : {};
        return { ...entry, ...moved, order: orders.get(entry.id) };
      });
    setNotes((prev) => reorder(prev, 'folderId'));
    setFolders((prev) => reorder(prev, 'parentId'));
  }

  function remove(item: ItemRef, withContents = false) {
    if (item.type === 'note') {
      const remaining = notes.filter((n) => n.id !== item.id);
      setNotes(remaining);
      if (item.id === activeId) setActiveId(remaining[0]?.id ?? null);
      return;
    }
    const folder = folders.find((f) => f.id === item.id);
    if (!folder) return;
    if (withContents) {
      const { folderIds, noteIds } = contentsOf(item.id);
      const below = folders.filter((f) => folderIds.has(f.id) && f.id !== item.id);
      setBinFolders((prev) => [...prev, { folders: [folder, ...below], noteIds: [...noteIds], deletedAt: Date.now() }]);
      const remaining = notes.filter((n) => !noteIds.has(n.id));
      setNotes(remaining);
      setFolders((prev) => prev.filter((f) => !folderIds.has(f.id)));
      if (activeId && noteIds.has(activeId)) setActiveId(remaining[0]?.id ?? null);
      return;
    }
    // Children of a deleted folder move up to its parent rather than being deleted.
    setBinFolders((prev) => [...prev, { folders: [folder], noteIds: [], deletedAt: Date.now() }]);
    const parentId = folder.parentId;
    setFolders((prev) =>
      prev.filter((f) => f.id !== item.id).map((f) => (f.parentId === item.id ? { ...f, parentId } : f))
    );
    setNotes((prev) => prev.map((n) => (n.folderId === item.id ? { ...n, folderId: parentId } : n)));
  }

  const prompt = pendingDelete && deletePrompt(pendingDelete);

  // Phones: no side rail; the notes list opens from this button, at the far left of the note's top bar.
  const menuButton = mobile && (
    <button className="tool-btn menu-toggle" title="Notes" aria-label="Open the notes list" onClick={() => setCollapsed(false)}>
      <Icon name="menu" />
    </button>
  );

  return (
    <div className="app">
      <SyncBanner sync={sync} />
      {(!mobile || !collapsed) && <Sidebar
        notes={notes}
        folders={folders}
        activeId={activeId}
        width={sidebarWidth}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        onSelect={(id, reveal) => {
          setActiveId(id);
          // On a phone the open list covers the note; picking one closes it.
          if (mobile) setCollapsed(true);
          if (reveal) setReveal((r) => ({ text: reveal, n: (r?.n ?? 0) + 1 }));
        }}
        onCreateNote={createNote}
        onCreateFolder={createFolder}
        onRename={rename}
        onMove={move}
        onDelete={setPendingDelete}
        onExport={() => downloadBackup(notes, folders)}
        onImport={startImport}
        onOpenTrash={() => setTrashOpen(true)}
        footer={mobile && <div className="sidebar-settings"><SettingsButton settings={settings} sync={sync} /></div>}
      />}
      {trashOpen && (
        <TrashPanel
          deleted={store.deleted}
          notes={notes}
          binFolders={binFolders}
          onClose={closeTrash}
          onRestoreFolder={(entry, restoredNotes) => {
            const [top, ...below] = entry.folders;
            const parentId = top.parentId && folders.some((f) => f.id === top.parentId) ? top.parentId : null;
            const present = new Set(folders.map((f) => f.id));
            const back = [{ ...top, parentId, order: firstOrder() }, ...below].filter((f) => !present.has(f.id));
            setFolders((prev) => [...prev, ...back]);
            const restoredIds = new Set(back.map((f) => f.id).concat([...present]));
            setNotes((prev) => [
              ...restoredNotes.map((n) => ({
                ...n,
                folderId: n.folderId && restoredIds.has(n.folderId) ? n.folderId : null,
                updatedAt: Date.now(),
                order: firstOrder(),
              })),
              ...prev,
            ]);
            setBinFolders((prev) => prev.filter((b) => b !== entry && b.folders[0].id !== top.id));
            setTrashOpen(false);
          }}
          onForgetFolder={(entry) => setBinFolders((prev) => prev.filter((b) => b.folders[0].id !== entry.folders[0].id))}
          onRestore={(restored) => {
            const folderId = folders.some((f) => f.id === restored.folderId) ? restored.folderId : null;
            setNotes((prev) => [{ ...restored, folderId, updatedAt: Date.now(), order: firstOrder() }, ...prev]);
            setActiveId(restored.id);
            setTrashOpen(false);
          }}
        />
      )}
      {pendingImport && (
        <ConfirmDialog
          {...importPrompt(pendingImport)}
          onConfirm={() => {
            setNotes((prev) => mergeById(prev, pendingImport.notes));
            setFolders((prev) => mergeById(prev, pendingImport.folders));
            setPendingImport(null);
          }}
          onCancel={cancelImport}
        />
      )}
      {pendingDelete && prompt && (
        <ConfirmDialog
          message={prompt.message}
          detail={prompt.detail}
          confirmLabel={prompt.confirmLabel}
          onConfirm={() => {
            remove(pendingDelete, prompt.hasContents && deleteContents);
            setPendingDelete(null);
            setDeleteContents(false);
          }}
          onCancel={cancelDelete}
        >
          {prompt.hasContents && (
            <label className="dialog-option">
              <input type="checkbox" checked={deleteContents} onChange={(e) => setDeleteContents(e.target.checked)} />
              Also delete everything inside it
            </label>
          )}
        </ConfirmDialog>
      )}
      {mobile && !collapsed && <div className="sidebar-backdrop" onClick={() => setCollapsed(true)} />}
      {!collapsed && !mobile && <ResizeHandle width={sidebarWidth} min={180} max={520} direction={1} onResize={setSidebarWidth} />}
      {activeNote && typeOf(activeNote) === 'sketch' ? (
        <SketchNoteEditor
          key={activeNote.id}
          content={activeNote.content}
          onChange={(content) => editNote(activeNote.id, content)}
          menuButton={menuButton}
          typeButton={<NoteTypeButton type="sketch" empty={!activeNote.content.trim()} onChange={(t) => changeType(activeNote, t)} />}
          settingsButton={!mobile && <SettingsButton settings={settings} sync={sync} />}
          historyButton={<HistoryButton sketch noteId={activeNote.id} content={activeNote.content} onRestore={(content) => editNote(activeNote.id, content)} />}
        />
      ) : activeNote && typeOf(activeNote) !== 'markdown' ? (
        <Suspense fallback={<div className="editor-area" />}>
          <CodeNoteEditor
            key={activeNote.id}
            type={typeOf(activeNote)}
            content={activeNote.content}
            onChange={(content) => editNote(activeNote.id, content)}
            theme={settings.theme}
            reveal={reveal}
            menuButton={menuButton}
            typeButton={<NoteTypeButton type={typeOf(activeNote)} empty={!activeNote.content.trim()} onChange={(t) => changeType(activeNote, t)} />}
            settingsButton={!mobile && <SettingsButton settings={settings} sync={sync} />}
            historyButton={
              <HistoryButton plain noteId={activeNote.id} content={activeNote.content} onRestore={(content) => editNote(activeNote.id, content)} />
            }
          />
        </Suspense>
      ) : activeNote ? (
        <Editor
          noteId={activeNote.id}
          content={activeNote.content}
          onChange={(content) => editNote(activeNote.id, content)}
          theme={settings.theme}
          diagramStyle={settings.diagramStyle}
          reveal={reveal}
          menuButton={menuButton}
          typeButton={<NoteTypeButton type="markdown" empty={!activeNote.content.trim()} onChange={(t) => changeType(activeNote, t)} />}
          settingsButton={!mobile && <SettingsButton settings={settings} sync={sync} />}
          historyButton={
            <HistoryButton noteId={activeNote.id} content={activeNote.content} onRestore={(content) => editNote(activeNote.id, content)} />
          }
        />
      ) : (
        <div className="editor-area empty-editor">
          {menuButton && <div className="empty-menu">{menuButton}</div>}
          <SettingsButton settings={settings} sync={sync} className="empty-theme-toggle" />
          <p>Select or create a note to get started.</p>
        </div>
      )}
    </div>
  );
}

export default App;
