import { useEffect, useState } from 'react';
import { Icon } from './Icon';

export interface CopyData {
  text: string;
  /** Rich text for apps that paste formatting, e.g. a word processor. */
  html?: string;
}

export async function copyToClipboard({ text, html }: CopyData) {
  if (html && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return;
    } catch {
      // Some browsers refuse rich clipboard items; plain text still works.
    }
  }
  await navigator.clipboard.writeText(text);
}

/** A small copy button that shows a check for a moment once it has copied. */
export function CopyButton({ data, title = 'Copy', className = '', style }: {
  data: () => CopyData;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      className={`copy-btn ${copied ? 'copied' : ''} ${className}`}
      style={style}
      title={copied ? 'Copied' : title}
      aria-label={title}
      // Keep focus (and the selection) where it is.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => void copyToClipboard(data()).then(() => setCopied(true))}
    >
      <Icon name={copied ? 'check' : 'copy'} />
    </button>
  );
}
