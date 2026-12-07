import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/**
 * Bridge to `ios/App/App/WatchBridgePlugin.swift` (WatchConnectivity).
 *
 * The heavy lifting is native, on purpose: `WatchSync.swift` is set up at app
 * launch, before the web view exists, and writes every set that arrives from
 * the watch to a file (the "inbox") the moment it lands — including when iOS
 * wakes the app in the background just to deliver it. JS reads the inbox,
 * writes the sets into IndexedDB, and only then acknowledges them, which is
 * what lets the watch forget them.
 *
 * Payloads cross the bridge as JSON strings so neither side depends on how
 * Capacitor converts nested objects.
 */
export interface WatchStatus {
  /** WatchConnectivity exists on this device (always true on iPhone). */
  supported: boolean;
  paired: boolean;
  /** The Iron Track watch app is installed on the paired watch. */
  installed: boolean;
  reachable: boolean;
  /** Epoch ms the watch last received a pack from us, 0 when never. */
  lastPackSentAt: number;
  /** Events waiting in the inbox. */
  pending: number;
}

export interface InboxEntry {
  id: string;
  /** The event as the watch sent it (a JSON string). */
  json: string;
}

export interface WatchBridgePlugin {
  /** Hand the watch a new pack (JSON). Cached natively and resent on reconnect. */
  updatePack(options: { pack: string }): Promise<{ sent: boolean }>;
  /** Every event in the inbox, oldest first. Does not remove anything. */
  readInbox(): Promise<{ entries: InboxEntry[] }>;
  /** Remove these events from the inbox and tell the watch they are safe. */
  ack(options: { ids: string[] }): Promise<void>;
  status(): Promise<WatchStatus>;
  /** Fires whenever new events land in the inbox. */
  addListener(eventName: 'inbox', listener: () => void): Promise<PluginListenerHandle>;
}

export const WatchBridge = registerPlugin<WatchBridgePlugin>('WatchBridge');
