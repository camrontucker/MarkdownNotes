import type { Note } from '../types';

interface SidebarProps {
  notes: Note[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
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

export function Sidebar({
  notes,
  activeId,
  onSelect,
  onNew,
  onDelete,
  collapsed,
  onToggleCollapsed,
}: SidebarProps) {
  const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt);

  if (collapsed) {
    return (
      <div className="sidebar collapsed">
        <button className="collapse-toggle-btn" onClick={onToggleCollapsed} title="Expand sidebar">
          »
        </button>
        <button className="new-note-btn collapsed-new-btn" onClick={onNew} title="New note">
          +
        </button>
      </div>
    );
  }

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <h1>Notes</h1>
        <div className="sidebar-header-actions">
          <button className="new-note-btn" onClick={onNew} title="New note">
            +
          </button>
          <button className="collapse-toggle-btn" onClick={onToggleCollapsed} title="Collapse sidebar">
            «
          </button>
        </div>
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
