import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { updateSettings } from '@/hooks/useSettings';
import { accessToken, authorizeUrl, codeFromCallback, completeLogin, disconnectSpotify, pkceChallenge } from './auth';
import type { SpotifyAuth } from '@/types';
import type { Http, HttpResponse } from './http';
import { addTap } from './useSpotifyUnlock';
import { getNowPlaying, nextPollMs, parsePlayer, playerError, sendCommand } from './player';

const native = vi.hoisted(() => ({ login: null as SpotifyAuth | null }));
vi.mock('@/native/liveActivity', () => ({ newerSpotifyLogin: async () => native.login }));

const HOUR = 3_600_000;
const stored = async () => (await db.settings.get('singleton'))?.spotifyAuth;
const login = (expiresAt = Date.now() + HOUR) =>
  updateSettings({ spotifyAuth: { accessToken: 'a1', refreshToken: 'r1', expiresAt } });

const track = {
  is_playing: true,
  progress_ms: 60_000,
  item: {
    name: 'Song',
    duration_ms: 65_000,
    external_urls: { spotify: 'https://open.spotify.com/track/1' },
    artists: [{ name: 'A' }, { name: 'B' }],
    album: { images: [{ url: 'big', width: 640 }, { url: 'mid', width: 300 }, { url: 'tiny', width: 64 }] },
  },
  actions: { disallows: { resuming: true, skipping_prev: true } },
};

beforeEach(async () => {
  native.login = null;
  await db.settings.clear();
});

describe('login', () => {
  it('PKCE challenge matches the RFC 7636 example', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('asks for exactly the player scopes and our redirect', async () => {
    const q = new URL(await authorizeUrl('v', 's')).searchParams;
    expect(q.get('redirect_uri')).toBe('irontrack-spotify://callback');
    expect(q.get('scope')).toBe('user-read-playback-state user-modify-playback-state');
    expect(q.get('code_challenge_method')).toBe('S256');
  });

  it('takes the code only from an answer to our own request', () => {
    expect(codeFromCallback('irontrack-spotify://callback?code=c&state=s', 's')).toBe('c');
    expect(() => codeFromCallback('irontrack-spotify://callback?code=c&state=other', 's')).toThrow();
    expect(() => codeFromCallback('irontrack-spotify://callback?error=access_denied&state=s', 's')).toThrow(/בוטלה/);
  });

  it('stores the tokens', async () => {
    const send = vi.fn<Http>(async () => ({
      status: 200,
      data: { access_token: 'a', refresh_token: 'r', expires_in: 3600 },
    }));
    await completeLogin('code', 'verifier', send);
    expect(await stored()).toMatchObject({ accessToken: 'a', refreshToken: 'r' });
    expect(new URLSearchParams(send.mock.calls[0][0].body).get('code_verifier')).toBe('verifier');
  });
});

describe('access token', () => {
  it('is reused while valid', async () => {
    await login();
    const send = vi.fn<Http>();
    expect(await accessToken(send)).toBe('a1');
    expect(send).not.toHaveBeenCalled();
  });

  it('is refreshed once for overlapping callers, keeping the old refresh token if none came', async () => {
    await login(Date.now());
    const send = vi.fn<Http>(async () => ({ status: 200, data: { access_token: 'a2', expires_in: 3600 } }));
    expect(await Promise.all([accessToken(send), accessToken(send)])).toEqual(['a2', 'a2']);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await stored()).toMatchObject({ accessToken: 'a2', refreshToken: 'r1' });
  });

  it('an ended login is cleared; an outage is not', async () => {
    await login(0);
    await expect(accessToken(async () => ({ status: 503, data: null }))).rejects.toMatchObject({ kind: 'failed' });
    await expect(accessToken(() => Promise.reject(new Error('net')))).rejects.toMatchObject({ kind: 'offline' });
    expect(await stored()).toBeDefined();
    await expect(
      accessToken(async () => ({ status: 400, data: { error: 'invalid_grant' } })),
    ).rejects.toMatchObject({ kind: 'signed-out' });
    expect(await stored()).toBeUndefined();
  });

  it('a slow refresh does not bring back a removed login', async () => {
    await login(0);
    const send: Http = async () => {
      await disconnectSpotify();
      return { status: 200, data: { access_token: 'a2', refresh_token: 'r2', expires_in: 3600 } };
    };
    await expect(accessToken(send)).rejects.toMatchObject({ kind: 'signed-out' });
    expect(await stored()).toBeUndefined();
  });
});

