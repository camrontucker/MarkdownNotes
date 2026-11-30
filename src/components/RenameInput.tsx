import { useEffect, useRef, useState } from 'react';

interface RenameInputProps {
  initial: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

export function RenameInput({ initial, onCommit, onCancel }: RenameInputProps) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const commit = () => (value.trim() ? onCommit(value.trim()) : onCancel());

  useEffect(() => ref.current?.select(), []);

  return (
    <input
      ref={ref}
      className="rename-input"
      value={value}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') onCancel();
      }}
    />
  );
}
