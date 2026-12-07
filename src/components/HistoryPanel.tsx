import { useCallback, useEffect, useMemo, useState } from 'react';
import { diffStats, lineDiff } from '../history/lineDiff';
import { addVersion, listVersions, type Version } from '../history/versionStore';
import { renderMarkdown } from '../markdownRender';
import { parseSketch, sketchSvg } from '../sketch';
import { titleOf } from '../noteText';
import { Icon } from './Icon';

interface HistoryProps {
  noteId: string;
  content: string;
  onRestore: (content: string) => void;
  /** JSON and plain-text notes: previews show the text as it is rather than rendered Markdown. */
  plain?: boolean;
  /** Sketch notes: versions are shown as drawings, with no line-by-line change log. */
  sketch?: boolean;
}

/** Toolbar button that opens the note's version history. */
export function HistoryButton(props: HistoryProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button className={`tool-btn ${open ? 'open' : ''}`} title="Version history" onClick={() => setOpen((o) => !o)}>
        <Icon name="history" />
      </button>
      {open && <HistoryPanel {...props} onClose={close} />}
    </>
  );
}

function when(at: number) {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  const sameYear = date.getFullYear() === today.getFullYear();
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' })}, ${time}`;
}

function HistoryPanel({ noteId, content, onRestore, plain = false, sketch = false, onClose }: HistoryProps & { onClose: () => void }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [selected, setSelected] = useState<Version | null>(null);
  const [view, setView] = useState<'changes' | 'preview'>(sketch ? 'preview' : 'changes');

  useEffect(() => {
    let live = true;
    void listVersions(noteId).then((list) => {
      if (!live) return;
      // Hide versions identical to what's on screen now.
      // An encrypted record (kept for the Trash) has no text to show.
      const shown = list.filter((v) => v.content !== content && !v.sealed);
      setVersions(shown);
      setSelected(shown[0] ?? null);
    });
    return () => {
      live = false;
    };
    // Load once per note; edits while the panel is open don't reshuffle the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  useEffect(() => {
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  // Changes from the selected version to the current note.
  const diff = useMemo(() => (selected ? lineDiff(selected.content, content) : []), [selected, content]);

  async function restore(version: Version) {
    // Keep what's being replaced, so a restore can itself be undone from history.
    await addVersion(noteId, content);
    onRestore(version.content);
    onClose();
  }

  return (
    <>
      <div className="settings-backdrop" onMouseDown={onClose} />
      <aside className="settings-panel history-panel" aria-label="Version history">
        <header className="settings-header">
          <h2>Version history</h2>
          <button className="square-btn" title="Close history" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <p className="history-hint">
          Saved in this browser as you edit: the note as it was before each editing session, then a snapshot every few
          minutes while you work.
        </p>

        {versions === null ? null : versions.length === 0 ? (
          <p className="history-empty">No earlier versions yet. They appear here once you edit this note.</p>
        ) : (
          <div className="history-body">
            <ul className="history-list">
              {versions.map((v) => {
                const stats = diffStats(lineDiff(v.content, content));
                return (
                  <li key={v.id}>
                    <button className={selected?.id === v.id ? 'selected' : ''} onClick={() => setSelected(v)}>
                      <span className="history-when">{when(v.at)}</span>
                      <span className="history-title">{titleOf(v.content)}</span>
                      <span className="history-stats">
                        {stats.added > 0 && <span className="added">+{stats.added}</span>}
                        {stats.removed > 0 && <span className="removed">−{stats.removed}</span>}
                        <span className="history-stats-label">lines vs now</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {selected && (
              <div className="history-detail">
                <div className="history-detail-bar">
                  {!sketch && (
                    <div className="segmented small">
                      <button className={view === 'changes' ? 'selected' : ''} onClick={() => setView('changes')}>
                        Change log
                      </button>
                      <button className={view === 'preview' ? 'selected' : ''} onClick={() => setView('preview')}>
                        Preview
                      </button>
                    </div>
                  )}
                  <button className="history-restore" onClick={() => void restore(selected)}>
                    <Icon name="undo" />
                    Restore this version
                  </button>
                </div>
                {view === 'changes' ? (
                  <pre className="history-diff">
                    {diff.map((line, i) => (
                      <div key={i} className={`diff-${line.kind}`}>
                        <span className="diff-sign">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span>
                        {line.text || ' '}
                      </div>
                    ))}
                  </pre>
                ) : (
                  sketch ? (
                    <div className="history-preview history-sketch" dangerouslySetInnerHTML={{ __html: sketchSvg(parseSketch(selected.content)) }} />
                  ) : plain ? (
                    <pre className="history-preview history-raw">{selected.content}</pre>
                  ) : (
                    <div className="history-preview markdown-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(selected.content) }} />
                  )
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