it('the unlock counts only quick taps', () => {
  const at = (times: number[]) => times.reduce<number[]>(addTap, []).length;
  expect(at([0, 200, 400, 600, 800, 1000, 1200])).toBe(7);
  expect(at([0, 2000, 4000, 6000, 8000, 10000, 12000])).toBeLessThan(7);
});

describe('player', () => {
  it('reads a track', () => {
    expect(parsePlayer(track)).toEqual({
      isPlaying: true,
      title: 'Song',
      subtitle: 'A, B',
      artUrl: 'mid',
      link: 'https://open.spotify.com/track/1',
      remainingMs: 5_000,
      canNext: true,
      canPrevious: false,
    });
    expect(parsePlayer({ is_playing: true, item: null })).toBeNull();
    expect(parsePlayer({ is_playing: true, item: { name: 'Ep', show: { name: 'Pod' } } })?.subtitle).toBe('Pod');
  });

  it('nothing playing is null, and a refused token is renewed once', async () => {
    await login();
    expect(await getNowPlaying(async () => ({ status: 204, data: null }))).toBeNull();
    const seen: string[] = [];
    const send: Http = async ({ url, headers }) => {
      if (url.includes('/api/token')) return { status: 200, data: { access_token: 'a2', expires_in: 3600 } };
      seen.push(headers?.Authorization ?? '');
      return seen.length === 1 ? { status: 401, data: null } : { status: 204, data: null };
    };
    await sendCommand('next', send);
    expect(seen).toEqual(['Bearer a1', 'Bearer a2']);
  });

  it('names the reason a request was refused', () => {
    const kind = (r: HttpResponse) => playerError(r).kind;
    expect(kind({ status: 404, data: null })).toBe('no-device');
    expect(kind({ status: 403, data: { error: { reason: 'PREMIUM_REQUIRED' } } })).toBe('premium');
    expect(kind({ status: 403, data: { error: { message: 'User not registered in the Developer Dashboard' } } })).toBe('not-allowed');
    expect(kind({ status: 403, data: { error: { message: 'Restriction violated' } } })).toBe('failed');
    expect(playerError({ status: 429, data: null, retryAfterSec: 90 }).retryAfterSec).toBe(90);
  });

  it('polls right after the track ends, else slowly', () => {
    const now = parsePlayer(track)!;
    expect(nextPollMs(now)).toBe(6_000);
    expect(nextPollMs({ ...now, remainingMs: 200_000 })).toBe(20_000);
    expect(nextPollMs({ ...now, isPlaying: false })).toBe(60_000);
    expect(nextPollMs(null)).toBe(60_000);
  });
});

describe('a login the Dynamic Island buttons refreshed', () => {
  it('is adopted instead of using the old refresh token again', async () => {
    await login(Date.now() - 1);
    native.login = { accessToken: 'a2', refreshToken: 'r2', expiresAt: Date.now() + HOUR };
    const send = vi.fn<Http>();
    expect(await accessToken(send)).toBe('a2');
    expect(send).not.toHaveBeenCalled();
    expect(await stored()).toEqual(native.login);
  });

  it('is refreshed from when it has expired too', async () => {
    await login(Date.now() - 1);
    native.login = { accessToken: 'a2', refreshToken: 'r2', expiresAt: Date.now() - 1 };
    const send = vi.fn<Http>(async () => ({ status: 200, data: { access_token: 'a3', expires_in: 3600 } }));
    expect(await accessToken(send)).toBe('a3');
    expect(send.mock.calls[0]![0].body).toContain('refresh_token=r2');
    expect(await stored()).toMatchObject({ accessToken: 'a3', refreshToken: 'r2' });
  });
});
