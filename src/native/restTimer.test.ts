import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeRest, SyncResult } from './liveActivity';

/** Stand-in for `ActivityModel` in Swift: refuses a sync with an old `rev`. */
const native = vi.hoisted(() => ({
  rev: 0,
  rest: null as NativeRest | null,
  syncs: 0,
  fire: () => {},
  schedule: vi.fn(async (_: { notifications: { schedule: { at: Date } }[] }) => {}),
  cancel: vi.fn(async () => {}),
}));

vi.mock('./liveActivity', () => ({
  RestTimerNative: {
    sync: async (o: { rev: number; rest: NativeRest | null }): Promise<SyncResult> => {
      native.syncs++;
      if (o.rev !== native.rev) return { accepted: false, rev: native.rev, rest: native.rest };
      native.rest = o.rest;
      return { accepted: true, rev: native.rev };
    },
    addListener: async (_: string, cb: () => void) => {
      native.fire = cb;
    },
  },
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => {} } }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: 'granted' }),
    schedule: native.schedule,
    cancel: native.cancel,
  },
}));

const rest = (sec: number, label = 'סקוואט'): NativeRest => {
  const now = Date.now();
  return { startedAt: now, endsAt: now + sec * 1000, label };
};

async function boot() {
  vi.resetModules();
  const { useTimerStore } = await import('@/store/timer');
  const mod = await import('./restTimer');
  mod.startNativeRestTimer();
  return { useTimerStore, ...mod };
}

describe('native rest timer', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    native.rev = 0;
    native.rest = null;
    native.schedule.mockClear();
  });

  it('adopts a rest that is still running after a cold start', async () => {
    native.rev = 4;
    native.rest = rest(60);
    const { endsAt } = native.rest;
    const { useTimerStore } = await boot();
    await vi.waitFor(() => expect(useTimerStore.getState().endsAt).toBe(endsAt));
    await vi.waitFor(() => expect(native.schedule).toHaveBeenCalled());
    expect(native.rest?.endsAt).toBe(endsAt);
  });

  it('takes over a rest changed on the Live Activity instead of undoing it', async () => {
    const { useTimerStore } = await boot();
    useTimerStore.getState().start(90, 'סקוואט');
    await vi.waitFor(() => expect(native.rest?.label).toBe('סקוואט'));

    native.rest = rest(120, 'לחיצת רגליים');
    native.rev++;
    const { endsAt } = native.rest;
    native.fire();
    await vi.waitFor(() => expect(useTimerStore.getState()).toMatchObject({ endsAt, label: 'לחיצת רגליים' }));
    await vi.waitFor(() =>
      expect(native.schedule.mock.lastCall?.[0].notifications[0]?.schedule.at.getTime()).toBe(endsAt),
    );

    native.rest = null; // skipped on the island
    native.rev++;
    native.fire();
    await vi.waitFor(() => expect(useTimerStore.getState().endsAt).toBeNull());
  });

  it('opens the workout the Live Activity shows, and nothing else', async () => {
    const { activityRoute } = await boot();
    expect(activityRoute('irontrack://workout/abc-1')).toBe('/workout?w=abc-1');
    expect(activityRoute('irontrack://settings')).toBeNull();
    expect(activityRoute('https://example.com/workout/abc')).toBeNull();
  });
});
