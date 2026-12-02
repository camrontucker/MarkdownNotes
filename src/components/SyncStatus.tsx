import { describeSync, type FolderSync } from '../useFolderSync';

/** A one-line status at the bottom of the sidebar; shown only once a folder is set up. */
export function SyncStatusBar({ sync }: { sync: FolderSync }) {
  const { status } = sync;
  if (status.state === 'off' || status.state === 'unsupported') return null;
  if (status.state === 'needs-permission') {
    return (
      <button className="sync-status warn" onClick={() => void sync.grantAccess()}>
        <span className="sync-dot" /> Resume syncing to "{status.folder}"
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
