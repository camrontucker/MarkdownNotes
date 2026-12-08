import { CLOUD_CLIENT_IDS } from '../cloudConfig';
import { pkcePair, redirectUri, signInFrame, signInPopup, tokenRequest } from './oauth';
import { FILE_NAME, type SyncTarget } from './target';
import { authorizedFetch, failure, forgetTokens, loadTokens, saveTokens } from './tokens';

export type CloudId = keyof typeof CLOUD_CLIENT_IDS;

export interface CloudProvider {
  id: CloudId;
  name: string;
  /** Where the file ends up, for the settings text. */
  location: string;
  configured: () => boolean;
  /** Opens the provider's sign-in popup; must run from a click. */
  signIn: () => Promise<void>;
  /**
   * For sign-ins that can't renew themselves (Google's last an hour): gets a new one without asking, while
   * the user is still signed in to the provider. 'frame' needs no click; 'popup' must run from one.
   */
  renew?: (how: 'frame' | 'popup') => Promise<void>;
  /** A target using the stored sign-in (it throws NeedsSignIn once that lapses). */
  target: () => SyncTarget;
  signOut: () => void;
}

const clientId = (id: CloudId) => CLOUD_CLIENT_IDS[id];

/** Authorization code + PKCE sign-in, shared by Dropbox and OneDrive. */
async function codeSignIn(id: CloudId, authorize: string, token: string, extra: Record<string, string>, tokenExtra: Record<string, string>) {
  const { verifier, challenge } = await pkcePair();
  const url = new URL(authorize);
  const params = { client_id: clientId(id), response_type: 'code', redirect_uri: redirectUri(), code_challenge: challenge, code_challenge_method: 'S256', ...extra };
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const returned = await signInPopup(url);
  const response = await tokenRequest(token, {
    client_id: clientId(id),
    grant_type: 'authorization_code',
    code: returned.get('code') ?? '',
    redirect_uri: redirectUri(),
    code_verifier: verifier,
    ...tokenExtra,
  });
  saveTokens(id, response);
}

function refresher(id: CloudId, token: string, extra: Record<string, string> = {}) {
  return async (refreshToken: string) =>
    saveTokens(id, await tokenRequest(token, { client_id: clientId(id), grant_type: 'refresh_token', refresh_token: refreshToken, ...extra }), loadTokens(id));
}

// ── Dropbox: the app's own folder, Apps/<app name>/notes.json ──────────────────────────────
const DROPBOX_TOKEN = 'https://api.dropboxapi.com/oauth2/token';
const dropbox: CloudProvider = {
  id: 'dropbox',
  name: 'Dropbox',
  location: 'Dropbox › Apps › (your app name)',
  configured: () => !!clientId('dropbox'),
  signIn: () => codeSignIn('dropbox', 'https://www.dropbox.com/oauth2/authorize', DROPBOX_TOKEN, { token_access_type: 'offline' }, {}),
  signOut: () => forgetTokens('dropbox'),
  target() {
    const api = authorizedFetch('dropbox', refresher('dropbox', DROPBOX_TOKEN));
    const path = `/${FILE_NAME}`;
    const version = async () => {
      const response = await api('https://api.dropboxapi.com/2/files/get_metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path }),
      });
      if (response.status === 409) return null; // not found
      if (!response.ok) return failure(response, 'Checking Dropbox');
      return ((await response.json()) as { rev: string }).rev;
    };
    return {
      label: 'Dropbox',
      version,
      async read() {
        const response = await api('https://content.dropboxapi.com/2/files/download', {
          method: 'POST',
          headers: { 'Dropbox-API-Arg': JSON.stringify({ path }) },
        });
        if (response.status === 409) return { text: null, version: null };
        if (!response.ok) return failure(response, 'Reading from Dropbox');
        const meta = response.headers.get('Dropbox-API-Result');
        const text = await response.text();
        return { text, version: meta ? (JSON.parse(meta) as { rev: string }).rev : await version() };
      },
      async write(text) {
        const response = await api('https://content.dropboxapi.com/2/files/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': JSON.stringify({ path, mode: 'overwrite', mute: true }),
          },
          body: text,
        });
        if (!response.ok) return failure(response, 'Saving to Dropbox');
        return ((await response.json()) as { rev: string }).rev;
      },
    };
  },
};

