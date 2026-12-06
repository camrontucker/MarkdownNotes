import { useState, type ReactNode } from 'react';
import { useStoredString } from '../storage';
import { Icon } from './Icon';

/**
 * A note's toolbar on a phone: a top bar with only a switch for the tools and the view buttons; under it,
 * when switched on (remembered), a row of the common tools; and, when there are more, a button that
 * expands a panel with the rest, wrapped onto rows. Goes inside `.editor-toolbar.mobile`.
 */
export function MobileToolbar({ menu, views, common, more, onToggle, noTools = false }: {
  /** No tools (a read-only view): no switch, and no tools row however it was left. */
  noTools?: boolean;
  /** The button that opens the notes list, at the far left of the top bar. */
  menu?: ReactNode;
  /** The view buttons (editor, preview) at the right of the top bar. */
  views?: ReactNode;
  common: ReactNode;
  /** The rest of the tools; none, no expand button. */
  more?: ReactNode;
  /** Before the tools show, hide or expand (e.g. to close an open menu). */
  onToggle?: () => void;
}) {
  const [toolsShown, setToolsShown] = useStoredString('mdnotes.mobileTools', 'hidden');
  const [expanded, setExpanded] = useState(false);
  const showing = toolsShown === 'shown' && !noTools;
  // Buttons here don't take the focus, so the caret stays where it was in the note.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  return (
    <>
      <div className="mobile-bar">
        {menu}
        {!noTools && <button
          className={`tool-btn ${showing ? 'open' : ''}`}
          title={showing ? 'Hide toolbar' : 'Show toolbar'}
          aria-pressed={showing}
          onMouseDown={keepFocus}
          onClick={() => {
            onToggle?.();
            setToolsShown(showing ? 'hidden' : 'shown');
          }}
        >
          <Icon name="sliders" />
        </button>}
        <div className="toolbar-right">{views}</div>
      </div>
      {showing && (
        <div className="mobile-tools">
          <div className="mobile-tools-row">
            {common}
            {more && (
              <button
                className={`tool-btn tools-expander ${expanded ? 'open' : ''}`}
                title={expanded ? 'Fewer tools' : 'More tools'}
                aria-expanded={expanded}
                onMouseDown={keepFocus}
                onClick={() => {
                  onToggle?.();
                  setExpanded(!expanded);
                }}
              >
                <Icon name="chevron-down" />
              </button>
            )}
          </div>
          {more && expanded && <div className="mobile-tools-more">{more}</div>}
        </div>
      )}
    </>
  );
}
