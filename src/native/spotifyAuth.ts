import { registerPlugin } from '@capacitor/core';
import { authorizeUrl, codeFromCallback, completeLogin, randomToken } from '@/features/spotify/auth';
import { SPOTIFY_CALLBACK_SCHEME, SPOTIFY_CLIENT_ID } from '@/features/spotify/config';
import { SpotifyError } from '@/features/spotify/errors';
import { isNativeApp } from './platform';

/**
 * Bridge to `ios/App/App/SpotifyAuthPlugin.swift`: shows Spotify's login page
 * in the system sign-in sheet and returns the callback URL.
 */
interface SpotifyAuthPlugin {
  authorize(options: { url: string; callbackScheme: string }): Promise<{ url: string }>;
}

const Native = registerPlugin<SpotifyAuthPlugin>('SpotifyAuth');

/** Connecting is offered in the iOS app, once the build has a client id. */
export const canConnectSpotify = () => isNativeApp() && SPOTIFY_CLIENT_ID !== '';

export async function connectSpotify(): Promise<void> {
  const verifier = randomToken();
  const state = randomToken();
  const url = await authorizeUrl(verifier, state);
  let callback: string;
  try {
    callback = (await Native.authorize({ url, callbackScheme: SPOTIFY_CALLBACK_SCHEME })).url;
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'CANCELLED') {
      throw new SpotifyError('cancelled', 'ההתחברות ל-Spotify בוטלה');
    }
    throw new SpotifyError('failed', 'לא הצלחנו לפתוח את ההתחברות ל-Spotify');
  }
  await completeLogin(codeFromCallback(callback, state), verifier);
}
