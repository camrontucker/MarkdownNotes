import { describeSync, type Sync } from '../useSync';
import { ProviderIcon } from './ProviderIcon';

/** A one-line status at the bottom of the sidebar; shown only once storage is connected. */
export function SyncStatusBar({ sync }: { sync: Sync }) {
  const { status, kind } = sync;
  if (status.state === 'off') return null;
  const tone = status.state === 'needs-permission' ? 'warn' : status.state === 'error' ? 'error' : '';
  return (
    <button
      className={`sync-status ${tone}`}
      title={status.state === 'needs-permission' ? 'Click to sign in again' : `${describeSync(status)} — click to sync now`}
      onClick={() => void (status.state === 'needs-permission' ? sync.resume() : sync.syncNow())}
    >
      <span className="sync-badge">
        <ProviderIcon kind={kind} size={14} />
        <span className="sync-dot" />
      </span>
      {status.state === 'needs-permission' ? `Resume syncing to ${status.place}` : describeSync(status)}
    </button>
  );
}
