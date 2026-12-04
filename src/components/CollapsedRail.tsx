import type { ReactNode } from 'react';
import type { TreeEntry } from '../folderTree';
import { noteTitle } from '../noteText';
import { NoteBadge } from './NoteBadge';
import { Icon } from './Icon';

interface CollapsedRailProps {
  entries: TreeEntry[];
  activeId: string | null;
  openFolderIds: Set<string>;
  onExpand: () => void;
  onNewNote: () => void;
  onSelectNote: (id: string) => void;
  onOpenFolder: (id: string) => void;
  /** Pinned to the bottom of the rail, e.g. the settings button on phones. */
  footer?: ReactNode;
}

export function CollapsedRail({
  entries,
  activeId,
  openFolderIds,
  onExpand,
  onNewNote,
  onSelectNote,
  onOpenFolder,
  footer,
}: CollapsedRailProps) {
  return (
    <div className="sidebar collapsed">
      <button className="square-btn" onClick={onExpand} title="Show sidebar">
        <Icon name="sidebar" />
      </button>
      <button className="new-note-btn" onClick={onNewNote} title="New note">
        +
      </button>
      <div className="rail-items">
        {entries.map((entry) =>
          entry.type === 'folder' ? (
            <button
              key={entry.folder.id}
              className="rail-btn folder-icon"
              title={entry.folder.name}
              onClick={() => onOpenFolder(entry.folder.id)}
            >
              <Icon name={openFolderIds.has(entry.folder.id) ? 'folder-open' : 'folder'} />
            </button>
          ) : (
            <button
              key={entry.note.id}
              className={`rail-btn note-icon ${entry.note.id === activeId ? 'active' : ''}`}
              title={noteTitle(entry.note)}
              onClick={() => onSelectNote(entry.note.id)}
            >
              <NoteBadge note={entry.note} />
            </button>
          )
        )}
      </div>
      {footer && <div className="rail-footer">{footer}</div>}
    </div>
  );
}
