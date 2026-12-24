import { db } from '@/db/db';
import { updateSettings } from '@/hooks/useSettings';
import { newerSpotifyLogin } from '@/native/liveActivity';
import { toast } from '@/store/toast';
import type { SpotifyAuth } from '@/types';
import { SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI, SPOTIFY_SCOPES } from './config';
import { SpotifyError } from './errors';
import { http, type Http, type HttpResponse } from './http';

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
/** Refresh this long before the hour-long access token really ends. */
const EXPIRY_MARGIN_MS = 60_000;

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export async function authorizeUrl(verifier: string, state: string): Promise<string> {
  return `${AUTHORIZE_URL}?${new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT_URI,
    scope: SPOTIFY_SCOPES.join(' '),
    state,
    code_challenge_method: 'S256',
    code_challenge: await pkceChallenge(verifier),
  })}`;
}

/** The code out of the callback URL; throws when it isn't the answer to `state`. */
export function codeFromCallback(url: string, state: string): string {
  const q = new URL(url).searchParams;
  if (q.get('state') !== state) throw new SpotifyError('failed', 'ההתחברות ל-Spotify נכשלה — נסו שוב');
  const code = q.get('code');
  if (code) return code;
  if (q.get('error') === 'access_denied') throw new SpotifyError('cancelled', 'ההתחברות ל-Spotify בוטלה');
  throw new SpotifyError('failed', 'ההתחברות ל-Spotify נכשלה — נסו שוב');
}

function tokenRequest(params: Record<string, string>, send: Http): Promise<HttpResponse> {
  return send({
    method: 'POST',
    url: TOKEN_URL,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID, ...params }).toString(),
  }).catch(() => {
    throw new SpotifyError('offline', 'אין חיבור ל-Spotify — בדקו את האינטרנט');
  });
}

function readTokens(data: unknown, fallbackRefresh?: string): Pick<SpotifyAuth, 'accessToken' | 'refreshToken' | 'expiresAt'> {
  const d = (data ?? {}) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  const refreshToken = typeof d.refresh_token === 'string' ? d.refresh_token : fallbackRefresh;
  if (typeof d.access_token !== 'string' || typeof d.expires_in !== 'number' || !refreshToken) {
    throw new SpotifyError('failed', 'תשובה לא תקינה מ-Spotify — נסו שוב');
  }
  return { accessToken: d.access_token, refreshToken, expiresAt: Date.now() + d.expires_in * 1000 };
}

/** Trade the login code for tokens and store them on this device. */
export async function completeLogin(code: string, verifier: string, send: Http = http): Promise<void> {
  const r = await tokenRequest(
    { grant_type: 'authorization_code', code, redirect_uri: SPOTIFY_REDIRECT_URI, code_verifier: verifier },
    send,
  );
  if (r.status !== 200) throw new SpotifyError('failed', 'ההתחברות ל-Spotify נכשלה — נסו שוב');
  await updateSettings({ spotifyAuth: readTokens(r.data) });
}

export async function disconnectSpotify(): Promise<void> {
  await updateSettings({ spotifyAuth: undefined });
}

/** Replace the stored login only if it is still the one `was` came from, so a
 *  slow refresh can't bring back a login the user removed or replaced. */
async function swapAuth(was: SpotifyAuth, next: SpotifyAuth | undefined): Promise<boolean> {
  return db.transaction('rw', db.settings, async () => {
    const cur = (await db.settings.get('singleton'))?.spotifyAuth;
    if (cur?.refreshToken !== was.refreshToken) return false;
    await db.settings.update('singleton', { spotifyAuth: next });
    return true;
  });
}

let refreshing: Promise<string> | null = null;

async function refresh(stored: SpotifyAuth, send: Http): Promise<string> {
  let auth = stored;
  // The Dynamic Island's buttons refresh on their own while the app sleeps.
  const newer = await newerSpotifyLogin(stored);
  if (newer) {
    if (!(await swapAuth(stored, newer))) throw new SpotifyError('signed-out', 'Spotify מנותק');
    if (newer.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return newer.accessToken;
    auth = newer;
  }
  const r = await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refreshToken }, send);
  if (r.status === 400 && (r.data as { error?: unknown } | null)?.error === 'invalid_grant') {
    // Spotify ends every login six months after it was made, or when the user
    // removes the app from their account. Only signing in again helps.
    // Said here, not in the bar: clearing the login unmounts the bar.
    if (await swapAuth(auth, undefined)) toast.warn('החיבור ל-Spotify פג — התחברו מחדש בהגדרות');
    throw new SpotifyError('signed-out', 'Spotify מנותק');
  }
  if (r.status !== 200) throw new SpotifyError('failed', 'Spotify לא זמין כרגע — נסו שוב עוד רגע', r.retryAfterSec);
  const next = readTokens(r.data, auth.refreshToken);
  if (!(await swapAuth(auth, next))) throw new SpotifyError('signed-out', 'Spotify מנותק');
  return next.accessToken;
}

/** A usable access token. Overlapping callers share one refresh. `rejected` is
 *  a token the API just refused, whatever its clock says. */
export async function accessToken(send: Http = http, rejected?: string): Promise<string> {
  if (refreshing) return refreshing;
  const auth = (await db.settings.get('singleton'))?.spotifyAuth;
  if (!auth) throw new SpotifyError('signed-out', 'Spotify מנותק');
  if (auth.accessToken !== rejected && auth.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return auth.accessToken;
  refreshing ??= refresh(auth, send).finally(() => {
    refreshing = null;
  });
  return refreshing;
}
