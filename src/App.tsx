import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Sidebar } from './components/Sidebar';
import { Editor } from './components/Editor';
import { loadFolders, loadNotes, saveFolders, saveNotes } from './storage';
import { useTheme } from './useTheme';
import { wouldCreateCycle } from './folderTree';
import type { Folder, Note } from './types';
import './App.css';

function deriveTitle(content: string): string {
  const firstLine = content.split('\n').find((l) => l.trim().length > 0) ?? '';
  return firstLine.replace(/^#+\s*/, '').trim().slice(0, 80);
}

function withRenamedHeading(content: string, newTitle: string): string {
  const lines = content.split('\n');
  const firstNonEmptyIndex = lines.findIndex((l) => l.trim().length > 0);
  if (firstNonEmptyIndex === -1) {
    return `# ${newTitle}\n\n${content}`;
  }
  const line = lines[firstNonEmptyIndex];
  const headingMatch = line.match(/^(#+\s*)/);
  if (headingMatch) {
    lines[firstNonEmptyIndex] = `${headingMatch[1]}${newTitle}`;
  } else {
    lines.splice(firstNonEmptyIndex, 0, `# ${newTitle}`, '');
  }
  return lines.join('\n');
}

function makeNote(folderId: string | null): Note {
  const now = Date.now();
  return {
    id: uuidv4(),
    title: '',
    content: '# Untitled\n\n',
    folderId,
    createdAt: now,
    updatedAt: now,
  };
}

function App() {
  const [notes, setNotes] = useState<Note[]>(() => {
    const existing = loadNotes();
    return existing.length > 0 ? existing : [makeNote(null)];
  });
  const [folders, setFolders] = useState<Folder[]>(() => loadFolders());
  const [activeId, setActiveId] = useState<string | null>(() => notes[0]?.id ?? null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  useEffect(() => {
    saveFolders(folders);
  }, [folders]);

  const activeNote = notes.find((n) => n.id === activeId) ?? null;

  function handleNew(folderId: string | null) {
    const note = makeNote(folderId);
    setNotes((prev) => [note, ...prev]);
    setActiveId(note.id);
  }

  function handleSelect(id: string) {
    setActiveId(id);
  }

  function handleDelete(id: string) {
    setNotes((prev) => {
      const remaining = prev.filter((n) => n.id !== id);
      if (id === activeId) {
        setActiveId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
  }

  function handleMoveNote(noteId: string, folderId: string | null) {
    setNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, folderId } : n)));
  }

  function handleRenameNote(id: string, newTitle: string) {
    setNotes((prev) =>
      prev.map((n) =>
        n.id === id
          ? { ...n, content: withRenamedHeading(n.content, newTitle), title: newTitle, updatedAt: Date.now() }
          : n
      )
    );
  }

  function handleMoveFolder(folderId: string, targetFolderId: string | null) {
    if (wouldCreateCycle(folders, folderId, targetFolderId)) return;
    setFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, parentId: targetFolderId } : f)));
  }

  function handleContentChange(content: string) {
    if (!activeId) return;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === activeId
          ? { ...n, content, title: deriveTitle(content), updatedAt: Date.now() }
          : n
      )
    );
  }

  function handleNewFolder(parentId: string | null) {
    const folder: Folder = { id: uuidv4(), name: 'New Folder', parentId, createdAt: Date.now() };
    setFolders((prev) => [...prev, folder]);
    return folder.id;
  }

  function handleRenameFolder(id: string, name: string) {
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name } : f)));
  }

  function handleDeleteFolder(id: string) {
    const folder = folders.find((f) => f.id === id);
    const parentId = folder?.parentId ?? null;
    setFolders((prev) =>
      prev.filter((f) => f.id !== id).map((f) => (f.parentId === id ? { ...f, parentId } : f))
    );
    setNotes((prev) => prev.map((n) => (n.folderId === id ? { ...n, folderId: parentId } : n)));
  }

  return (
    <div className="app">
      <Sidebar
        notes={notes}
        folders={folders}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={handleNew}
        onDelete={handleDelete}
        onMoveNote={handleMoveNote}
        onRenameNote={handleRenameNote}
        onMoveFolder={handleMoveFolder}
        onNewFolder={handleNewFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((c) => !c)}
      />
      {activeNote ? (
        <Editor
          content={activeNote.content}
          onChange={handleContentChange}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <div className="editor-area empty-editor">
          <button className="theme-toggle-btn empty-theme-toggle" title="Toggle theme" onClick={toggleTheme}>
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          <p>Select or create a note to get started.</p>
        </div>
      )}
    </div>
  );
}

export default App;
