import type { DraftExercise } from './types';

/**
 * What happens after a set: which set comes next, and how long to rest.
 *
 * One set of rules for the exercise card (starts the in-app timer) and for the
 * Live Activity (shows the next set and logs it from the lock screen while the
 * web view is asleep), so the two can never disagree.
 */

/** Planned (non-drop) sets that are ticked. */
export function doneWorkSets(d: DraftExercise): number {
  return d.sets.filter((s) => s.completed && !s.isDrop).length;
}

function workSets(d: DraftExercise): number {
  return d.sets.filter((s) => !s.isDrop).length;
}

/**
 * Neighbouring exercises that share a superset id form one run. Membership is
 * by adjacency, so an exercise moved away from its partner simply stops being
 * part of the superset instead of dragging rest-timer rules along with it.
 */
export function supersetRuns(drafts: DraftExercise[]): DraftExercise[][] {
  const runs: DraftExercise[][] = [];
  for (const d of drafts) {
    const last = runs[runs.length - 1];
    if (d.supersetGroup && last && last[0]!.supersetGroup === d.supersetGroup) last.push(d);
    else runs.push([d]);
  }
  return runs;
}

export type AfterSet =
  /** A drop set hangs off this one: straight on, no rest. */
  | { kind: 'drop' }
  /** Superset: this exercise still owes the round. */
  | { kind: 'partner'; exercise: DraftExercise }
  | { kind: 'rest'; sec: number; label: string };

/**
 * When does rest start? Not between a set and the drop set hanging off it, and
 * not between exercises of a superset: only once every member has done this
 * round, using the longest rest among them.
 *
 * `done` is the exercise with set `index` already ticked; `run` is its superset
 * (or just itself), where its own entry may still be the version before the tick.
 */
export function afterSet(done: DraftExercise, index: number, run: DraftExercise[]): AfterSet {
  const following = done.sets[index + 1];
  if (following?.isDrop && !following.completed) return { kind: 'drop' };

  if (run.length > 1) {
    const at = run.findIndex((m) => m.exerciseId === done.exerciseId);
    const mine = doneWorkSets(done);
    const n = run.length;
    const rotation = Array.from({ length: n - 1 }, (_, k) => run[(at + 1 + k) % n]!);
    const pending = rotation.find((p) => doneWorkSets(p) < mine && doneWorkSets(p) < workSets(p));
    if (pending) return { kind: 'partner', exercise: pending };
    return {
      kind: 'rest',
      sec: Math.max(done.defaultRestSec, ...run.map((m) => m.defaultRestSec)),
      label: 'סופרסט',
    };
  }
  return { kind: 'rest', sec: done.defaultRestSec, label: done.exerciseName };
}

/** The set to do next in this exercise: after the last ticked one, else the first gap. */
function nextSetIndex(d: DraftExercise): number {
  let last = -1;
  d.sets.forEach((s, i) => {
    if (s.completed) last = i;
  });
  const after = d.sets.findIndex((s, i) => i > last && !s.completed);
  return after >= 0 ? after : d.sets.findIndex((s) => !s.completed);
}

/**
 * The next set of the workout, given the exercise trained last: stay on it (or
 * its superset, least-trained member first), then go down the lineup, then
 * back up to anything skipped.
 */
export function nextSet(
  drafts: DraftExercise[],
  lastExerciseId: string | null,
): { exercise: DraftExercise; index: number } | null {
  const runs = supersetRuns(drafts);
  const at = Math.max(0, runs.findIndex((r) => r.some((d) => d.exerciseId === lastExerciseId)));
  for (let k = 0; k < runs.length; k++) {
    const open = runs[(at + k) % runs.length]!.filter((d) => d.sets.some((s) => !s.completed));
    if (open.length === 0) continue;
    // A drop set belongs to the set just done, before any superset partner.
    const last = open.find((d) => d.exerciseId === lastExerciseId);
    if (last) {
      const i = nextSetIndex(last);
      if (last.sets[i]!.isDrop && last.sets[i - 1]?.completed) return { exercise: last, index: i };
    }
    const exercise = open.reduce((a, b) => (doneWorkSets(b) < doneWorkSets(a) ? b : a));
    return { exercise, index: nextSetIndex(exercise) };
  }
  return null;
}
