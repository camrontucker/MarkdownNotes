import { describeSync, type FolderSync } from '../useFolderSync';

/** Settings section for saving notes to a folder that a cloud drive (OneDrive, Google Drive, …) syncs. */
export function StorageSettings({ sync }: { sync: FolderSync }) {
  const { status } = sync;
  const connected = status.state !== 'off' && status.state !== 'unsupported';

  return (
    <section className="settings-section">
      <h3>Storage</h3>
      <p className="settings-text">
        Notes are always saved in this browser. To also keep them in your cloud storage, choose a folder inside your
        OneDrive, Google Drive, Dropbox or iCloud Drive folder; the app keeps <code>{sync.fileName}</code> there up to
        date and your drive's app uploads it. Choose the same folder on your other computers to share notes between them.
      </p>
      <p className={`settings-status ${status.state}`}>{describeSync(status)}</p>
      {status.state !== 'unsupported' && (
        <div className="settings-buttons">
          {status.state === 'needs-permission' && (
            <button className="primary" onClick={() => void sync.grantAccess()}>
              Resume syncing
            </button>
          )}
          <button className={connected ? '' : 'primary'} onClick={() => void sync.chooseFolder()}>
            {connected ? 'Change folder…' : 'Choose folder…'}
          </button>
          {connected && status.state !== 'needs-permission' && <button onClick={() => void sync.syncNow()}>Sync now</button>}
          {connected && <button onClick={() => void sync.disconnect()}>Stop syncing</button>}
        </div>
      )}
    </section>
  );
}
