import { afterSet, nextSet, supersetRuns } from './setFlow';
import type { DraftExercise, WorkoutDraft } from './types';

/**
 * What the workout Live Activity (lock screen + Dynamic Island) needs to run
 * on its own: every set still to do, in order, each with the numbers one tap
 * would log and the rest that follows. iOS suspends the web view in the
 * background, so native code walks this list by itself until the app is back.
 *
 * Swift mirror: `ios/App/Shared/WorkoutActivityModel.swift`. Change both.
 */
export interface ActivityStep {
  exerciseId: string;
  exerciseName: string;
  /** 0-based position in the exercise's set list (drop sets included). */
  setIndex: number;
  /** 1-based among planned sets; a drop set carries its parent's number. */
  setNumber: number;
  setCount: number;
  isDrop: boolean;
  /** Net kg that ✓ logs. 0 = bodyweight. */
  weight: number;
  /** Reps ✓ logs. null = no target yet, so it can only be typed in the app. */
  reps: number | null;
  /** Rest after this set; 0 = none (drop set or superset partner is next). */
  restSec: number;
  restLabel: string;
}

export interface ActivityPlan {
  workoutId: string;
  workoutName: string;
  /** Epoch ms of the first ticked set: the workout clock. */
  startedAt: number;
  /** Planned (non-drop) sets ticked / in total. */
  done: number;
  planned: number;
  steps: ActivityStep[];
}

/** A workout with no new set for this long is over, saved or not. */
export const ACTIVITY_IDLE_MS = 4 * 3_600_000;

function completedTimes(drafts: DraftExercise[]): { first: number; last: number; lastId: string } | null {
  let out: { first: number; last: number; lastId: string } | null = null;
  for (const d of drafts) {
    for (const s of d.sets) {
      if (!s.completed || s.completedAt === undefined) continue;
      if (!out) out = { first: s.completedAt, last: s.completedAt, lastId: d.exerciseId };
      out.first = Math.min(out.first, s.completedAt);
      if (s.completedAt >= out.last) {
        out.last = s.completedAt;
        out.lastId = d.exerciseId;
      }
    }
  }
  return out;
}

function stepFor(d: DraftExercise, index: number): Omit<ActivityStep, 'restSec' | 'restLabel'> {
  const s = d.sets[index]!;
  const reps = s.reps !== '' ? Number(s.reps) : s.ghostReps;
  return {
    exerciseId: d.exerciseId,
    exerciseName: d.exerciseName,
    setIndex: index,
    setNumber: Math.max(1, d.sets.slice(0, index + 1).filter((x) => !x.isDrop).length),
    setCount: d.sets.filter((x) => !x.isDrop).length,
    isDrop: !!s.isDrop,
    // Same fallbacks as tapping ✓ on the exercise card.
    weight: s.weight !== '' ? Number(s.weight) : (s.ghostWeight ?? 0),
    reps: reps !== undefined && reps > 0 ? reps : null,
  };
}

function remainingSteps(start: DraftExercise[], lastId: string): ActivityStep[] {
  const steps: ActivityStep[] = [];
  let drafts = start;
  let last = lastId;
  for (;;) {
    const next = nextSet(drafts, last);
    if (!next) return steps;
    const { exercise, index } = next;
    const done: DraftExercise = {
      ...exercise,
      sets: exercise.sets.map((s, i) => (i === index ? { ...s, completed: true } : s)),
    };
    const run = supersetRuns(drafts).find((r) => r.includes(exercise)) ?? [exercise];
    const after = afterSet(done, index, run);
    steps.push({
      ...stepFor(exercise, index),
      restSec: after.kind === 'rest' ? after.sec : 0,
      restLabel: after.kind === 'rest' ? after.label : '',
    });
    drafts = drafts.map((d) => (d === exercise ? done : d));
    last = exercise.exerciseId;
  }
}

/** The workout being trained right now: the draft with the most recent set. */
export function buildActivityPlan(
  all: Pick<WorkoutDraft, 'workoutId' | 'workoutName' | 'drafts'>[],
  now: number,
): ActivityPlan | null {
  let best: { draft: (typeof all)[number]; t: { first: number; last: number; lastId: string } } | null = null;
  for (const draft of all) {
    const t = completedTimes(draft.drafts);
    if (t && now - t.last < ACTIVITY_IDLE_MS && (!best || t.last > best.t.last)) best = { draft, t };
  }
  if (!best) return null;
  const { draft, t } = best;
  const work = draft.drafts.flatMap((d) => d.sets.filter((s) => !s.isDrop));
  return {
    workoutId: draft.workoutId,
    workoutName: draft.workoutName.split('—')[0]!.trim(),
    startedAt: t.first,
    done: work.filter((s) => s.completed).length,
    planned: work.length,
    steps: remainingSteps(draft.drafts, t.lastId),
  };
}
