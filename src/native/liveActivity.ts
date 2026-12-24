import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { SpotifyAuth } from '@/types';
import { isNativeApp } from './platform';

/**
 * Bridge to the app's own native plugin (`ios/App/App/RestTimerPlugin.swift`),
 * which drives the workout Live Activity: next set, rest countdown and ✓ on the
 * lock screen and in the Dynamic Island.
 *
 * Its buttons work while the web view is suspended, so native state can be
 * newer than ours. `rev` settles it: native bumps it whenever a button changes
 * the rest, and refuses a `sync` that carries an older one. The refusal returns
 * the current rest, which we adopt before syncing again.
 *
 * Requires iOS 16.2+ (buttons: iOS 17+) and Live Activities allowed for the
 * app in iOS Settings; elsewhere `sync` keeps the state and shows nothing.
 */
export interface NativeRest {
  /** Epoch ms. */
  startedAt: number;
  endsAt: number;
  label: string;
}

export interface SyncResult {
  accepted: boolean;
  rev: number;
  /** The rest running natively; meaningful when not accepted. */
  rest?: NativeRest | null;
}

export interface RestTimerPlugin {
  sync(options: {
    rev: number;
    /** JSON `ActivityPlan`, or null when no workout is under way. */
    plan: string | null;
    rest: NativeRest | null;
    /** Play the beep on a rest-end notification scheduled natively. */
    sound: boolean;
    /** What the Dynamic Island opens with. */
    islandView: 'both' | 'workout' | 'spotify';
    /** The Spotify login, for the player buttons. null deletes native's copy. */
    spotify: (SpotifyAuth & { clientId: string }) | null;
  }): Promise<SyncResult>;
  /** The login native refreshed out of the one holding `refreshToken`, if any. */
  newerSpotifyLogin(options: { refreshToken: string }): Promise<{ login: SpotifyAuth | null }>;
  /** A button on the Live Activity changed the rest. */
  addListener(event: 'restChanged', cb: () => void): Promise<PluginListenerHandle>;
}

export const RestTimerNative = registerPlugin<RestTimerPlugin>('RestTimer');

/**
 * The island's player buttons may have refreshed the Spotify login while the
 * web view was asleep, and a refresh token may work only once. So ask here
 * before using ours.
 */
export async function newerSpotifyLogin(auth: SpotifyAuth): Promise<SpotifyAuth | null> {
  if (!isNativeApp()) return null;
  try {
    return (await RestTimerNative.newerSpotifyLogin({ refreshToken: auth.refreshToken })).login;
  } catch (err) {
    console.warn('Native Spotify login unavailable:', err);
    return null;
  }
}
