import { App as CapApp } from '@capacitor/app';
import { liveQuery } from 'dexie';
import { db } from '@/db/db';
import { buildDraftFromWorkout } from '@/features/workout/buildSession';
import { deliverWatchEvents } from '@/features/watch/deliver';
import {
  buildWatchPack,
  packFingerprint,
  suggestNextWorkout,
  type PackWorkoutInput,
} from '@/features/watch/pack';
import { isWatchEvent, parseWatchEvent, type WatchEvent, type WatchPack } from '@/features/watch/protocol';
import { todayISO } from '@/utils/dates';
import type { PlatePair } from '@/types';
import { WatchBridge } from './watchBridge';

/**
 * Apple Watch sync, phone side (iOS app only).
 *
 *  - **Out:** a live query over the plan, the drafts and the history rebuilds
 *    the WatchPack whenever any of them change, and sends it when its content
 *    differs from the last one sent.
 *  - **In:** whenever the native inbox reports new events (and on every
 *    resume), read it, write the sets into IndexedDB through
 *    `deliverWatchEvents`, and acknowledge what was written. Anything not yet
 *    written stays in the inbox and is retried.
 */

const RETRY_MS = 1500;
const SEND_DEBOUNCE_MS = 400;

let started = false;

async function loadPackInputs(): Promise<{ inputs: PackWorkoutInput[]; suggestedWorkoutId: string | null; inventory: PlatePair[] }> {
  const settings = await db.settings.get('singleton');
  const plans = await db.plans.toArray();
  const plan = plans.find((p) => p.isActive) ?? plans[0];
  const planWorkouts = plan
    ? (await db.workouts.where('planId').equals(plan.id).toArray()).sort((a, b) => a.order - b.order)
    : [];
  const drafts = await db.workoutDrafts.toArray();
  const draftById = new Map(drafts.map((d) => [d.workoutId, d]));

  // A draft can belong to a workout outside the active plan; it still shows.
  const extraIds = drafts.map((d) => d.workoutId).filter((id) => !planWorkouts.some((w) => w.id === id));
  const extraWorkouts = (await db.workouts.bulkGet(extraIds)).filter(
    (w): w is NonNullable<typeof w> => w !== undefined,
  );

  const inputs: PackWorkoutInput[] = [];
  for (const w of [...planWorkouts, ...extraWorkouts]) {
    const draft = draftById.get(w.id) ?? null;
    const fresh = draft || w.isFreestyle ? null : ((await buildDraftFromWorkout(w.id))?.drafts ?? []);
    inputs.push({ workout: w, draft, fresh });
  }

  const completed = await db.sessions.where('status').equals('completed').toArray();
  const lastByWorkout = new Map<string, string>();
  for (const s of completed) {
    const prev = lastByWorkout.get(s.workoutId);
    if (!prev || s.date > prev) lastByWorkout.set(s.workoutId, s.date);
  }
  return {
    inputs,
    suggestedWorkoutId: suggestNextWorkout(planWorkouts, lastByWorkout),
    inventory: settings?.plateInventory ?? [],
  };
}

function startPackPublisher(): void {
  let lastSent = '';
  let pending: WatchPack | null = null;
  let timer: number | null = null;

  const flush = async () => {
    timer = null;
    const pack = pending;
    pending = null;
    if (!pack) return;
    const fp = packFingerprint(pack);
    if (fp === lastSent) return;
    try {
      const { sent } = await WatchBridge.updatePack({ pack: JSON.stringify(pack) });
      // Not sent = no watch app installed yet. The native side caches the pack
      // and sends it when one appears, so there is nothing to retry here.
      if (sent) lastSent = fp;
    } catch (err) {
      console.warn('Watch pack not sent:', err);
    }
  };

  liveQuery(loadPackInputs).subscribe({
    next: ({ inputs, suggestedWorkoutId, inventory }) => {
      pending = buildWatchPack({ inputs, inventory, suggestedWorkoutId, now: Date.now(), today: todayISO() });
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void flush(), SEND_DEBOUNCE_MS);
    },
    error: (err: unknown) => console.warn('Watch pack query failed:', err),
  });
}

function startInboxReader(): void {
  let running = false;
  let again = false;
  let retryTimer: number | null = null;

  const drain = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        const { entries } = await WatchBridge.readInbox();
        if (entries.length === 0) break;

        const events: WatchEvent[] = [];
        const rejected: string[] = [];
        for (const entry of entries) {
          const parsed = parseWatchEvent(entry.json);
          if (isWatchEvent(parsed)) events.push(parsed);
          else {
            // A malformed event can never be applied; keeping it would block
            // the inbox forever. It is logged with its payload instead.
            console.error('Dropping malformed watch event', parsed.error, entry.json);
            rejected.push(entry.id);
          }
        }

        const { ack, retry } = await deliverWatchEvents(events);
        const done = [...ack, ...rejected];
        if (done.length > 0) await WatchBridge.ack({ ids: done });
        if (retry) {
          if (retryTimer !== null) window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            void drain();
          }, RETRY_MS);
          break;
        }
      } while (again);
    } catch (err) {
      console.error('Reading the watch inbox failed:', err);
      // The events are still in the native inbox; try again shortly rather
      // than wait for the next delivery or resume.
      if (retryTimer === null) {
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          void drain();
        }, RETRY_MS);
      }
    } finally {
      running = false;
    }
  };

  void WatchBridge.addListener('inbox', () => void drain());
  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) void drain();
  });
  void drain();
}

export function startWatchSync(): void {
  if (started) return;
  started = true;
  // A build without the native plugin (an old shell) must not break the app.
  WatchBridge.status()
    .then((s) => {
      // The inbox also takes sets ticked on the Live Activity, watch or not.
      startInboxReader();
      if (s.supported) startPackPublisher();
    })
    .catch((err: unknown) => console.warn('Watch sync unavailable:', err));
}
