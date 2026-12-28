import { afterSet, nextSet, supersetRuns } from './setFlow';
import { beats, raise, type Best, type ExercisePast } from './activityHistory';
import { resolveIncrement } from '@/utils/progression';
import type { PlatePair } from '@/types';
import { hasRpe } from './rpeAsk';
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
  /** Loading step for the weight buttons. */
  stepKg: number;
  /** This set last time, when there was one. */
  last: { weight: number; reps: number } | null;
  /** What it takes to break a record, today's sets included. null = no past. */
  best: Best | null;
}

export interface ActivityPlan {
  workoutId: string;
  workoutName: string;
  /** Epoch ms of the first ticked set: the workout clock. */
  startedAt: number;
  /** Planned (non-drop) sets ticked / in total. */
  done: number;
  planned: number;
  /** The last ticked set broke a record. */
  record: boolean;
  /** The last ticked set has its RPE, so the activity need not ask. */
  rated: boolean;
  steps: ActivityStep[];
}

export interface PlanContext {
  past: ReadonlyMap<string, ExercisePast | null>;
  inventory: PlatePair[];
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

/** The record to beat after today's sets, and whether the latest of them broke one. */
function recordsToday(d: DraftExercise, past: ExercisePast | null | undefined): { best: Best | null; record: boolean } {
  if (!past) return { best: null, record: false };
  const done = d.sets
    .filter((s) => s.completed)
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0))
    .map((s) => ({ weight: Number(s.weight), reps: Number(s.reps) }));
  let best = past.best;
  let record = false;
  for (const s of done) {
    record = beats(best, s);
    best = raise(best, s);
  }
  return { best, record };
}

function stepFor(d: DraftExercise, index: number, ctx: PlanContext): Omit<ActivityStep, 'restSec' | 'restLabel' | 'best'> {
  const s = d.sets[index]!;
  const reps = s.reps !== '' ? Number(s.reps) : s.ghostReps;
  const setNumber = Math.max(1, d.sets.slice(0, index + 1).filter((x) => !x.isDrop).length);
  return {
    exerciseId: d.exerciseId,
    exerciseName: d.exerciseName,
    setIndex: index,
    setNumber,
    setCount: d.sets.filter((x) => !x.isDrop).length,
    isDrop: !!s.isDrop,
    // Same fallbacks as tapping ✓ on the exercise card.
    weight: s.weight !== '' ? Number(s.weight) : (s.ghostWeight ?? 0),
    reps: reps !== undefined && reps > 0 ? reps : null,
    stepKg: resolveIncrement({
      ...(d.incrementKg !== undefined ? { incrementKg: d.incrementKg } : {}),
      isMachine: d.isMachine,
      inventory: ctx.inventory,
    }),
    last: s.isDrop ? null : (ctx.past.get(d.exerciseId)?.last[setNumber - 1] ?? null),
  };
}

function remainingSteps(start: DraftExercise[], lastId: string, ctx: PlanContext): ActivityStep[] {
  const steps: ActivityStep[] = [];
  const bests = new Map(start.map((d) => [d.exerciseId, recordsToday(d, ctx.past.get(d.exerciseId)).best]));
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
      ...stepFor(exercise, index, ctx),
      best: bests.get(exercise.exerciseId) ?? null,
      restSec: after.kind === 'rest' ? after.sec : 0,
      restLabel: after.kind === 'rest' ? after.label : '',
    });
    drafts = drafts.map((d) => (d === exercise ? done : d));
    last = exercise.exerciseId;
  }
}

type PlanDraft = Pick<WorkoutDraft, 'workoutId' | 'workoutName' | 'drafts'>;

/** The workout being trained right now: the draft with the most recent set. */
export function activeDraft<T extends PlanDraft>(all: T[], now: number): T | null {
  let best: { draft: T; last: number } | null = null;
  for (const draft of all) {
    const t = completedTimes(draft.drafts);
    if (t && now - t.last < ACTIVITY_IDLE_MS && (!best || t.last > best.last)) best = { draft, last: t.last };
  }
  return best?.draft ?? null;
}

export function buildActivityPlan(draft: PlanDraft, ctx: PlanContext): ActivityPlan | null {
  const t = completedTimes(draft.drafts);
  if (!t) return null;
  const work = draft.drafts.flatMap((d) => d.sets.filter((s) => !s.isDrop));
  const lastDone = draft.drafts.find((d) => d.exerciseId === t.lastId)!;
  return {
    workoutId: draft.workoutId,
    workoutName: draft.workoutName.split('—')[0]!.trim(),
    startedAt: t.first,
    done: work.filter((s) => s.completed).length,
    planned: work.length,
    record: recordsToday(lastDone, ctx.past.get(t.lastId)).record,
    rated: lastDone.sets.some((s) => s.completedAt === t.last && hasRpe(s)),
    steps: remainingSteps(draft.drafts, t.lastId, ctx),
  };
}
