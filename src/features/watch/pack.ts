import type { PlatePair } from '@/types';
import type { DraftExercise, WorkoutDraft } from '@/features/workout/types';
import {
  formatSetReps,
  PRESCRIPTION_KIND_LABEL,
  resolveIncrement,
} from '@/utils/progression';
import {
  WATCH_PROTOCOL,
  type WatchExercise,
  type WatchPack,
  type WatchSet,
  type WatchWorkout,
} from './protocol';

export interface PackWorkoutInput {
  workout: { id: string; code: string; name: string; isFreestyle?: boolean };
  /** The phone's open draft for this workout, if any. */
  draft: WorkoutDraft | null;
  /** A fresh lineup (`buildDraftFromWorkout`) for a workout with no draft. */
  fresh: DraftExercise[] | null;
}

/**
 * WatchConnectivity's application context is meant for small state; past
 * ~64 KB the transfer can fail outright. Leave headroom for the JSON wrapper.
 */
export const MAX_PACK_BYTES = 60_000;

function toWatchSets(d: DraftExercise): WatchSet[] {
  return d.sets.map((s, index) => ({
    index,
    weight: s.weight === '' ? null : Number(s.weight),
    reps: s.reps === '' ? null : Number(s.reps),
    ghostWeight: s.ghostWeight ?? null,
    ghostReps: s.ghostReps ?? null,
    done: s.completed,
    isDrop: !!s.isDrop,
  }));
}

export function toWatchExercise(d: DraftExercise, inventory: PlatePair[]): WatchExercise {
  const p = d.prescription;
  return {
    id: d.exerciseId,
    name: d.exerciseName,
    targetSets: d.targetSets,
    repsMin: d.targetRepsMin,
    repsMax: d.targetRepsMax,
    restSec: d.defaultRestSec,
    stepKg: resolveIncrement({
      ...(d.incrementKg !== undefined ? { incrementKg: d.incrementKg } : {}),
      isMachine: d.isMachine,
      inventory,
    }),
    prescription: p
      ? { kind: p.kind, label: PRESCRIPTION_KIND_LABEL[p.kind], weight: p.weight, reps: formatSetReps(p) }
      : null,
    supersetGroup: d.supersetGroup ?? null,
    sets: toWatchSets(d),
  };
}

function toWatchWorkout(input: PackWorkoutInput, inventory: PlatePair[], today: string): WatchWorkout | null {
  const { workout, draft, fresh } = input;
  const lineup = draft ? draft.drafts : (fresh ?? []);
  // Freestyle starts empty and the watch cannot add exercises (yet): only an
  // open freestyle draft, which already has exercises, is worth showing.
  if (workout.isFreestyle && (!draft || lineup.length === 0)) return null;
  return {
    id: workout.id,
    code: workout.code,
    name: workout.name,
    sessionDate: draft?.sessionDate ?? today,
    inProgress: draft !== null,
    exercises: lineup.map((d) => toWatchExercise(d, inventory)),
  };
}

export function buildWatchPack(args: {
  inputs: PackWorkoutInput[];
  inventory: PlatePair[];
  suggestedWorkoutId: string | null;
  now: number;
  today: string;
}): WatchPack {
  const workouts = args.inputs
    .map((i) => toWatchWorkout(i, args.inventory, args.today))
    .filter((w): w is WatchWorkout => w !== null);
  const pack: WatchPack = {
    v: WATCH_PROTOCOL,
    generatedAt: args.now,
    suggestedWorkoutId:
      args.suggestedWorkoutId && workouts.some((w) => w.id === args.suggestedWorkoutId)
        ? args.suggestedWorkoutId
        : null,
    workouts,
  };
  return fitPack(pack);
}

/** Byte length of the pack as it goes over the wire. */
export function packBytes(pack: WatchPack): number {
  return new TextEncoder().encode(JSON.stringify(pack)).length;
}

/**
 * A plan big enough to overflow the transfer keeps what matters at the gym:
 * workouts in progress first, then the suggested one, then the rest in plan
 * order, for as long as they fit. A trimmed pack still carries every set the
 * phone has logged, because in-progress workouts go first.
 */
export function fitPack(pack: WatchPack, limit = MAX_PACK_BYTES): WatchPack {
  if (packBytes(pack) <= limit) return pack;
  const rank = (w: WatchWorkout) => (w.inProgress ? 0 : w.id === pack.suggestedWorkoutId ? 1 : 2);
  const ordered = pack.workouts
    .map((w, i) => ({ w, i }))
    .sort((a, b) => rank(a.w) - rank(b.w) || a.i - b.i);
  const kept: { w: WatchWorkout; i: number }[] = [];
  for (const item of ordered) {
    const trial = { ...pack, workouts: [...kept, item].sort((a, b) => a.i - b.i).map((x) => x.w) };
    if (packBytes(trial) <= limit || kept.length === 0) kept.push(item);
  }
  const workouts = kept.sort((a, b) => a.i - b.i).map((x) => x.w);
  return {
    ...pack,
    workouts,
    suggestedWorkoutId: workouts.some((w) => w.id === pack.suggestedWorkoutId) ? pack.suggestedWorkoutId : null,
  };
}

/** Same content regardless of when it was built: decides whether to resend. */
export function packFingerprint(pack: WatchPack): string {
  return JSON.stringify({ ...pack, generatedAt: 0 });
}

/**
 * The workout the dashboard suggests next: the one trained longest ago (never
 * trained first), ties broken by plan order. Mirrors `DashboardPage`.
 */
export function suggestNextWorkout(
  workouts: { id: string; order: number; isFreestyle?: boolean }[],
  lastDateByWorkout: ReadonlyMap<string, string>,
): string | null {
  const best = workouts
    .filter((w) => !w.isFreestyle)
    .map((w) => ({ w, last: lastDateByWorkout.get(w.id) ?? '' }))
    .sort((a, b) => (a.last === b.last ? a.w.order - b.w.order : a.last < b.last ? -1 : 1))[0];
  return best?.w.id ?? null;
}
