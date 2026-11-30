import type { Note } from '../types';

interface SidebarProps {
  notes: Note[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}

function titleFor(note: Note): string {
  return note.title.trim() || 'Untitled';
}

function previewFor(note: Note): string {
  const firstLine = note.content.split('\n').find((l) => l.trim().length > 0) ?? '';
  return firstLine.replace(/^#+\s*/, '').slice(0, 60);
}

export function Sidebar({ notes, activeId, onSelect, onNew, onDelete }: SidebarProps) {
  const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <h1>Notes</h1>
        <button className="new-note-btn" onClick={onNew} title="New note">
          +
        </button>
      </div>
      <div className="note-list">
        {sorted.length === 0 && <div className="empty-state">No notes yet</div>}
        {sorted.map((note) => (
          <div
            key={note.id}
            className={`note-item ${note.id === activeId ? 'active' : ''}`}
            onClick={() => onSelect(note.id)}
          >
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
        ))}
      </div>
    </div>
  );
}
