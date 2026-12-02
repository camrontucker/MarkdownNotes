/**
 * Browser-only OAuth: the provider's sign-in page opens in a popup and returns to this app's
 * own address, which hands the result back over a BroadcastChannel and closes. No server or
 * client secret is involved (authorization code with PKCE, or Google's token flow).
 */

const CHANNEL = 'mdnotes-oauth';
const PENDING_KEY = 'mdnotes.oauth.pending';

/** The address providers send the user back to: this page itself. Register it with each provider. */
export const redirectUri = () => location.origin + location.pathname;

/** Cloud sign-in needs a real web address; a file opened from disk can't receive the redirect. */
export const cloudAvailable = () => location.protocol === 'https:' || location.hostname === 'localhost';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const randomString = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function pkcePair() {
  const verifier = randomString();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** Parameters from both the query and the fragment of a returned URL. */
function paramsOf(url: string) {
  const parsed = new URL(url);
  const params = new URLSearchParams(parsed.search);
  new URLSearchParams(parsed.hash.slice(1)).forEach((value, key) => params.set(key, value));
  return params;
}

/**
 * Run at startup: if this page is a sign-in popup coming back from a provider, pass the result
 * to the app window and close. Returns true when it handled the page (the app shouldn't render).
 */
export function completeSignInPopup(): boolean {
  const params = paramsOf(location.href);
  const state = params.get('state');
  if (!state || state !== localStorage.getItem(PENDING_KEY)) return false;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage({ state, url: location.href });
  channel.close();
  document.body.textContent = 'Signed in. You can close this window.';
  window.close();
  return true;
}

/** Opens `authorizeUrl` (with `state` set) in a popup and resolves with the returned parameters. */
export function signInPopup(authorizeUrl: URL): Promise<URLSearchParams> {
  const state = randomString();
  authorizeUrl.searchParams.set('state', state);
  localStorage.setItem(PENDING_KEY, state);
  const popup = window.open(authorizeUrl, 'mdnotes-signin', 'width=520,height=680');
  if (!popup) return Promise.reject(new Error('The sign-in window was blocked. Allow popups for this site and try again.'));

  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(CHANNEL);
    // Providers can cut the link to the popup, so there's no reliable "closed" signal; give up after a while.
    const timeout = setTimeout(() => finish(() => reject(new Error('Sign-in timed out.'))), 5 * 60_000);
    function finish(done: () => void) {
      clearTimeout(timeout);
      channel.close();
      localStorage.removeItem(PENDING_KEY);
      done();
    }
    channel.onmessage = (e: MessageEvent<{ state: string; url: string }>) => {
      if (e.data.state !== state) return;
      const params = paramsOf(e.data.url);
      const error = params.get('error_description') ?? params.get('error');
      finish(() => (error ? reject(new Error(error)) : resolve(params)));
    };
  });
}

/** POSTs a form to a token endpoint and returns the JSON, or throws the provider's error. */
export async function tokenRequest(url: string, form: Record<string, string>) {
  const response = await fetch(url, { method: 'POST', body: new URLSearchParams(form) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error_description ?? json.error ?? `Sign-in failed (${response.status})`);
  return json as { access_token: string; refresh_token?: string; expires_in?: number };
}
