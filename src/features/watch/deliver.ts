import { format } from 'date-fns';
import { db } from '@/db/db';
import { ensureFreestyleWorkout } from '@/db/queries';
import { buildDraftForExercise, buildDraftFromWorkout } from '@/features/workout/buildSession';
import { askAfterDelivery } from '@/features/workout/rpeAsk';
import type { DraftExercise } from '@/features/workout/types';
import { applyWatchEvents, missingExerciseIds } from './applyEvents';
import type { WatchEvent } from './protocol';

/**
 * Routes sets logged on the watch into the right draft.
 *
 * The workout screen keeps the draft in React state and writes it back to
 * `workoutDrafts` itself. Writing to the table behind its back would be
 * overwritten by its next autosave, so while that screen holds a workout it
 * registers a handler here and receives that workout's events. Every other
 * workout's events go straight into its stored draft (created if needed).
 *
 * An event is acknowledged to the watch only once it sits in IndexedDB.
 * Anything that fails is left in the native inbox and retried.
 */

export type TargetResult =
  /** Written to the draft (or already there). Acknowledge. */
  | 'applied'
  /** The screen is loading or mid-save. Keep the events and retry shortly. */
  | 'busy';

export type WatchTargetHandler = (events: WatchEvent[]) => Promise<TargetResult>;

const targets = new Map<string, WatchTargetHandler>();

/** Called by the workout screen for the workout it is showing. */
export function registerWatchTarget(workoutId: string, handler: WatchTargetHandler): () => void {
  targets.set(workoutId, handler);
  return () => {
    if (targets.get(workoutId) === handler) targets.delete(workoutId);
  };
}

/** Plan rows for exercises an event needs but the draft no longer holds. */
export async function loadExtras(ids: string[]): Promise<Map<string, DraftExercise>> {
  const out = new Map<string, DraftExercise>();
  for (const id of ids) {
    const ex = await db.exercises.get(id);
    if (!ex) continue;
    // Archived rows keep a group id whose group may be gone; the draft only
    // needs it as a label.
    const group = (await db.muscleGroups.get(ex.muscleGroupId)) ?? {
      id: ex.muscleGroupId,
      workoutId: '',
      name: '',
      order: 0,
    };
    out.set(id, await buildDraftForExercise(ex, group));
  }
  return out;
}

function localDate(ms: number): string {
  return format(new Date(ms), 'yyyy-MM-dd');
}

/**
 * Writes events into the stored draft of a workout no screen is holding.
 * Returns 'busy' if the workout screen picked the workout up meanwhile.
 */
export async function applyToStoredDraft(workoutId: string, events: WatchEvent[]): Promise<TargetResult> {
  let workout = await db.workouts.get(workoutId);
  if (!workout) {
    // The workout was deleted after the watch got its copy. The sets still
    // happened: file them under the plan's freestyle workout.
    const plans = await db.plans.toArray();
    const plan = plans.find((p) => p.isActive) ?? plans[0];
    if (!plan) throw new Error('No plan to file watch sets under');
    workout = await ensureFreestyleWorkout(plan.id);
    const handler = targets.get(workout.id);
    if (handler) return handler(events);
  }
  const id = workout.id;

  const existing = await db.workoutDrafts.get(id);
  const base = existing?.drafts ?? (await buildDraftFromWorkout(id))?.drafts ?? [];
  const extras = await loadExtras(missingExerciseIds(base, events));
  const r = applyWatchEvents(base, events, extras);
  if (!r.changed) return 'applied';

  // Checked right before the write: the screen registers before it reads the
  // draft, and IndexedDB orders this write before that read.
  if (targets.has(id)) return 'busy';

  const first = Math.min(...events.map((e) => e.at));
  const removed = (existing?.removedExerciseIds ?? []).filter((x) => !r.readded.includes(x));
  await db.workoutDrafts.put({
    workoutId: id,
    planId: workout.planId,
    workoutName: workout.name,
    workoutCode: workout.code,
    drafts: r.drafts,
    sessionDate: existing?.sessionDate ?? localDate(first),
    notes: existing?.notes ?? '',
    ...(removed.length > 0 ? { removedExerciseIds: removed } : {}),
    ...(existing?.reordered ? { reordered: true } : {}),
    startedAt: existing?.startedAt ?? first,
    updatedAt: Date.now(),
  });
  return 'applied';
}

export interface DeliveryResult {
  /** Event ids now safe in IndexedDB (or superseded): remove from the inbox. */
  ack: string[];
  /** Some events could not be written yet. */
  retry: boolean;
}

export async function deliverWatchEvents(events: WatchEvent[]): Promise<DeliveryResult> {
  const byWorkout = new Map<string, WatchEvent[]>();
  for (const e of events) {
    const list = byWorkout.get(e.workoutId) ?? [];
    list.push(e);
    byWorkout.set(e.workoutId, list);
  }

  const result: DeliveryResult = { ack: [], retry: false };
  for (const [workoutId, group] of byWorkout) {
    try {
      const handler = targets.get(workoutId);
      const outcome = handler ? await handler(group) : await applyToStoredDraft(workoutId, group);
      if (outcome === 'applied') {
        result.ack.push(...group.map((e) => e.id));
        askAfterDelivery(group, (await db.workoutDrafts.get(workoutId))?.drafts ?? []);
      } else result.retry = true;
    } catch (err) {
      console.error('Could not apply watch sets for workout', workoutId, err);
      result.retry = true;
    }
  }
  return result;
}
