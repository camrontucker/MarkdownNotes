import { useState, type ReactNode } from 'react';
import { useStoredString } from '../storage';
import { Icon } from './Icon';

/**
 * A note's toolbar on a phone: a top bar with only a switch for the tools, the view buttons and the lock;
 * under it, when switched on (remembered), a row of the common tools; and, when there are more, a button
 * that expands a panel with the rest, wrapped onto rows. Goes inside `.editor-toolbar.mobile`.
 */
export function MobileToolbar({ menu, views, common, more, onToggle, locked = false, onLock }: {
  /** The button that opens the notes list, at the far left of the top bar. */
  menu?: ReactNode;
  /** The view buttons (editor, preview) at the right of the top bar. */
  views?: ReactNode;
  common: ReactNode;
  /** The rest of the tools; none, no expand button. */
  more?: ReactNode;
  /** Before the tools show, hide or expand (e.g. to close an open menu). */
  onToggle?: () => void;
  /** Read only: no tools switch, and no tools however they were left. */
  locked?: boolean;
  /** Locks or unlocks the note; with it, a lock button after the view buttons. */
  onLock?: () => void;
}) {
  const [toolsShown, setToolsShown] = useStoredString('mdnotes.mobileTools', 'hidden');
  const [expanded, setExpanded] = useState(false);
  const showing = toolsShown === 'shown' && !locked;
  // Buttons here don't take the focus, so the caret stays where it was in the note.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  return (
    <>
      <div className="mobile-bar">
        {menu}
        {menu && !locked && <span className="mobile-bar-sep" aria-hidden="true" />}
        {!locked && (
          <button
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
          </button>
        )}
        <div className="toolbar-right">
          {views}
          {onLock && (
            <button
              className={`tool-btn ${locked ? 'open' : ''}`}
              title={locked ? 'Locked (read only): unlock to edit' : 'Lock (read only)'}
              aria-pressed={locked}
              onMouseDown={keepFocus}
              onClick={() => {
                onToggle?.();
                onLock();
              }}
            >
              <Icon name={locked ? 'lock' : 'unlock'} />
            </button>
          )}
        </div>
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
