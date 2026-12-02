import { describeSync, type Sync } from '../useSync';

/** A one-line status at the bottom of the sidebar; shown only once a folder is set up. */
export function SyncStatusBar({ sync }: { sync: Sync }) {
  const { status } = sync;
  if (status.state === 'off') return null;
  if (status.state === 'needs-permission') {
    return (
      <button className="sync-status warn" onClick={() => void sync.resume()}>
        <span className="sync-dot" /> Resume syncing to {status.place}
      </button>
    );
  }
  return (
    <button
      className={`sync-status ${status.state === 'error' ? 'error' : ''}`}
      title={`${describeSync(status)} — click to sync now`}
      onClick={() => void sync.syncNow()}
    >
      <span className="sync-dot" /> {describeSync(status)}
    </button>
  );
}
