import { useEffect, useRef, useState } from 'react';

/**
 * A text box that edits a value in place: Enter or clicking away saves, Esc cancels.
 * Sized to its text so it sits in a row like the text it replaces.
 */
export function InlineEdit({ value, onCommit, onCancel, className = '', label }: {
  value: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
  className?: string;
  label: string;
}) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save && text !== value) onCommit(text);
    else onCancel();
  };
  return (
    <input
      ref={ref}
      className={`inline-edit ${className}`}
      aria-label={label}
      value={text}
      size={Math.max(4, text.length + 1)}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  );
}
