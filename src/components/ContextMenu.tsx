import { useEffect, useRef, type ReactNode } from 'react';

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
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOnOutsidePress = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', closeOnOutsidePress);
    window.addEventListener('keydown', closeOnEscape);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('mousedown', closeOnOutsidePress);
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={`context-menu ${layout}`} style={{ left: x, top: y }}>
      {actions.map((action) => (
        <button
          key={action.label}
          className={action.danger ? 'danger' : undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            action.run();
            onClose();
          }}
        >
          {layout === 'list' && <span className="menu-icon">{action.icon}</span>}
          {action.label}
        </button>
      ))}
    </div>
  );
}
