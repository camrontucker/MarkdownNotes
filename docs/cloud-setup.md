# Setting up cloud sign-in

Markdown Notes signs in to OneDrive, Google Drive and Dropbox straight from the browser — no server.
Each provider needs a free app registration that says which web addresses may use it. You get a
**public client ID** (not a secret) to paste into [`src/cloudConfig.ts`](../src/cloudConfig.ts),
then push; the site rebuilds itself.

Redirect URIs to register (both, so it also works while developing locally):

- `https://camrontucker.github.io/MarkdownNotes/`
- `http://localhost:5173/`

The single HTML file opened from disk can't use cloud sign-in (a provider can't return to a local
file); it can still use **Choose a folder on this computer**.

---

## OneDrive (Microsoft)

1. Go to <https://entra.microsoft.com> → **Applications → App registrations → New registration**
   (or <https://portal.azure.com> → *App registrations*). Any Microsoft account works; it's free.
2. **Name:** `Markdown Notes`.
3. **Supported account types:** *Accounts in any organizational directory and personal Microsoft
   accounts*.
4. **Redirect URI:** platform **Single-page application (SPA)**, URI
   `https://camrontucker.github.io/MarkdownNotes/`. Register.
   - It must be *SPA*, not *Web* — otherwise the browser can't exchange the sign-in code.
5. **Authentication** → under *Single-page application* add `http://localhost:5173/` too.
6. **API permissions → Add a permission → Microsoft Graph → Delegated** → add
   `Files.ReadWrite.AppFolder` and `offline_access`.
7. Copy **Application (client) ID** from *Overview* into `onedrive` in `cloudConfig.ts`.

Notes are saved to **OneDrive › Apps › Markdown Notes › notes.json**. The app can't see anything
else in your OneDrive.

## Google Drive

1. Go to <https://console.cloud.google.com> → create a project, e.g. `Markdown Notes`.
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - User type **External**; app name `Markdown Notes`; your email as support and developer contact.
   - **Data access / Scopes:** add `https://www.googleapis.com/auth/drive.file`.
   - **Audience / Test users:** add your Google account (and anyone else who'll use it while the app
     is in *Testing*; others see an "unverified app" warning until you publish and Google verifies).
4. **Credentials → Create credentials → OAuth client ID** → type **Web application**:
   - **Authorized JavaScript origins:** `https://camrontucker.github.io` and `http://localhost:5173`
   - **Authorized redirect URIs:** `https://camrontucker.github.io/MarkdownNotes/` and
     `http://localhost:5173/`
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) into `google` in `cloudConfig.ts`.

Notes are saved to **Google Drive › Markdown Notes › notes.json**. The `drive.file` permission only
lets the app see files it created. Browser sign-in with Google gets no long-lived token, so about
once an hour the app shows **Sign in again** (usually one click, no password).

## Dropbox

1. Go to <https://www.dropbox.com/developers/apps> → **Create app**.
2. **Scoped access**, **App folder**, name e.g. `Markdown Notes` (must be unique across Dropbox).
3. **Permissions** tab → tick `files.metadata.read`, `files.content.read`, `files.content.write`
   → **Submit**.
4. **Settings** tab → **OAuth 2 → Redirect URIs** → add
   `https://camrontucker.github.io/MarkdownNotes/` and `http://localhost:5173/`.
   Leave *Allow public clients (Implicit Grant & PKCE)* on.
5. Copy the **App key** into `dropbox` in `cloudConfig.ts`.

Notes are saved to **Dropbox › Apps › (your app name) › notes.json**. A new app is in *Development*
status, which allows up to 500 users; apply for production in the console if you need more.

---

## Finishing up

```ts
// src/cloudConfig.ts
export const CLOUD_CLIENT_IDS = {
  dropbox: 'your-app-key',
  onedrive: '00000000-0000-0000-0000-000000000000',
  google: '1234567890-abc.apps.googleusercontent.com',
};
```

Commit and push; GitHub Pages republishes in about a minute. Then open Settings › Storage on the
site and choose a provider. Tokens are kept in this browser's local storage.
