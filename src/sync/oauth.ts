import { HOSTED_URL, isNativeApp } from '../native';

/**
 * Browser-only OAuth: the provider's sign-in page opens in a popup and returns to this app's
 * own address, which hands the result back over a BroadcastChannel and closes. No server or
 * client secret is involved (authorization code with PKCE, or Google's token flow).
 *
 * In the phone apps the sign-in page opens in the system's in-app browser and returns to the hosted
 * web app (already registered with each provider), which forwards the answer to the app at
 * mdnotes://signin. Their `state` starts with "app." so the hosted page knows to do that.
 */

const CHANNEL = 'mdnotes-oauth';
const PENDING_KEY = 'mdnotes.oauth.pending';
const APP_STATE = 'app.';
const APP_RETURN = 'mdnotes://signin';

/** The address providers send the user back to: this page itself (the hosted one, in the phone apps). Register it with each provider. */
export const redirectUri = () => (isNativeApp ? HOSTED_URL : location.origin + location.pathname);

/** Cloud sign-in needs a real web address; a file opened from disk can't receive the redirect. */
export const cloudAvailable = () => isNativeApp || location.protocol === 'https:' || location.hostname === 'localhost';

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
  if (state?.startsWith(APP_STATE) && !isNativeApp) {
    forwardToApp();
    return true;
  }
  if (!state || state !== localStorage.getItem(PENDING_KEY)) return false;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage({ state, url: location.href });
  channel.close();
  document.body.textContent = 'Signed in. You can close this window.';
  window.close();
  return true;
}

/** The hosted page, reached by a sign-in started in a phone app: hands the provider's answer to the app. */
function forwardToApp() {
  const target = APP_RETURN + location.search + location.hash;
  // Browsers may only follow this from a tap, so there's a button too.
  const link = document.createElement('a');
  link.href = target;
  link.textContent = 'Return to Markdown Notes';
  link.style.cssText = 'display:inline-block;margin:40px auto;padding:12px 20px;font:16px system-ui;border-radius:8px;background:#2563eb;color:#fff;text-decoration:none';
  document.body.style.textAlign = 'center';
  document.body.replaceChildren(link);
  location.replace(target);
}

/** In the phone apps: opens `authorizeUrl` in the in-app browser and waits for the hosted page to send the answer back. */
async function signInNative(authorizeUrl: URL, state: string): Promise<URLSearchParams> {
  const [{ App }, { Browser }] = await Promise.all([import('@capacitor/app'), import('@capacitor/browser')]);
  return new Promise((resolve, reject) => {
    let done = false;
    const timeout = setTimeout(() => finish(() => reject(new Error('Sign-in timed out.'))), 5 * 60_000);
    const listeners = [
      App.addListener('appUrlOpen', ({ url }) => {
        if (!url.startsWith(APP_RETURN)) return;
        const params = paramsOf(url);
        if (params.get('state') !== state) return;
        const error = params.get('error_description') ?? params.get('error');
        finish(() => (error ? reject(new Error(error)) : resolve(params)));
      }),
      // The in-app browser also closes when the answer comes back, sometimes just before it arrives: wait a moment.
      Browser.addListener('browserFinished', () => setTimeout(() => finish(() => reject(new Error('Sign-in was cancelled.'))), 1500)),
    ];
    function finish(settle: () => void) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      listeners.forEach((l) => void l.then((h) => h.remove()));
      void Browser.close().catch(() => {});
      settle();
    }
    Browser.open({ url: authorizeUrl.toString() }).catch((e: unknown) => finish(() => reject(e instanceof Error ? e : new Error(String(e)))));
  });
}

/** Opens `authorizeUrl` (with `state` set) in a popup and resolves with the returned parameters. */
export function signInPopup(authorizeUrl: URL): Promise<URLSearchParams> {
  if (isNativeApp) {
    const state = APP_STATE + randomString();
    authorizeUrl.searchParams.set('state', state);
    return signInNative(authorizeUrl, state);
  }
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
