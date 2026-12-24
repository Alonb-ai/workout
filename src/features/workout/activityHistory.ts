import { getExerciseHistory } from '@/db/queries';
import { epley1RM } from '@/utils/scoring';

/** What the Live Activity needs to know about an exercise's past. */
export interface ExercisePast {
  /** Work sets of the last session, in order. */
  last: { weight: number; reps: number }[];
  best: Best;
}

/** The bar for "record", by the same measures as `compareToPrevious`. */
export interface Best {
  weight: number;
  e1rm: number;
  reps: number;
}

/** A single set can't be judged on volume, so a record here is top weight or
 *  estimated 1RM; for bodyweight work, reps. Swift mirror: `ActivityBest`. */
export function beats(best: Best, set: { weight: number; reps: number }): boolean {
  if (best.weight === 0 && set.weight === 0) return set.reps > best.reps;
  return set.weight > best.weight || epley1RM(set.weight, set.reps) > best.e1rm + 1e-9;
}

export function raise(best: Best, set: { weight: number; reps: number }): Best {
  return {
    weight: Math.max(best.weight, set.weight),
    e1rm: Math.max(best.e1rm, epley1RM(set.weight, set.reps)),
    reps: Math.max(best.reps, set.reps),
  };
}

/** null = never trained: a first outing breaks no records. */
export async function loadExercisePast(exerciseId: string): Promise<ExercisePast | null> {
  const history = (await getExerciseHistory(exerciseId))
    .map((h) => h.sets.filter((s) => s.completed && s.reps > 0))
    .filter((sets) => sets.length > 0);
  if (history.length === 0) return null;
  return {
    last: history[history.length - 1]!.filter((s) => !s.isDrop).map((s) => ({ weight: s.weight, reps: s.reps })),
    best: history.flat().reduce<Best>((b, s) => raise(b, s), { weight: 0, e1rm: 0, reps: 0 }),
  };
}
