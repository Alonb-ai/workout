import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { liveQuery } from 'dexie';
import { db } from '@/db/db';
import { useTimerStore } from '@/store/timer';
import { refreshNativePermission } from '@/hooks/useNotifications';
import { loadExercisePast, type ExercisePast } from '@/features/workout/activityHistory';
import { activeDraft, buildActivityPlan, type ActivityPlan } from '@/features/workout/activityPlan';
import { SPOTIFY_CLIENT_ID } from '@/features/spotify/config';
import type { PlatePair } from '@/types';
import { RestTimerNative, type NativeRest } from './liveActivity';

/**
 * Native (iOS app) side of the workout in progress. Mirrors the rest timer and
 * the open draft to:
 *
 *  1. A Live Activity — next set, countdown and buttons on the lock screen and
 *     in the Dynamic Island. It lives from the first ticked set until the
 *     workout is saved or discarded.
 *  2. A local notification at the end of the rest, with the beep, so the phone
 *     rings even when it is locked or in another app. The in-app
 *     `GlobalRestTimerBar` beeps only while the web view is alive; iOS
 *     suspends it the moment the app leaves the foreground.
 *
 * The notification is marked `foreground: false`: while the app is open the
 * in-app beep already covers it, and a banner on top would be a double alert.
 *
 * The other direction: buttons on the Live Activity change the rest natively
 * (see `rev` in liveActivity.ts) and drop ticked sets into the same inbox as
 * the watch, which `native/watch.ts` writes into the draft.
 *
 * Gated on `settings.restTimerLockScreen` (unset = on). The beep on the
 * notification follows `settings.restTimerSound`.
 */

/** Notification id reserved for the rest timer (reminders use 1000–1999). */
export const REST_NOTIFICATION_ID = 3000;

let started = false;
let chain: Promise<void> = Promise.resolve();
let endTimer: number | null = null;
let askedPermission = false;
/** Last native revision adopted. -1 = none yet, so a cold start always adopts. */
let rev = -1;
/** What the pending notification was scheduled for; '' = none, null = unknown. */
let notified: string | null = null;

function enqueue(job: () => Promise<void>): void {
  chain = chain.then(job).catch((err: unknown) => {
    console.error('Rest timer sync failed:', err);
  });
}

async function hasPermission(): Promise<boolean> {
  let perm = await LocalNotifications.checkPermissions();
  // Ask once, at the moment it obviously matters: the first rest of a workout.
  if (perm.display !== 'granted' && perm.display !== 'denied' && !askedPermission) {
    askedPermission = true;
    perm = await LocalNotifications.requestPermissions();
    void refreshNativePermission();
  }
  return perm.display === 'granted';
}

/** Past sets of the exercises of one workout. They can't change while it is
 *  open, and a sync runs on every edit, so they are read once per workout. */
let pastFor = '';
let past = new Map<string, ExercisePast | null>();

async function currentPlan(inventory: PlatePair[]): Promise<ActivityPlan | null> {
  const draft = activeDraft(await db.workoutDrafts.toArray(), Date.now());
  if (!draft) return null;
  const key = `${draft.workoutId}|${draft.startedAt}`;
  if (key !== pastFor) {
    pastFor = key;
    past = new Map();
  }
  for (const d of draft.drafts) {
    if (!past.has(d.exerciseId)) past.set(d.exerciseId, await loadExercisePast(d.exerciseId));
  }
  return buildActivityPlan(draft, { past, inventory });
}

/** The running rest, or null when there is none or it has run out. */
function currentRest(): NativeRest | null {
  const { endsAt, totalSec, label } = useTimerStore.getState();
  if (!endsAt || endsAt <= Date.now()) return null;
  return { endsAt, startedAt: Math.min(endsAt, endsAt - totalSec * 1000), label };
}

/** Take over a rest that was changed on the Live Activity. */
function adoptRest(rest: NativeRest | null | undefined): void {
  if (rest && rest.endsAt > Date.now()) {
    useTimerStore.setState({
      endsAt: rest.endsAt,
      totalSec: Math.max(1, Math.round((rest.endsAt - rest.startedAt) / 1000)),
      label: rest.label,
    });
  } else {
    useTimerStore.getState().stop();
  }
}

