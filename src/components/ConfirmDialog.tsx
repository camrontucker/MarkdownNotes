import { useEffect, useRef } from 'react';

interface ConfirmDialogProps {
  message: string;
  detail?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Extra options shown above the buttons, e.g. a checkbox. */
  children?: React.ReactNode;
  /** Another choice, shown between Cancel and the confirm button (which stays the default). */
  alternative?: { label: string; onClick: () => void };
}

/** Modal yes/no prompt; Escape or a backdrop click cancels, Enter confirms. */
export function ConfirmDialog({ message, detail, confirmLabel, onConfirm, onCancel, children, alternative }: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
    const cancelOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', cancelOnEscape);
    return () => window.removeEventListener('keydown', cancelOnEscape);
  }, [onCancel]);

  return (
    <div className="dialog-backdrop" onMouseDown={onCancel}>
      <div className="dialog" role="alertdialog" aria-label={message} onMouseDown={(e) => e.stopPropagation()}>
        <p className="dialog-message">{message}</p>
        {detail && <p className="dialog-detail">{detail}</p>}
        {children}
        <div className="dialog-actions">
          <button onClick={onCancel}>Cancel</button>
          {alternative && <button onClick={alternative.onClick}>{alternative.label}</button>}
          <button ref={confirmRef} className="danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
