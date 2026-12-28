import type { ProgressionKind } from '@/utils/progression';

/**
 * The wire format between the phone and the Apple Watch app.
 *
 * Two messages, one in each direction:
 *
 *  - **WatchPack** (phone → watch): everything the watch needs to run a
 *    workout on its own — every workout of the active plan, each with the
 *    exercises, today's prescription and the sets already logged in the
 *    phone's draft. Rebuilt and resent whenever the drafts or the plan change.
 *    The watch keeps the last one, so it works with the phone in a locker.
 *
 *  - **WatchEvent** (watch → phone): "set N of exercise X is now done / not
 *    done, with these numbers". One per tap. The watch keeps every event until
 *    the phone has written it into the draft and acknowledged it, so a set
 *    logged on the wrist is never lost to a dead phone, a suspended app or a
 *    lost Bluetooth link.
 *
 * Swift mirror: `ios/WatchCore/Sources/WatchCore/Models.swift`. Change both,
 * and bump `WATCH_PROTOCOL` if an old watch build could misread the new shape.
 *
 * All weights are NET (plates / stack only), like everywhere else in the app.
 */
export const WATCH_PROTOCOL = 1;

export interface WatchSet {
  /** 0-based position in the exercise's set list (drop sets included). */
  index: number;
  /** Logged / typed net kg; null when nothing was typed. */
  weight: number | null;
  /** Logged / typed reps; null when nothing was typed. */
  reps: number | null;
  /** Prescribed values the one-tap ✓ adopts when nothing was typed. */
  ghostWeight: number | null;
  ghostReps: number | null;
  done: boolean;
  isDrop: boolean;
}

export interface WatchExercise {
  id: string;
  name: string;
  /** Planned work sets (drop sets ride on top). */
  targetSets: number;
  repsMin: number;
  repsMax: number;
  restSec: number;
  /** Loading step for the Digital Crown, as resolved for progression. */
  stepKg: number;
  /** Today's coaching, when there is any. */
  prescription: {
    kind: ProgressionKind;
    label: string;
    weight: number;
    /** "10,10,9" or "8". */
    reps: string;
  } | null;
  /** Neighbouring exercises sharing this id rest together (see supersetRuns). */
  supersetGroup: string | null;
  sets: WatchSet[];
}

export interface WatchWorkout {
  id: string;
  code: string;
  name: string;
  /** Date of the open draft, or today when there is none. */
  sessionDate: string;
  /** The phone holds a draft with something in it. */
  inProgress: boolean;
  exercises: WatchExercise[];
}

export interface WatchPack {
  v: typeof WATCH_PROTOCOL;
  /** Epoch ms. The watch ignores a pack older than the one it holds. */
  generatedAt: number;
  /** The workout the dashboard would suggest next (oldest last session). */
  suggestedWorkoutId: string | null;
  workouts: WatchWorkout[];
}

export interface WatchEvent {
  v: typeof WATCH_PROTOCOL;
  /** Unique per tap (UUID). The phone applies each id once. */
  id: string;
  /** Epoch ms of the tap, from the watch clock. */
  at: number;
  workoutId: string;
  exerciseId: string;
  /** Snapshot, so a set on an exercise since removed still gets a name. */
  exerciseName: string;
  /** 0-based set position. May point past the end: the set is then added. */
  setIndex: number;
  done: boolean;
  weight: number;
  reps: number;
  /**
   * Only from the phone's Live Activity: the same set sent again with the
   * rating given after it. Absent = leave the set's RPE as it is; 0 = the user
   * skipped the question there.
   */
  rpe?: number;
}

const MAX_WEIGHT = 1000;
const MAX_REPS = 500;
const MAX_SET_INDEX = 60;

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

function nonEmptyString(x: unknown): x is string {
  return typeof x === 'string' && x.length > 0;
}

/**
 * Validates one event as it comes off the native inbox. Anything malformed is
 * rejected rather than "fixed": a wrong number written into a draft is worse
 * than a set that has to be typed again, and the reason is logged.
 */
export function parseWatchEvent(raw: unknown): WatchEvent | { error: string } {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      return { error: 'not JSON' };
    }
  }
  if (typeof obj !== 'object' || obj === null) return { error: 'not an object' };
  const o = obj as Record<string, unknown>;
  if (o.v !== WATCH_PROTOCOL) return { error: `unsupported version ${String(o.v)}` };
  if (!nonEmptyString(o.id)) return { error: 'missing id' };
  if (!isFiniteNumber(o.at) || o.at <= 0) return { error: 'bad time' };
  if (!nonEmptyString(o.workoutId)) return { error: 'missing workoutId' };
  if (!nonEmptyString(o.exerciseId)) return { error: 'missing exerciseId' };
  if (typeof o.exerciseName !== 'string') return { error: 'missing exerciseName' };
  if (!isFiniteNumber(o.setIndex) || !Number.isInteger(o.setIndex) || o.setIndex < 0 || o.setIndex > MAX_SET_INDEX) {
    return { error: 'bad setIndex' };
  }
  if (typeof o.done !== 'boolean') return { error: 'bad done' };
  if (!isFiniteNumber(o.weight) || o.weight < 0 || o.weight > MAX_WEIGHT) return { error: 'bad weight' };
  if (!isFiniteNumber(o.reps) || !Number.isInteger(o.reps) || o.reps < 0 || o.reps > MAX_REPS) {
    return { error: 'bad reps' };
  }
  if (o.rpe !== undefined && (!isFiniteNumber(o.rpe) || o.rpe < 0 || o.rpe > 10)) return { error: 'bad rpe' };
  // A ticked set needs reps; 0 kg is a legitimate bodyweight set.
  if (o.done && o.reps <= 0) return { error: 'done without reps' };
  return {
    v: WATCH_PROTOCOL,
    id: o.id,
    at: o.at,
    workoutId: o.workoutId,
    exerciseId: o.exerciseId,
    exerciseName: o.exerciseName,
    setIndex: o.setIndex,
    done: o.done,
    weight: o.weight,
    reps: o.reps,
    ...(o.rpe !== undefined ? { rpe: o.rpe } : {}),
  };
}

export function isWatchEvent(x: WatchEvent | { error: string }): x is WatchEvent {
  return !('error' in x);
}
