import type { ReactNode } from 'react';
import { Popover } from './Popover';

export interface MenuAction {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  run: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  actions: MenuAction[];
  /** Grid shows each action as its label only, e.g. an emoji picker. */
  layout?: 'list' | 'grid';
  onClose: () => void;
}

export function ContextMenu({ x, y, actions, layout = 'list', onClose }: ContextMenuProps) {
  return (
    <Popover x={x} y={y} className={`context-menu ${layout}`} onClose={onClose}>
      {actions.map((action) => (
        <button
          key={action.label}
          className={action.danger ? 'danger' : undefined}
          onClick={() => {
            action.run();
            onClose();
          }}
        >
          {layout === 'list' && <span className="menu-icon">{action.icon}</span>}
          {action.label}
        </button>
      ))}
    </Popover>
  );
}
