/**
 * Spotify app registration (developer.spotify.com/dashboard, owner's account).
 * The client id is public by design: login uses PKCE, so there is no client
 * secret and none may ever be added here. Empty = the feature is hidden.
 */
export const SPOTIFY_CLIENT_ID: string = import.meta.env.VITE_SPOTIFY_CLIENT_ID ?? '49c82c404f0742cfb43ac66f1cc66078';

/** Must match the dashboard's redirect URI exactly. Used for nothing else. */
export const SPOTIFY_CALLBACK_SCHEME = 'irontrack-spotify';
export const SPOTIFY_REDIRECT_URI = `${SPOTIFY_CALLBACK_SCHEME}://callback`;

/** Read what is playing, and play / pause / skip. Nothing else is asked for. */
export const SPOTIFY_SCOPES = ['user-read-playback-state', 'user-modify-playback-state'];
