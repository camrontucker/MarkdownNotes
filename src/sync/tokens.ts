import { NeedsSignIn } from './target';

export interface Tokens {
  access: string;
  refresh?: string;
  /** ms timestamp */
  expiresAt: number;
}

const key = (provider: string) => `mdnotes.cloud.${provider}`;

export const loadTokens = (provider: string): Tokens | null => {
  try {
    return JSON.parse(localStorage.getItem(key(provider)) ?? 'null') as Tokens | null;
  } catch {
    return null;
  }
};

export const saveTokens = (provider: string, response: { access_token: string; refresh_token?: string; expires_in?: number }, previous?: Tokens | null) => {
  const tokens: Tokens = {
    access: response.access_token,
    // Providers don't always return a new refresh token; keep the old one.
    refresh: response.refresh_token ?? previous?.refresh,
    expiresAt: Date.now() + ((response.expires_in ?? 3600) - 60) * 1000,
  };
  localStorage.setItem(key(provider), JSON.stringify(tokens));
  return tokens;
};

export const forgetTokens = (provider: string) => localStorage.removeItem(key(provider));

/**
 * An authorized fetch for one provider: refreshes an expired token when it can, and turns
 * lapsed access into NeedsSignIn so the app asks the user to sign in again.
 */
export function authorizedFetch(provider: string, refresh: ((refreshToken: string) => Promise<Tokens>) | null) {
  async function token(force = false): Promise<string> {
    const tokens = loadTokens(provider);
    if (!tokens) throw new NeedsSignIn();
    if (!force && Date.now() < tokens.expiresAt) return tokens.access;
    if (!refresh || !tokens.refresh) throw new NeedsSignIn();
    try {
      return (await refresh(tokens.refresh)).access;
    } catch {
      throw new NeedsSignIn();
    }
  }
  return async (url: string, init: RequestInit = {}) => {
    const send = (access: string) =>
      fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${access}` } });
    let response = await send(await token());
    if (response.status === 401) response = await send(await token(true));
    if (response.status === 401) throw new NeedsSignIn();
    return response;
  };
}

export async function failure(response: Response, what: string): Promise<never> {
  const text = await response.text().catch(() => '');
  throw new Error(`${what} failed (${response.status})${text ? `: ${text.slice(0, 160)}` : ''}`);
}
