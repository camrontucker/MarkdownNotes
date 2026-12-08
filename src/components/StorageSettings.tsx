import { useState } from 'react';
import { CLOUD_PROVIDERS } from '../sync/cloudProviders';
import { cloudAvailable } from '../sync/oauth';
import { describeSync, type Sync } from '../useSync';
import { Icon } from './Icon';
import { ProviderIcon } from './ProviderIcon';

/** Settings section for keeping notes in the user's own storage as well as the browser. */
export function StorageSettings({ sync }: { sync: Sync }) {
  const { status, kind } = sync;
  const connected = kind !== null;
  const cloudOk = cloudAvailable();
  const [help, setHelp] = useState(false);

  return (
    <section className="settings-section" id="settings-storage">
      <div className="settings-title">
        <h3>Storage</h3>
        <button
          className={`settings-help-btn ${help ? 'open' : ''}`}
          title="About storage"
          aria-expanded={help}
          aria-controls="storage-help"
          onClick={() => setHelp((h) => !h)}
        >
          <Icon name="help" />
        </button>
      </div>
      {help ? (
        <p className="settings-text settings-help" id="storage-help">
          Notes are always saved in this browser. To keep them in your own storage too, and share them between devices,
          connect one of these. The app keeps a single <code>{sync.fileName}</code> file there up to date.
        </p>
      ) : (
        !connected && <p className="settings-text">Sync to your own storage to use notes on other devices.</p>
      )}
      <p className={`settings-status ${status.state}`}>
        <ProviderIcon kind={kind} />
        {describeSync(status)}
      </p>

      {connected ? (
        <div className="settings-buttons">
          {status.state === 'needs-permission' && (
            <button className="primary" data-signin onClick={() => void sync.resume()}>
              <Icon name="log-in" />
              {kind === 'folder' ? 'Resume syncing' : 'Sign in again'}
            </button>
          )}
          {status.state !== 'needs-permission' && (
            <button onClick={() => void sync.syncNow()}>
              <Icon name="refresh" />
              Sync now
            </button>
          )}
          <button onClick={() => void sync.disconnect()}>
            <Icon name="unlink" />
            Disconnect
          </button>
        </div>
      ) : (
        <div className="storage-options">
          {CLOUD_PROVIDERS.map((provider) => {
            const disabled = !cloudOk || !provider.configured();
            return (
              <button key={provider.id} className="storage-option" data-signin disabled={disabled} onClick={() => void sync.connect(provider.id)}>
                <ProviderIcon kind={provider.id} size={20} />
                <span className="storage-option-text">
                <strong>Sign in to {provider.name}</strong>
                <span>{disabled ? (!cloudOk ? 'Needs the app opened from its web address' : 'Not set up yet') : `Saves to ${provider.location}`}</span>
                </span>
              </button>
            );
          })}
          <button className="storage-option" disabled={!sync.folderSupported} onClick={() => void sync.connect('folder')}>
            <ProviderIcon kind="folder" size={20} />
            <span className="storage-option-text">
            <strong>Choose a folder on this computer…</strong>
            <span>
              {sync.folderSupported
                ? 'E.g. inside your iCloud Drive, OneDrive or Dropbox folder; its app uploads the file'
                : 'Needs Chrome or Edge on a computer'}
            </span>
            </span>
          </button>
        </div>
      )}
    </section>
  );
}
