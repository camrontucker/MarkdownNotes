import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Popover } from './Popover';

export interface MenuAction {
  label: string;
  icon?: ReactNode;
  /** A tooltip saying more than the label. */
  title?: string;
  danger?: boolean;
  /** Either an action to run, or a submenu that opens to the side on hover. */
  run?: () => void;
  submenu?: MenuAction[];
  /** Shows the action's effect while hovered; `onPreviewEnd` undoes it. */
  preview?: () => void;
  /** Marks the item as the current choice, e.g. the color at the caret. */
  active?: boolean;
  /** A line above the item, setting it apart from the ones before. */
  divider?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  actions: MenuAction[];
  /** Grid shows each action as its label only, e.g. an emoji picker. */
  layout?: 'list' | 'grid';
  onClose: () => void;
  onPreviewEnd?: () => void;
}

interface MenuItemsProps {
  actions: MenuAction[];
  layout: 'list' | 'grid';
  onClose: () => void;
  onPreviewEnd?: () => void;
}

/**
 * A submenu opens to the right of its item; to the left when there's no room on the right; and below
 * the item, over the menu, when there's room on neither side.
 */
function Submenu({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || el.getBoundingClientRect().right <= window.innerWidth - 8) return;
    el.classList.add('flip');
    if (el.getBoundingClientRect().left < 8) el.classList.replace('flip', 'below');
  }, []);
  return (
    <div ref={ref} className="context-menu list submenu">
      {children}
    </div>
  );
}

function MenuItems({ actions, layout, onClose, onPreviewEnd }: MenuItemsProps) {
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
  return actions.map((action) => (
    <div
      key={action.label}
      className={`menu-entry ${action.divider ? 'divided' : ''}`}
      onMouseEnter={() => {
        setOpenSubmenu(action.submenu ? action.label : null);
        action.preview?.();
      }}
      onMouseLeave={() => action.preview && onPreviewEnd?.()}
    >
      <button
        className={`${action.danger ? 'danger' : ''} ${openSubmenu === action.label ? 'open' : ''} ${action.active ? 'active' : ''}`}
        title={action.title}
        onClick={() => {
          if (action.submenu) return setOpenSubmenu(action.label);
          action.run?.();
          onClose();
        }}
      >
        {layout === 'list' && <span className="menu-icon">{action.icon}</span>}
        {action.label}
        {action.active && <span className="menu-check">✓</span>}
        {action.submenu && <span className="submenu-arrow">›</span>}
      </button>
      {action.submenu && openSubmenu === action.label && (
        <Submenu>
          <MenuItems actions={action.submenu} layout="list" onClose={onClose} onPreviewEnd={onPreviewEnd} />
        </Submenu>
      )}
    </div>
  ));
}

export function ContextMenu({ x, y, actions, layout = 'list', onClose, onPreviewEnd }: ContextMenuProps) {
  return (
    <Popover x={x} y={y} className={`context-menu ${layout}`} onClose={onClose}>
      <MenuItems actions={actions} layout={layout} onClose={onClose} onPreviewEnd={onPreviewEnd} />
    </Popover>
  );
}