// ── OneDrive: the app's folder, Apps/<app name>/notes.json (personal and work accounts) ────
const MS_TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const MS_SCOPE = 'Files.ReadWrite.AppFolder offline_access';
const ONEDRIVE_FILE = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${FILE_NAME}`;
const onedrive: CloudProvider = {
  id: 'onedrive',
  name: 'OneDrive',
  location: 'OneDrive › Apps › (your app name)',
  configured: () => !!clientId('onedrive'),
  signIn: () =>
    codeSignIn('onedrive', 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', MS_TOKEN, { scope: MS_SCOPE, response_mode: 'query', prompt: 'select_account' }, { scope: MS_SCOPE }),
  signOut: () => forgetTokens('onedrive'),
  target() {
    const api = authorizedFetch('onedrive', refresher('onedrive', MS_TOKEN, { scope: MS_SCOPE }));
    const version = async () => {
      const response = await api(`${ONEDRIVE_FILE}?$select=cTag`);
      if (response.status === 404) return null;
      if (!response.ok) return failure(response, 'Checking OneDrive');
      return ((await response.json()) as { cTag: string }).cTag;
    };
    return {
      label: 'OneDrive',
      version,
      async read() {
        const tag = await version();
        if (tag === null) return { text: null, version: null };
        const response = await api(`${ONEDRIVE_FILE}:/content`);
        if (!response.ok) return failure(response, 'Reading from OneDrive');
        return { text: await response.text(), version: tag };
      },
      async write(text) {
        const response = await api(`${ONEDRIVE_FILE}:/content`, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: text });
        if (!response.ok) return failure(response, 'Saving to OneDrive');
        return ((await response.json()) as { cTag: string }).cTag;
      },
    };
  },
};

// ── Google Drive: "Markdown Notes/notes.json"; the app can only see files it created ──────
// Browser sign-in gets no refresh token, so after about an hour the user clicks to sign in again.
const GOOGLE_FILE_KEY = 'mdnotes.cloud.google.fileId';
const GOOGLE_ACCOUNT_KEY = 'mdnotes.cloud.google.account';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

/** Google's sign-in address. `quiet`: show no screens; Google answers at once, with a token or an error. */
function googleAuthorizeUrl(quiet: boolean) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  const account = localStorage.getItem(GOOGLE_ACCOUNT_KEY);
  const params: Record<string, string> = {
    client_id: clientId('google'),
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: 'https://www.googleapis.com/auth/drive.file email',
    include_granted_scopes: 'true',
    // Naming the account lets Google skip the account chooser when signing in again.
    ...(account ? { login_hint: account } : {}),
    ...(quiet ? { prompt: 'none' } : {}),
  };
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  return url;
}

function saveGoogleToken(returned: URLSearchParams) {
  const access = returned.get('access_token');
  if (!access) throw new Error('Google sent no sign-in.');
  saveTokens('google', { access_token: access, expires_in: Number(returned.get('expires_in') ?? 3600) });
  return access;
}
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const google: CloudProvider = {
  id: 'google',
  name: 'Google Drive',
  location: 'Google Drive › Markdown Notes',
  configured: () => !!clientId('google'),
  async signIn() {
    const returned = await signInPopup(googleAuthorizeUrl(false));
    const access = saveGoogleToken(returned);
    const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${access}` } })
      .then((r) => (r.ok ? (r.json() as Promise<{ email?: string }>) : null))
      .catch(() => null);
    if (info?.email) localStorage.setItem(GOOGLE_ACCOUNT_KEY, info.email);
  },
  async renew(how) {
    const url = googleAuthorizeUrl(true);
    saveGoogleToken(await (how === 'frame' ? signInFrame(url) : signInPopup(url, true)));
  },
  signOut() {
    forgetTokens('google');
    localStorage.removeItem(GOOGLE_FILE_KEY);
    localStorage.removeItem(GOOGLE_ACCOUNT_KEY);
  },
  target() {
    const api = authorizedFetch('google', null);
    const find = async (query: string) => {
      const response = await api(`${DRIVE}?q=${encodeURIComponent(`${query} and trashed=false`)}&fields=files(id)&orderBy=modifiedTime desc`);
      if (!response.ok) return failure(response, 'Searching Google Drive');
      return ((await response.json()) as { files: { id: string }[] }).files[0]?.id ?? null;
    };
    const fileId = async () => {
      const saved = localStorage.getItem(GOOGLE_FILE_KEY);
      if (saved) return saved;
      const id = await find(`name='${FILE_NAME}' and mimeType='application/json'`);
      if (id) localStorage.setItem(GOOGLE_FILE_KEY, id);
      return id;
    };
    const create = async (text: string) => {
      const folderMime = 'application/vnd.google-apps.folder';
      let folder = await find(`name='Markdown Notes' and mimeType='${folderMime}'`);
      if (!folder) {
        const response = await api(`${DRIVE}?fields=id`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Markdown Notes', mimeType: folderMime }),
        });
        if (!response.ok) return failure(response, 'Creating the Google Drive folder');
        folder = ((await response.json()) as { id: string }).id;
      }
      const boundary = 'mdnotes-boundary';
      const body = [
        `--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '',
        JSON.stringify({ name: FILE_NAME, mimeType: 'application/json', parents: [folder] }),
        `--${boundary}`, 'Content-Type: application/json', '', text, `--${boundary}--`,
      ].join('\r\n');
      const response = await api(`${DRIVE_UPLOAD}?uploadType=multipart&fields=id,version`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      });
      if (!response.ok) return failure(response, 'Saving to Google Drive');
      const created = (await response.json()) as { id: string; version: string };
      localStorage.setItem(GOOGLE_FILE_KEY, created.id);
      return created.version;
    };
    const version = async () => {
      const id = await fileId();
      if (!id) return null;
      const response = await api(`${DRIVE}/${id}?fields=version,trashed`);
      if (response.status === 404) {
        localStorage.removeItem(GOOGLE_FILE_KEY);
        return null;
      }
      if (!response.ok) return failure(response, 'Checking Google Drive');
      const meta = (await response.json()) as { version: string; trashed: boolean };
      return meta.trashed ? null : meta.version;
    };
    return {
      label: 'Google Drive',
      version,
      async read() {
        const v = await version();
        if (v === null) return { text: null, version: null };
        const response = await api(`${DRIVE}/${await fileId()}?alt=media`);
        if (!response.ok) return failure(response, 'Reading from Google Drive');
        return { text: await response.text(), version: v };
      },
      async write(text) {
        const id = (await version()) === null ? null : await fileId();
        if (!id) return create(text);
        const response = await api(`${DRIVE_UPLOAD}/${id}?uploadType=media&fields=version`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: text,
        });
        if (!response.ok) return failure(response, 'Saving to Google Drive');
        return ((await response.json()) as { version: string }).version;
      },
    };
  },
};

export const CLOUD_PROVIDERS: CloudProvider[] = [onedrive, google, dropbox];
export const cloudProvider = (id: string) => CLOUD_PROVIDERS.find((p) => p.id === id);