async function sync(): Promise<void> {
  const settings = await db.settings.get('singleton');
  const enabled = settings?.restTimerLockScreen !== false;

  // Twice is enough: the first refusal hands over the current revision. If a
  // button is pressed right in between, its own event brings us back here.
  for (let attempt = 0; attempt < 2; attempt++) {
    const plan = enabled ? await currentPlan(settings?.plateInventory ?? []) : null;
    // Read again each round: a refresh in the web view may just have replaced it.
    const auth = enabled ? (await db.settings.get('singleton'))?.spotifyAuth : undefined;
    const rest = enabled ? currentRest() : null;
    const res = await RestTimerNative.sync({
      rev,
      plan: plan ? JSON.stringify(plan) : null,
      rest,
      sound: settings?.restTimerSound !== false,
      islandView: settings?.islandView ?? 'workout',
      spotify: auth ? { ...auth, clientId: SPOTIFY_CLIENT_ID } : null,
    }).catch((err: unknown) => {
      // A missing Live Activity must never cost the notification.
      console.warn('Live Activity unavailable:', err);
      return null;
    });
    if (res && !res.accepted) {
      // Right after a cold start "no rest" is no news: keep one just started here.
      if (rev !== -1 || res.rest) adoptRest(res.rest);
      rev = res.rev;
      notified = null;
      continue;
    }

    if (endTimer !== null) window.clearTimeout(endTimer);
    endTimer = null;
    if (rest) {
      // Once it has run out, move the activity on to the next set (fires on
      // resume if the app was suspended; until then iOS shows "rest over").
      endTimer = window.setTimeout(() => {
        endTimer = null;
        enqueue(sync);
      }, rest.endsAt - Date.now() + 50);
    }
    await syncNotification(rest, settings?.restTimerSound !== false);
    return;
  }
}

async function syncNotification(rest: NativeRest | null, sound: boolean): Promise<void> {
  const key = rest ? `${rest.endsAt}|${rest.label}|${sound}` : '';
  // Synced on every draft change; only a changed rest touches the notification.
  if (key === notified) return;
  await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
  notified = '';
  if (!rest || !(await hasPermission())) return;
  await LocalNotifications.schedule({
    notifications: [
      {
        id: REST_NOTIFICATION_ID,
        title: 'המנוחה נגמרה',
        body: rest.label ? `${rest.label} · הזמן לסט הבא` : 'הזמן לסט הבא',
        schedule: { at: new Date(rest.endsAt), allowWhileIdle: true },
        ...(sound ? { sound: 'rest-end.wav' } : {}),
        foreground: false,
        interruptionLevel: 'active',
        extra: { url: '/workout' },
      },
    ],
  });
  notified = key;
}

/** `irontrack://workout/<id>`, opened by tapping the Live Activity. */
export function activityRoute(url: string): string | null {
  const m = /^irontrack:\/\/workout\/([^/?#]+)$/.exec(url);
  return m ? `/workout?w=${m[1]}` : null;
}

export function startNativeRestTimer(): void {
  if (started) return;
  started = true;

  // First in line: adopts a rest still running from before a cold start.
  enqueue(sync);

  useTimerStore.subscribe((s, prev) => {
    if (s.endsAt === prev.endsAt && s.label === prev.label) return;
    enqueue(sync);
  });

  // Every logged set, plan change, save or discard moves the "next set".
  liveQuery(async () => [await db.workoutDrafts.toArray(), await db.settings.get('singleton')]).subscribe({
    next: () => enqueue(sync),
    error: (err: unknown) => console.error('Live Activity watch failed:', err),
  });

  void RestTimerNative.addListener('restChanged', () => enqueue(sync));

  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) enqueue(sync);
  });

  void CapApp.addListener('appUrlOpen', ({ url }) => {
    const route = activityRoute(url);
    if (route) window.location.hash = route;
  });
}
