import { useState } from 'react';
import type { Sync } from '../useSync';
import { Icon } from './Icon';
import { ProviderIcon } from './ProviderIcon';

/**
 * A banner across the top when syncing has stopped for lack of a sign-in (or is about to).
 * Browsers only allow the sign-in popup from a click, so the banner's button is that click.
 */
export function SyncBanner({ sync }: { sync: Sync }) {
  const { status, kind, expiresSoon } = sync;
  const stopped = status.state === 'needs-permission';
  const reason = stopped ? 'stopped' : expiresSoon ? 'expiring' : null;
  // Closing hides it until the reason changes (e.g. "expiring" becomes "stopped").
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!reason || dismissed === reason || status.state === 'off') return null;

  const place = status.place;
  const folder = kind === 'folder';
  const message = stopped
    ? folder
      ? `Syncing to ${place} is paused until you allow access again.`
      : `Your ${place} sign-in has expired, so syncing is paused. Your notes are still saved in this browser.`
    : `Your ${place} sign-in expires in a few minutes. Sign in again to keep syncing.`;

  return (
    <div className={`sync-banner ${stopped ? 'stopped' : ''}`} role="status">
      <ProviderIcon kind={kind} size={16} />
      <span className="sync-banner-text">{message}</span>
      <button className="sync-banner-action" data-signin onClick={() => void sync.resume()}>
        {folder ? 'Allow access' : 'Sign in'}
      </button>
      <button className="sync-banner-close" title="Dismiss" aria-label="Dismiss" onClick={() => setDismissed(reason)}>
        <Icon name="x" />
      </button>
    </div>
  );
}
