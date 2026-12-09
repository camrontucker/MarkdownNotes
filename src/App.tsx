import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hashFor, noteLink, readRoute, type Panel } from './route';
import { downloadBackup, mergeById, readBackup } from './backup';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Editor } from './components/Editor';
import { ResizeHandle } from './components/ResizeHandle';
import { Sidebar } from './components/Sidebar';
import { SettingsButton, SettingsPanel } from './components/Settings';
import { TrashPanel, type RestoredNote } from './components/TrashPanel';
import { SyncBanner } from './components/SyncBanner';
import { isMobileScreen, MOBILE_QUERY, useMediaQuery } from './useMediaQuery';
import { placeAt, wouldCreateCycle } from './folderTree';
import { noteTitle, renamed, starterContent, titleOf, typeOf } from './noteText';
import { NoteTypeButton } from './components/NoteTypeButton';
import { SketchNoteEditor } from './components/SketchNoteEditor';
import { useStoredList, useStoredNumber } from './storage';
import { useSync } from './useSync';
import { isLockedNote, lockedFolderOf, noteLockOf, useNotesStore } from './useNotesStore';
import { PinDialog } from './components/PinDialog';
import { useVersionCapture } from './history/useVersionCapture';
import { HistoryButton } from './components/HistoryPanel';
import { Icon } from './components/Icon';
import { ARCHIVE_ID, type BinnedFolder, type Folder, type FolderLock, type ItemRef, type Note, type NoteType } from './types';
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
  /** Notes whose text can be shown: all but those in locked folders whose PIN hasn't been entered. */
  const visibleNotes = useMemo(() => notes.filter((n) => !isLockedNote(n)), [notes]);
  /** The Archive folder and everything in it. */
  const archivedFolderIds = useMemo(() => {
    const ids = new Set([ARCHIVE_ID]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const f of folders) if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) grew = ids.add(f.id) && true;
    }
    return ids;
  }, [folders]);
  // The notes list leaves out the Archive (it's opened from the Trash).
  const listFolders = useMemo(() => folders.filter((f) => !archivedFolderIds.has(f.id)), [folders, archivedFolderIds]);
  const listNotes = useMemo(() => visibleNotes.filter((n) => !n.folderId || !archivedFolderIds.has(n.folderId)), [visibleNotes, archivedFolderIds]);
  /** Where the address sent us (#trash, #note/<id>…), read once at startup. */
  const [startRoute] = useState(() => {
    const route = readRoute();
    const note = route.noteId ? notes.find((n) => n.id === route.noteId) : undefined;
    return { ...route, note };
  });
  const lockToOpen = (note: Note | undefined) => (note && isLockedNote(note) ? (noteLockOf(folders, note) ?? note.lockId ?? null) : null);
  const [pinPrompt, setPinPrompt] = useState<{ folderId: string; mode: 'set' | 'unlock' | 'change' } | null>(() => {
    const lockId = lockToOpen(startRoute.note);
    return lockId ? { folderId: lockId, mode: 'unlock' } : null;
  });
  /** Runs when the PIN prompt closes (set or cancelled); a new locked folder starts its rename then. */
  const afterPin = useRef<(() => void) | null>(null);
  const closePin = useCallback(() => {
    setPinPrompt(null);
    afterPin.current?.();
    afterPin.current = null;
  }, []);
  const cancelPin = closePin;
  const [pendingUnlock, setPendingUnlock] = useState<string | null>(null);
  const cancelRemoveLock = useCallback(() => setPendingUnlock(null), []);
  /** The open panel; it's also in the address, so #trash, #archive and #settings open it directly. */
  const [panel, setPanel] = useState<Panel | null>(() =>
    startRoute.panel ?? (startRoute.note?.folderId && archivedFolderIds.has(startRoute.note.folderId) ? 'archive' : null)
  );
  const trashOpen = panel === 'trash' || panel === 'archive';
  const setTrashOpen = (open: boolean) => setPanel(open ? 'trash' : null);
  const toggleSettings = () => setPanel((p) => (p === 'settings' ? null : 'settings'));
  /** Deleted folders, so they can be restored from the Trash (deleted notes live in version history). */
  const [binFolders, setBinFolders] = useStoredList<BinnedFolder>('mdnotes.binFolders.v1', {});
  /** Text to select in the editor after opening a search result; 
 makes each request new. */
  const [reveal, setReveal] = useState<{ text: string; n: number } | null>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  // Sync gets the notes as saved: those in locked folders only as their sealed text.
  const sync = useSync({ ...store, notes: store.saved });
  useVersionCapture(
    notes,
    (n) => !!n.sealed || !!noteLockOf(folders, n),
    (n) => folders.find((f) => f.id === (n.lockId ?? noteLockOf(folders, n)))?.lock
  );
  const [activeId, setActiveId] = useState<string | null>(() =>
    startRoute.note && !archivedFolderIds.has(startRoute.note.folderId ?? '') ? startRoute.note.id : (notes.find((n) => !isLockedNote(n))?.id ?? null)
  );

  /** Opens a note from its address: a locked one asks for its folder's PIN; an archived one opens the Archive. */
  function openLinkedNote(id: string): boolean {
    const note = notes.find((n) => n.id === id);
    if (!note) return false;
    if (note.folderId && archivedFolderIds.has(note.folderId)) {
      setPanel('archive');
      return true;
    }
    setPanel(null);
    setActiveId(id);
    const lockId = lockToOpen(note);
    if (lockId) setPinPrompt({ folderId: lockId, mode: 'unlock' });
    return true;
  }

  // The address follows what's open: a panel, else the current note. Opening a panel adds a history
  // entry (so Back closes it); switching notes just updates the address.
  const shownHash = hashFor({ panel, noteId: activeId ?? undefined });
  const lastPanel = useRef(panel);
  useEffect(() => {
    const opened = panel && !lastPanel.current;
    lastPanel.current = panel;
    if (location.hash === shownHash) return;
    const url = shownHash || location.pathname + location.search;
    if (opened) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }, [shownHash, panel]);

  // Typing an address, following a link, or Back/Forward.
  useEffect(() => {
    const follow = () => {
      const route = readRoute();
      if (route.panel) setPanel(route.panel);
      else if (route.noteId && openLinkedNote(route.noteId)) return;
      else setPanel(null);
      // An unknown note (not in this browser): show where we are instead.
      if (route.noteId) history.replaceState(null, '', hashFor({ panel: null, noteId: activeId ?? undefined }) || location.pathname);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  });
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

  const activeNote = visibleNotes.find((n) => n.id === activeId);

  /** Locks don't nest: a folder can have a PIN only if no folder above or below it has one. */
  function canLock(folderId: string) {
    const folder = folders.find((f) => f.id === folderId);
    if (!folder || folder.lock || lockedFolderOf(folders, folder.parentId)) return false;
    return ![...contentsOf(folderId).folderIds].some((id) => folders.find((f) => f.id === id)?.lock);
  }

  function canMoveInto(item: ItemRef, target: string | null) {
    const lockId = lockedFolderOf(folders, target);
    if (!lockId) return true;
    if (store.lockState(lockId) === 'locked') return false;
    // A folder with a lock of its own (or a locked folder inside) can't go inside another locked folder.
    return item.type === 'note' || ![...contentsOf(item.id).folderIds].some((id) => folders.find((f) => f.id === id)?.lock);
  }

  function folderLock(folderId: string, action: 'set' | 'unlock' | 'change' | 'lock' | 'remove', then?: () => void) {
    afterPin.current = null;
    if (action === 'set' || action === 'unlock' || action === 'change') {
      afterPin.current = then ?? null;
      setPinPrompt({ folderId, mode: action });
    } else if (action === 'lock') void store.lockNow(folderId);
    else setPendingUnlock(folderId);
  }

  function deletePrompt(item: ItemRef) {
    if (item.type === 'note') {
      const note = notes.find((n) => n.id === item.id);
      const locked = note && (note.sealed || noteLockOf(folders, note));
      return {
        message: `Delete "${note ? (isLockedNote(note) ? 'Locked note' : noteTitle(note)) : ''}"?`,
        detail: `It moves to the Trash (in the … menu), where you can restore it${locked ? ', still encrypted' : ''}.`,
        confirmLabel: 'Delete note',
        hasContents: false,
        withContents: false,
      };
    }
    const folder = folders.find((f) => f.id === item.id);
    const name = folder?.name ?? '';
    const { folderIds, noteIds } = contentsOf(item.id);
    const hasContents = folderIds.size > 1 || noteIds.size > 0;
    const what = [count(noteIds.size, 'note'), count(folderIds.size - 1, 'subfolder')].filter((s) => !s.startsWith('0 ')).join(' and ');
    // A locked folder's notes always go with it, so they stay encrypted (moving up a level would open them).
    if (folder?.lock && hasContents) {
      return {
        message: `Delete locked folder "${name}"?`,
        detail: `Its ${what} go to the Trash with it, still encrypted. You can restore it all from there and open it with its PIN.`,
        confirmLabel: 'Delete folder',
        hasContents: false,
        withContents: true,
      };
    }
    return {
      message: `Delete folder "${name}"?`,
      detail: !hasContents
        ? 'The folder is empty. It goes to the Trash.'
        : deleteContents
          ? `Its ${what} will be deleted too. You can restore it all from the Trash.`
          : 'Its notes and folders will move up a level; they are not deleted. The folder goes to the Trash.',
      confirmLabel: 'Delete folder',
      hasContents,
      withContents: false,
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

  /** Moves a note or folder (with everything in it) into the Archive, remembering where it was. */
  function archive(item: ItemRef) {
    const order = firstOrder();
    const archived = { archivedFrom: null as string | null, archivedAt: -order, order };
    setFolders((prev) => {
      const withArchive = prev.some((f) => f.id === ARCHIVE_ID) ? prev : [...prev, { id: ARCHIVE_ID, name: 'Archive', parentId: null, createdAt: -order }];
      if (item.type === 'note') return withArchive;
      return withArchive.map((f) => (f.id === item.id ? { ...f, ...archived, archivedFrom: f.parentId, parentId: ARCHIVE_ID } : f));
    });
    if (item.type === 'note') {
      // An encrypted note keeps a copy of its folder's lock, so it can still be put back if that folder goes.
      const lockOfNote = (n: Note) => (n.sealed ? folders.find((f) => f.id === n.lockId)?.lock : undefined);
      setNotes((prev) => prev.map((n) => (n.id === item.id ? { ...n, ...archived, archivedFrom: n.folderId, archivedLock: lockOfNote(n), folderId: ARCHIVE_ID } : n)));
    }
    const gone = item.type === 'note' ? new Set([item.id]) : contentsOf(item.id).noteIds;
    if (activeId && gone.has(activeId)) setActiveId(listNotes.find((n) => !gone.has(n.id))?.id ?? null);
  }

  /** Puts archived items back where they were (or at the top level if that folder is gone or archived). */
  function unarchive(items: ItemRef[]) {
    const back = (from: string | null | undefined) => (from && folders.some((f) => f.id === from) && !archivedFolderIds.has(from) ? from : null);
    const cleared = { archivedFrom: undefined, archivedAt: undefined, archivedLock: undefined, order: firstOrder() };
    const placer = sealedPlacer(folders);
    const noteHomes = new Map<string, { folderId: string | null; lockId?: string }>();
    for (const item of items) {
      const note = item.type === 'note' ? notes.find((n) => n.id === item.id) : undefined;
      if (note) noteHomes.set(note.id, note.sealed ? placer.home(back(note.archivedFrom), note.lockId, note.archivedLock) : { folderId: back(note.archivedFrom), lockId: note.lockId });
    }
    const folderIds = new Set(items.filter((i) => i.type === 'folder').map((i) => i.id));
    setFolders((prev) => [...prev.map((f) => (folderIds.has(f.id) ? { ...f, ...cleared, parentId: back(f.archivedFrom) } : f)), ...placer.made()]);
    setNotes((prev) => prev.map((n) => {
      const home = noteHomes.get(n.id);
      return home ? { ...n, ...cleared, folderId: home.folderId, lockId: home.lockId } : n;
    }));
  }

  /** Moves archived items to the Trash, each folder with everything in it. */
  function deleteArchived(items: ItemRef[]) {
    const noteIds = new Set(items.filter((i) => i.type === 'note').map((i) => i.id));
    const folderIds = new Set<string>();
    const entries: BinnedFolder[] = [];
    for (const item of items) {
      const folder = item.type === 'folder' && folders.find((f) => f.id === item.id);
      if (!folder) continue;
      const contents = contentsOf(item.id);
      contents.folderIds.forEach((id) => folderIds.add(id));
      contents.noteIds.forEach((id) => noteIds.add(id));
      const below = folders.filter((f) => contents.folderIds.has(f.id) && f.id !== item.id);
      entries.push({ folders: [folder, ...below], noteIds: [...contents.noteIds], deletedAt: -firstOrder() });
    }
    if (entries.length) setBinFolders((prev) => [...prev, ...entries]);
    setNotes((prev) => prev.filter((n) => !noteIds.has(n.id)));
    setFolders((prev) => prev.filter((f) => !folderIds.has(f.id)));
  }

  /** Puts notes and folders back from the Trash; notes deleted from a folder restored alongside go back into it. */
  function restoreFromTrash(loose: RestoredNote[], binned: { entry: BinnedFolder; notes: RestoredNote[] }[]) {
    const present = new Set(folders.map((f) => f.id));
    const coming = new Set(binned.flatMap((b) => b.entry.folders.map((f) => f.id)));
    const backFolders = binned.flatMap(({ entry }) => {
      const [top, ...below] = entry.folders;
      const parentOk = top.parentId && ((present.has(top.parentId) && !archivedFolderIds.has(top.parentId)) || coming.has(top.parentId));
      return [{ ...top, parentId: parentOk ? top.parentId : null, order: firstOrder() }, ...below].filter((f) => !present.has(f.id));
    });
    const all = [...folders, ...backFolders];
    const ids = new Set(all.map((f) => f.id));
    const usable = (id: string | null) => (id && ids.has(id) && !archivedFolderIds.has(id) ? id : null);
    // Encrypted notes need their lock: it came back with a folder, is still here, or gets a new folder.
    const placer = sealedPlacer(all);
    const placed = [...loose, ...binned.flatMap((b) => b.notes)].map(({ lock, ...n }) => {
      const home = n.sealed ? placer.home(usable(n.folderId), n.lockId, lock) : { folderId: usable(n.folderId), lockId: undefined };
      return { ...n, folderId: home.folderId, lockId: home.lockId, content: n.sealed ? '' : n.content, updatedAt: Date.now(), order: firstOrder() };
    });
    setFolders((prev) => [...prev, ...backFolders, ...placer.made()]);
    setNotes((prev) => [...placed, ...prev]);
    const restoredTops = new Set(binned.map((b) => b.entry.folders[0].id));
    setBinFolders((prev) => prev.filter((b) => !restoredTops.has(b.folders[0].id)));
    setTrashOpen(false);
    if (loose.length === 1 && binned.length === 0) {
      setActiveId(placed[0].id);
      // A restored encrypted note opens with its folder's PIN.
      const lockId = placed[0].lockId;
      if (lockId && store.lockState(lockId) !== 'open') setPinPrompt({ folderId: lockId, mode: 'unlock' });
    }
  }

  /** Anything not already archived can be archived; notes from a locked folder stay encrypted (see noteLockOf). */
  const canArchive = (item: ItemRef) =>
    !archivedFolderIds.has(item.type === 'folder' ? (folders.find((f) => f.id === item.id)?.parentId ?? '') : (notes.find((n) => n.id === item.id)?.folderId ?? ''));

  /**
   * Finds where restored encrypted notes can go so their PIN still opens them: `wanted` if that's under the
   * note's lock, else its locked folder, else (that folder is gone or no longer has that lock) a new folder
   * with the lock it was saved with, which the same PIN opens. Notes with the same lost lock share one new folder.
   */
  function sealedPlacer(all: Folder[]) {
    const made = new Map<string, Folder>();
    const home = (wanted: string | null, lockId: string | undefined, lock: FolderLock | undefined): { folderId: string | null; lockId?: string } => {
      if (!lockId) return { folderId: wanted };
      const lockFolder = all.find((f) => f.id === lockId && f.lock && (!lock || f.lock.salt === lock.salt));
      if (lockFolder && !archivedFolderIds.has(lockFolder.id)) {
        return { folderId: wanted && lockedFolderOf(all, wanted) === lockId ? wanted : lockId, lockId };
      }
      if (!lock) return { folderId: wanted, lockId };
      let folder = made.get(lockId);
      if (!folder) {
        const order = firstOrder();
        const id = crypto.randomUUID();
        folder = { id, name: 'Restored locked notes', parentId: null, createdAt: -order, order, lock };
        made.set(lockId, folder);
      }
      return { folderId: folder.id, lockId: folder.id };
    };
    return { home, made: () => [...made.values()] };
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
        notes={listNotes}
        lockState={store.lockState}
        canLock={canLock}
        canMoveInto={canMoveInto}
        onFolderLock={folderLock}
        folders={listFolders}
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
        onExport={() => downloadBackup(store.saved, folders)}
        onImport={startImport}
        onOpenTrash={() => setTrashOpen(true)}
        onCopyLink={(id) => {
          const link = noteLink(id);
          // Where the clipboard isn't allowed, show the link to copy by hand.
          navigator.clipboard.writeText(link).catch(() => window.prompt('Copy this link to the note:', link));
        }}
        footer={mobile && <div className="sidebar-settings"><SettingsButton open={panel === 'settings'} onToggle={toggleSettings} /></div>}
      />}
      {panel === 'settings' && <SettingsPanel settings={settings} sync={sync} onClose={closePanel} />}
      {trashOpen && (
        <TrashPanel
          tab={panel === 'archive' ? 'archive' : 'trash'}
          onTab={setPanel}
          deleted={store.deleted}
          notes={notes}
          folders={folders}
          binFolders={binFolders}
          lockState={store.lockState}
          onUnarchive={unarchive}
          onDeleteArchived={(items) => {
            // One item gets the usual delete prompt (with Archive's folder choices); several go to the Trash whole.
            if (items.length === 1) {
              setTrashOpen(false);
              setPendingDelete(items[0]);
            } else deleteArchived(items);
          }}
          onClose={closePanel}
          onRestore={restoreFromTrash}
          onForgetFolders={(entries) => {
            const gone = new Set(entries.map((e) => e.folders[0].id));
            setBinFolders((prev) => prev.filter((b) => !gone.has(b.folders[0].id)));
          }}
        />
      )}
      {pinPrompt && (
        <PinDialog
          mode={pinPrompt.mode}
          folderName={folders.find((f) => f.id === pinPrompt.folderId)?.name ?? ''}
          onCancel={cancelPin}
          onSubmit={async (pin) => {
            if (pinPrompt.mode === 'set') await store.addLock(pinPrompt.folderId, pin);
            else if (pinPrompt.mode === 'change') {
              if (!(await store.changePin(pinPrompt.folderId, pin))) return 'Unlock the folder first.';
            }
            else if (!(await store.unlock(pinPrompt.folderId, pin))) return 'Wrong PIN.';
            closePin();
            return null;
          }}
        />
      )}
      {pendingUnlock && (
        <ConfirmDialog
          message={`Remove the PIN from "${folders.find((f) => f.id === pendingUnlock)?.name ?? ''}"?`}
          detail="Its notes, including those archived from it and in the Trash, are no longer encrypted, and anyone using this browser can open them. Locking it again encrypts them all with the new PIN."
          confirmLabel="Remove PIN"
          onConfirm={() => {
            void store.removeLock(pendingUnlock);
            setPendingUnlock(null);
          }}
          onCancel={cancelRemoveLock}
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
          detail={canArchive(pendingDelete) ? `${prompt.detail} Or archive it to put it away without deleting it (it's kept in Trash › Archive).` : prompt.detail}
          confirmLabel={prompt.confirmLabel}
          alternative={
            canArchive(pendingDelete)
              ? {
                  label: 'Archive',
                  onClick: () => {
                    archive(pendingDelete);
                    setPendingDelete(null);
                    setDeleteContents(false);
                  },
                }
              : undefined
          }
          onConfirm={() => {
            remove(pendingDelete, prompt.withContents || (prompt.hasContents && deleteContents));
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
          settingsButton={!mobile && <SettingsButton open={panel === 'settings'} onToggle={toggleSettings} />}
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
            settingsButton={!mobile && <SettingsButton open={panel === 'settings'} onToggle={toggleSettings} />}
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
          settingsButton={!mobile && <SettingsButton open={panel === 'settings'} onToggle={toggleSettings} />}
          historyButton={
            <HistoryButton noteId={activeNote.id} content={activeNote.content} onRestore={(content) => editNote(activeNote.id, content)} />
          }
        />
      ) : (
        <div className="editor-area empty-editor">
          {menuButton && <div className="empty-menu">{menuButton}</div>}
          <SettingsButton open={panel === 'settings'} onToggle={toggleSettings} className="empty-theme-toggle" />
          <p>Select or create a note to get started.</p>
        </div>
      )}
    </div>
  );
}

export default App;
