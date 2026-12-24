import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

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
  }): Promise<SyncResult>;
  /** A button on the Live Activity changed the rest. */
  addListener(event: 'restChanged', cb: () => void): Promise<PluginListenerHandle>;
}

export const RestTimerNative = registerPlugin<RestTimerPlugin>('RestTimer');
