import { describe, expect, it } from 'vitest';
import type { ExercisePast } from './activityHistory';
import { ACTIVITY_IDLE_MS, activeDraft, buildActivityPlan } from './activityPlan';
import type { DraftExercise, DraftSet } from './types';

const NOW = 1_800_000_000_000;

function set(over: Partial<DraftSet> = {}): DraftSet {
  return { setNumber: 1, weight: '', reps: '', completed: false, ghostWeight: 60, ghostReps: 9, ...over };
}
function done(minAgo: number): DraftSet {
  return set({ weight: 60, reps: 9, completed: true, completedAt: NOW - minAgo * 60_000 });
}
function ex(id: string, sets: DraftSet[], over: Partial<DraftExercise> = {}): DraftExercise {
  return {
    exerciseId: id, exerciseName: id, muscleGroupId: 'g', muscleGroupName: 'g', targetSets: sets.length,
    targetRepsMin: 8, targetRepsMax: 10, barWeight: 0, isMachine: false, defaultRestSec: 90, order: 0, sets, ...over,
  };
}
const inventory = [{ weight: 1.25, qty: 4 }];
const plan = (drafts: DraftExercise[], past: Record<string, ExercisePast> = {}) => {
  const draft = activeDraft([{ workoutId: 'w', workoutName: 'A — דחיפה', drafts }], NOW);
  return draft && buildActivityPlan(draft, { past: new Map(Object.entries(past)), inventory });
};
const order = (drafts: DraftExercise[]) =>
  plan(drafts)!.steps.map((s) => `${s.exerciseId}${s.setIndex}:${s.restSec}`);

describe('buildActivityPlan', () => {
  it('is null until a set is ticked, and once the workout has gone quiet', () => {
    expect(plan([ex('a', [set()])])).toBeNull();
    expect(plan([ex('a', [done(ACTIVITY_IDLE_MS / 60_000 + 1), set()])])).toBeNull();
  });

  it('stays on the current exercise, then goes down the lineup and back up to skipped sets', () => {
    expect(order([ex('a', [set()]), ex('b', [done(1), set()]), ex('c', [set()])])).toEqual(['b1:90', 'c0:90', 'a0:90']);
  });

  it('counts sets, starts the clock at the first one and carries the ghost values', () => {
    const p = plan([ex('a', [done(10), done(5), set({ reps: 7 })])])!;
    expect(p).toMatchObject({ done: 2, planned: 3, startedAt: NOW - 600_000, workoutName: 'A' });
    expect(p.steps[0]).toMatchObject({ setNumber: 3, setCount: 3, weight: 60, reps: 7 });
  });

  it('has no reps for a set without a target, so ✓ stays off', () => {
    const p = plan([ex('a', [done(1)]), ex('b', [set({ ghostWeight: undefined, ghostReps: undefined })])])!;
    expect(p.steps[0]).toMatchObject({ weight: 0, reps: null });
  });

  it('goes straight to a drop set, resting only after it', () => {
    const steps = plan([ex('a', [done(3), set(), set({ isDrop: true }), set()])])!.steps;
    expect(steps.map((s) => [s.setIndex, s.setNumber, s.isDrop, s.restSec])).toEqual([
      [1, 2, false, 0],
      [2, 2, true, 90],
      [3, 3, false, 90],
    ]);
  });

  it('rotates a superset and rests once per round, by the longest rest', () => {
    const g = { supersetGroup: 's' };
    expect(
      order([ex('a', [done(1), set()], g), ex('b', [set(), set()], { ...g, defaultRestSec: 120 }), ex('c', [set()])]),
    ).toEqual(['b0:120', 'a1:0', 'b1:120', 'c0:90']);
  });

  it('follows the draft trained last and has no steps when everything is done', () => {
    const draft = activeDraft(
      [
        { workoutId: 'old', workoutName: 'old', drafts: [ex('a', [done(60), set()])] },
        { workoutId: 'new', workoutName: 'new', drafts: [ex('b', [done(1)])] },
      ],
      NOW,
    )!;
    expect(draft.workoutId).toBe('new');
    expect(buildActivityPlan(draft, { past: new Map(), inventory })).toMatchObject({ done: 1, planned: 1, steps: [] });
  });

  it('shows the same set of last time, and the step for the weight buttons', () => {
    const past = { a: { last: [{ weight: 57.5, reps: 10 }, { weight: 57.5, reps: 8 }], best: { weight: 57.5, e1rm: 77, reps: 10 } } };
    const steps = plan([ex('a', [done(1), set(), set({ isDrop: true }), set()])], past)!.steps;
    expect(steps.map((s) => s.last)).toEqual([{ weight: 57.5, reps: 8 }, null, null]);
    expect(steps[0]!.stepKg).toBe(2.5);
    expect(plan([ex('a', [done(1), set()], { isMachine: true, incrementKg: 5 })])!.steps[0]!.stepKg).toBe(5);
  });

  it('marks a record only against real history, and only for the set that broke it', () => {
    const past = (weight: number, e1rm: number) => ({ a: { last: [], best: { weight, e1rm, reps: 12 } } });
    expect(plan([ex('a', [done(1), set()])])!.record).toBe(false); // first outing
    expect(plan([ex('a', [done(1), set()])], past(57.5, 77))!.record).toBe(true); // 60 kg > 57.5
    expect(plan([ex('a', [done(1), set()])], past(60, 90))!.record).toBe(false);
    expect(plan([ex('a', [done(1), set()])], past(60, 77))!.record).toBe(true); // 60×9 = 78
    const twice = plan([ex('a', [done(5), done(1), set()])], past(57.5, 77))!;
    expect(twice.record).toBe(false); // the second equal set breaks nothing
    expect(twice.steps[0]!.best).toEqual({ weight: 60, e1rm: 78, reps: 12 });
  });

  it('judges bodyweight work by reps', () => {
    const bw = done(1);
    bw.weight = 0;
    const past = (reps: number) => ({ a: { last: [], best: { weight: 0, e1rm: 0, reps } } });
    expect(plan([ex('a', [bw, set()])], past(8))!.record).toBe(true);
    expect(plan([ex('a', [bw, set()])], past(9))!.record).toBe(false);
  });
});
