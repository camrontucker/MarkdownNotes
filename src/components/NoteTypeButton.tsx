import { useState } from 'react';
import { NOTE_TYPES, typeInfo } from '../noteText';
import type { NoteType } from '../types';
import { ContextMenu } from './ContextMenu';
import { Icon } from './Icon';

/**
 * Toolbar button showing the note's kind; its menu changes it (the text is kept as it is). A sketch's text
 * is stroke data, so a note only switches to or from Sketch while it's empty.
 */
export function NoteTypeButton({ type, empty, onChange }: { type: NoteType; empty: boolean; onChange: (type: NoteType) => void }) {
  const choices = NOTE_TYPES.filter((t) => empty || t.id === type || (type !== 'sketch' && t.id !== 'sketch'));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const info = typeInfo(type);
  return (
    <>
      <button
        className={`tool-btn menu-btn note-type-btn ${menu ? 'open' : ''}`}
        title={`Note type: ${info.label}`}
        onClick={(e) => {
          if (menu) return setMenu(null);
          const rect = e.currentTarget.getBoundingClientRect();
          setMenu({ x: rect.left, y: rect.bottom + 4 });
        }}
      >
        <Icon name={info.icon} />
        <span className="chevron">
          <Icon name="chevron-down" />
        </span>
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          actions={choices.map((t) => ({
            label: t.label,
            icon: <Icon name={t.icon} />,
            active: t.id === type,
            run: () => onChange(t.id),
          }))}
        />
      )}
    </>
  );
}
