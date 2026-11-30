import { useEffect, type ReactNode } from 'react';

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
  onClose: () => void;
}

export function ContextMenu({ x, y, actions, onClose }: ContextMenuProps) {
  useEffect(() => {
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('click', onClose);
    window.addEventListener('keydown', closeOnEscape);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('click', onClose);
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  return (
    <div className="context-menu" style={{ left: x, top: y }}>
      {actions.map((action) => (
        <button
          key={action.label}
          className={action.danger ? 'danger' : undefined}
          onClick={() => {
            action.run();
            onClose();
          }}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
