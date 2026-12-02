import { useCallback, useState } from 'react';
import { downloadBackup, mergeById, readBackup } from './backup';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Editor } from './components/Editor';
import { ResizeHandle } from './components/ResizeHandle';
import { Sidebar } from './components/Sidebar';
import { SettingsButton } from './components/Settings';
import { TrashPanel } from './components/TrashPanel';
import { SyncStatusBar } from './components/SyncStatus';
import { placeAt, wouldCreateCycle } from './folderTree';
import { titleOf, withTitle } from './noteText';
import { useStoredNumber } from './storage';
import { useSync } from './useSync';
import { useNotesStore } from './useNotesStore';
import { useVersionCapture } from './history/useVersionCapture';
import { HistoryButton } from './components/HistoryPanel';
import type { Folder, ItemRef, Note } from './types';
import { useSettings } from './useSettings';
import './App.css';

function newNote(folderId: string | null): Note {
  const now = Date.now();
  return { id: crypto.randomUUID(), content: '# Untitled\n\n', folderId, createdAt: now, updatedAt: now, order: firstOrder() };
}

/** An order below any assigned so far (those count up from 0), so new items appear first. */
const firstOrder = () => -Date.now();

function patchById<T extends { id: string }>(list: T[], id: string, patch: Partial<T>): T[] {
  return list.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

function App() {
  const store = useNotesStore(() => [newNote(null)]);
  const { notes, folders, setNotes, setFolders } = store;
  const [trashOpen, setTrashOpen] = useState(false);
  /** Text to select in the editor after opening a search result; 
 makes each request new. */
  const [reveal, setReveal] = useState<{ text: string; n: number } | null>(null);
  const closeTrash = useCallback(() => setTrashOpen(false), []);
  const sync = useSync(store);
  useVersionCapture(notes);
  const [activeId, setActiveId] = useState<string | null>(() => notes[0]?.id ?? null);
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useStoredNumber('mdnotes.sidebarWidth', 280);
  const settings = useSettings();

  const [pendingDelete, setPendingDelete] = useState<ItemRef | null>(null);
  const cancelDelete = useCallback(() => setPendingDelete(null), []);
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
      const content = notes.find((n) => n.id === item.id)?.content ?? '';
      return { message: `Delete "${titleOf(content)}"?`, detail: 'It moves to Recently deleted (in the … menu), where you can restore it.', confirmLabel: 'Delete note' };
    }
    const name = folders.find((f) => f.id === item.id)?.name ?? '';
    return {
      message: `Delete folder "${name}"?`,
      detail: 'Its notes and folders will move up a level; they are not deleted.',
      confirmLabel: 'Delete folder',
    };
  }

  function editNote(id: string, content: string) {
    setNotes((prev) => patchById(prev, id, { content, updatedAt: Date.now() }));
  }

  function createNote(folderId: string | null) {
    const note = newNote(folderId);
    setNotes((prev) => [note, ...prev]);
    setActiveId(note.id);
  }

  function createFolder(parentId: string | null): string {
    const folder: Folder = { id: crypto.randomUUID(), name: 'New Folder', parentId, createdAt: Date.now(), order: firstOrder() };
    setFolders((prev) => [...prev, folder]);
    return folder.id;
  }

  function rename(item: ItemRef, name: string) {
    if (item.type === 'folder') setFolders((prev) => patchById(prev, item.id, { name }));
    else editNote(item.id, withTitle(notes.find((n) => n.id === item.id)?.content ?? '', name));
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

  function remove(item: ItemRef) {
    if (item.type === 'note') {
      const remaining = notes.filter((n) => n.id !== item.id);
      setNotes(remaining);
      if (item.id === activeId) setActiveId(remaining[0]?.id ?? null);
      return;
    }
    // Children of a deleted folder move up to its parent rather than being deleted.
    const parentId = folders.find((f) => f.id === item.id)?.parentId ?? null;
    setFolders((prev) =>
      prev.filter((f) => f.id !== item.id).map((f) => (f.parentId === item.id ? { ...f, parentId } : f))
    );
    setNotes((prev) => prev.map((n) => (n.folderId === item.id ? { ...n, folderId: parentId } : n)));
  }

  return (
    <div className="app">
      <Sidebar
        notes={notes}
        folders={folders}
        activeId={activeId}
        width={sidebarWidth}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        onSelect={(id, reveal) => {
          setActiveId(id);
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
        footer={<SyncStatusBar sync={sync} />}
      />
      {trashOpen && (
        <TrashPanel
          deleted={store.deleted}
          notes={notes}
          onClose={closeTrash}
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
      {pendingDelete && (
        <ConfirmDialog
          {...deletePrompt(pendingDelete)}
          onConfirm={() => {
            remove(pendingDelete);
            setPendingDelete(null);
          }}
          onCancel={cancelDelete}
        />
      )}
      {!collapsed && <ResizeHandle width={sidebarWidth} min={180} max={520} direction={1} onResize={setSidebarWidth} />}
      {activeNote ? (
        <Editor
          content={activeNote.content}
          onChange={(content) => editNote(activeNote.id, content)}
          theme={settings.theme}
          reveal={reveal}
          settingsButton={<SettingsButton settings={settings} sync={sync} />}
          historyButton={
            <HistoryButton noteId={activeNote.id} content={activeNote.content} onRestore={(content) => editNote(activeNote.id, content)} />
          }
        />
      ) : (
        <div className="editor-area empty-editor">
          <SettingsButton settings={settings} sync={sync} className="empty-theme-toggle" />
          <p>Select or create a note to get started.</p>
        </div>
      )}
    </div>
  );
}

export default App;
