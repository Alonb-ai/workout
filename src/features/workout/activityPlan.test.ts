import { describe, expect, it } from 'vitest';
import { ACTIVITY_IDLE_MS, buildActivityPlan } from './activityPlan';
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
const plan = (drafts: DraftExercise[]) =>
  buildActivityPlan([{ workoutId: 'w', workoutName: 'A — דחיפה', drafts }], NOW);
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
    const p = buildActivityPlan(
      [
        { workoutId: 'old', workoutName: 'old', drafts: [ex('a', [done(60), set()])] },
        { workoutId: 'new', workoutName: 'new', drafts: [ex('b', [done(1)])] },
      ],
      NOW,
    )!;
    expect(p).toMatchObject({ workoutId: 'new', done: 1, planned: 1, steps: [] });
  });
});
