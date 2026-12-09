import { useEffect, useState } from 'react';
import type { CopyFormat } from '../copyFormats';
import { ContextMenu } from './ContextMenu';
import { copyToClipboard, type CopyData } from './CopyButton';
import { Icon } from './Icon';

/**
 * The toolbar's copy button: a click copies the note's text as it is; the arrow beside it opens the
 * "Copy as …" conversions. Shows a check for a moment once something has been copied.
 */
export function CopyMenu({ title, data, formats }: { title: string; data: () => CopyData; formats: () => CopyFormat[] }) {
  const [copied, setCopied] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; formats: CopyFormat[] } | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = (what: CopyData | Promise<CopyData>) =>
    void Promise.resolve(what)
      .then(copyToClipboard)
      .then(() => setCopied(true));

  return (
    <div className="split-tool">
      <button
        className={`tool-btn ${copied ? 'copied' : ''}`}
        title={copied ? 'Copied' : title}
        aria-label={title}
        // Keep focus (and the selection) where it is.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => copy(data())}
      >
        <Icon name={copied ? 'check' : 'copy'} />
      </button>
      <button
        className={`tool-btn split-arrow ${menu ? 'open' : ''}`}
        title="Copy as…"
        aria-label="Copy as"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          if (menu) return setMenu(null);
          const rect = e.currentTarget.parentElement!.getBoundingClientRect();
          setMenu({ x: rect.left, y: rect.bottom + 4, formats: formats() });
        }}
      >
        <Icon name="chevron-down" />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          actions={menu.formats.map((f) => ({ label: f.label, title: f.title, divider: f.divider, run: () => copy(f.copy()) }))}
        />
      )}
    </div>
  );
}
