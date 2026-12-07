import { useEffect, useRef, useState } from 'react';
import { PIN_PATTERN } from '../vault';

interface PinDialogProps {
  /** set: choose a PIN for the folder (asked twice); change: choose a new one (asked twice); unlock: enter it. */
  mode: 'set' | 'unlock' | 'change';
  folderName: string;
  /** Resolves to an error to show, or null when done. */
  onSubmit: (pin: string) => Promise<string | null>;
  onCancel: () => void;
}

/** Asks for a folder's 4–6 digit PIN. */
export function PinDialog({ mode, folderName, onSubmit, onCancel }: PinDialogProps) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  /** A new PIN is being chosen (asked twice). */
  const choosing = mode !== 'unlock';
  const text = {
    set: { title: `Lock "${folderName}"`, submit: 'Lock folder', busy: 'Locking…' },
    change: { title: `Change the PIN of "${folderName}"`, submit: 'Change PIN', busy: 'Changing…' },
    unlock: { title: `Unlock "${folderName}"`, submit: 'Unlock', busy: 'Unlocking…' },
  }[mode];

  useEffect(() => {
    first.current?.focus();
    const cancelOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', cancelOnEscape);
    return () => window.removeEventListener('keydown', cancelOnEscape);
  }, [onCancel]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!PIN_PATTERN.test(pin)) return setError('The PIN is 4 to 6 digits.');
    if (choosing && pin !== again) return setError('The two PINs are different.');
    setBusy(true);
    setError('');
    const problem = await onSubmit(pin);
    setBusy(false);
    if (problem) {
      setError(problem);
      setPin('');
      first.current?.focus();
    }
  }

  const digits = (set: (value: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, '').slice(0, 6));
  const field = { type: 'password', inputMode: 'numeric', autoComplete: 'off', maxLength: 6, className: 'pin-input' } as const;

  return (
    <div className="dialog-backdrop" onMouseDown={onCancel}>
      <form className="dialog pin-dialog" role="dialog" aria-label={`PIN for ${folderName}`} onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <p className="dialog-message">{text.title}</p>
        {mode === 'set' && (
          <p className="dialog-detail">
            Its notes are encrypted with this PIN, here and in synced copies. If you forget it, they can't be recovered. Their
            version history is removed.
          </p>
        )}
        {mode === 'change' && (
          <p className="dialog-detail">
            Its notes, the notes archived from it and those in the Trash are encrypted again with the new PIN. The old PIN
            stops working, here and on your other devices once they sync. If you forget the new one, they can't be recovered.
          </p>
        )}
        <label className="pin-field">
          <span>{choosing ? 'New PIN (4–6 digits)' : 'PIN'}</span>
          <input ref={first} {...field} value={pin} onChange={digits(setPin)} disabled={busy} />
        </label>
        {choosing && (
          <label className="pin-field">
            <span>Enter it again</span>
            <input {...field} value={again} onChange={digits(setAgain)} disabled={busy} />
          </label>
        )}
        {error && <p className="pin-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? text.busy : text.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
