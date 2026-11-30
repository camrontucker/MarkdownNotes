import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Sidebar } from './components/Sidebar';
import { Editor } from './components/Editor';
import { loadNotes, saveNotes } from './storage';
import { useTheme } from './useTheme';
import type { Note } from './types';
import './App.css';

function deriveTitle(content: string): string {
  const firstLine = content.split('\n').find((l) => l.trim().length > 0) ?? '';
  return firstLine.replace(/^#+\s*/, '').trim().slice(0, 80);
}

function makeNote(): Note {
  const now = Date.now();
  return {
    id: uuidv4(),
    title: '',
    content: '# Untitled\n\n',
    createdAt: now,
    updatedAt: now,
  };
}

function App() {
  const [notes, setNotes] = useState<Note[]>(() => {
    const existing = loadNotes();
    return existing.length > 0 ? existing : [makeNote()];
  });
  const [activeId, setActiveId] = useState<string | null>(() => notes[0]?.id ?? null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  const activeNote = notes.find((n) => n.id === activeId) ?? null;

  function handleNew() {
    const note = makeNote();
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

  return (
    <div className="app">
      <Sidebar
        notes={notes}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={handleNew}
        onDelete={handleDelete}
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
