import { accessToken } from './auth';
import { SpotifyError } from './errors';
import { http, type Http, type HttpResponse } from './http';

const PLAYER_URL = 'https://api.spotify.com/v1/me/player';

export interface NowPlaying {
  isPlaying: boolean;
  title: string;
  /** Artists, or the show's name for a podcast episode. */
  subtitle: string;
  /** Smallest artwork that is still sharp at 40pt on a 3x screen. */
  artUrl?: string;
  /** Opens the track in Spotify. */
  link: string;
  /** Milliseconds left in the track, when known. */
  remainingMs?: number;
  canNext: boolean;
  canPrevious: boolean;
}

export type PlayerCommand = 'play' | 'pause' | 'next' | 'previous';

interface RawImage {
  url?: string;
  width?: number | null;
}
interface RawPlayer {
  is_playing?: boolean;
  progress_ms?: number | null;
  item?: {
    name?: string;
    duration_ms?: number;
    external_urls?: { spotify?: string };
    artists?: { name?: string }[];
    album?: { images?: RawImage[] };
    images?: RawImage[];
    show?: { name?: string };
  } | null;
  actions?: { disallows?: Record<string, boolean | undefined> };
}

/** Spotify's player answer → what the bar shows. `null` = nothing to show (ad, idle). */
export function parsePlayer(data: unknown): NowPlaying | null {
  const p = data as RawPlayer | null;
  const item = p?.item;
  if (!p || !item?.name) return null;
  const images = [...(item.album?.images ?? item.images ?? [])].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  const disallows = p.actions?.disallows ?? {};
  return {
    isPlaying: p.is_playing === true,
    title: item.name,
    subtitle: item.show?.name ?? (item.artists ?? []).map((a) => a.name).filter(Boolean).join(', '),
    artUrl: (images.find((i) => (i.width ?? 0) >= 120) ?? images[images.length - 1])?.url,
    link: item.external_urls?.spotify ?? 'https://open.spotify.com',
    remainingMs:
      typeof item.duration_ms === 'number' && typeof p.progress_ms === 'number'
        ? Math.max(0, item.duration_ms - p.progress_ms)
        : undefined,
    canNext: !disallows.skipping_next,
    canPrevious: !disallows.skipping_prev,
  };
}

export function playerError(r: HttpResponse): SpotifyError {
  const err = (r.data as { error?: { message?: string; reason?: string } } | null)?.error;
  switch (r.status) {
    case 404:
      return new SpotifyError('no-device', 'אין נגן פעיל — פתחו את Spotify והתחילו לנגן');
    case 429:
      return new SpotifyError('rate-limited', 'יותר מדי בקשות ל-Spotify — נסו שוב מאוחר יותר', r.retryAfterSec ?? 30);
    case 403:
      if (err?.reason === 'PREMIUM_REQUIRED' || /premium/i.test(err?.message ?? '')) {
        return new SpotifyError('premium', 'שליטה בנגן דורשת מנוי Spotify Premium');
      }
      if (/regist|dashboard/i.test(err?.message ?? '')) {
        return new SpotifyError('not-allowed', 'החשבון הזה עוד לא הוגדר כמשתמש מורשה ב-Spotify של Iron Track');
      }
      return new SpotifyError('failed', 'Spotify לא מאפשר את הפעולה הזאת כרגע');
    default:
      return new SpotifyError('failed', 'Spotify לא זמין כרגע — נסו שוב עוד רגע', r.retryAfterSec);
  }
}

async function call(method: 'GET' | 'POST' | 'PUT', url: string, send: Http): Promise<HttpResponse> {
  const once = (token: string) =>
    send({ method, url, headers: { Authorization: `Bearer ${token}` } }).catch(() => {
      throw new SpotifyError('offline', 'אין חיבור ל-Spotify — בדקו את האינטרנט');
    });
  const token = await accessToken(send);
  let r = await once(token);
  if (r.status === 401) r = await once(await accessToken(send, token));
  if (r.status < 200 || r.status >= 300) throw playerError(r);
  return r;
}

export async function getNowPlaying(send: Http = http): Promise<NowPlaying | null> {
  const r = await call('GET', `${PLAYER_URL}?additional_types=track,episode`, send);
  return r.status === 204 ? null : parsePlayer(r.data);
}

export async function sendCommand(command: PlayerCommand, send: Http = http): Promise<void> {
  const method = command === 'play' || command === 'pause' ? 'PUT' : 'POST';
  await call(method, `${PLAYER_URL}/${command}`, send);
}

/**
 * How long until the next look at the player. Spotify has no push, and its
 * request quota is shared by everyone using the app (and unpublished), so:
 * right after the track should end, otherwise every 20 s, and once a minute
 * while nothing plays.
 */
export function nextPollMs(now: NowPlaying | null): number {
  if (!now?.isPlaying) return 60_000;
  return Math.min(20_000, Math.max(1_500, (now.remainingMs ?? Infinity) + 1_000));
}
