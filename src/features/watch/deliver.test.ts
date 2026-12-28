import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import type { Exercise } from '@/types';
import type { WorkoutDraft } from '@/features/workout/types';
import { useRpeAsk } from '@/features/workout/rpeAsk';
import { deliverWatchEvents, registerWatchTarget } from './deliver';
import { WATCH_PROTOCOL, type WatchEvent } from './protocol';

const T = 1_765_000_000_000;

function exercise(id: string, order: number, over: Partial<Exercise> = {}): Exercise {
  return {
    id,
    muscleGroupId: 'g1',
    name: `Lift ${id}`,
    targetSets: 3,
    targetRepsMin: 8,
    targetRepsMax: 10,
    defaultRestSec: 120,
    barWeight: 20,
    order,
    seedWeight: 40,
    createdAt: T,
    updatedAt: T,
    ...over,
  } as Exercise;
}

let n = 0;
function ev(over: Partial<WatchEvent> = {}): WatchEvent {
  n += 1;
  return {
    v: WATCH_PROTOCOL,
    id: `ev${n}`,
    at: T + n * 1000,
    workoutId: 'w1',
    exerciseId: 'e1',
    exerciseName: 'Lift e1',
    setIndex: 0,
    done: true,
    weight: 40,
    reps: 10,
    ...over,
  };
}

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.plans.put({ id: 'p1', name: 'Plan', isActive: true, order: 0, createdAt: T, updatedAt: T });
  await db.workouts.put({ id: 'w1', planId: 'p1', name: 'Push', code: 'A', order: 0, defaultRestSec: 120, createdAt: T, updatedAt: T });
  await db.muscleGroups.put({ id: 'g1', workoutId: 'w1', name: 'חזה', order: 0 });
  await db.exercises.bulkPut([exercise('e1', 0), exercise('e2', 1)]);
});

describe('deliverWatchEvents without the workout screen open', () => {
  it('creates a draft from the plan and writes the set into it', async () => {
    const e = ev({ weight: 42.5, reps: 9 });
    const r = await deliverWatchEvents([e]);
    expect(r).toEqual({ ack: [e.id], retry: false });

    const d = (await db.workoutDrafts.get('w1'))!;
    expect(d.workoutCode).toBe('A');
    expect(d.drafts.map((x) => x.exerciseId)).toEqual(['e1', 'e2']);
    expect(d.drafts[0]!.sets[0]).toMatchObject({ weight: 42.5, reps: 9, completed: true, completedAt: e.at });
    expect(d.startedAt).toBe(e.at);
  });

  it('adds to an existing draft without touching its other sets or notes', async () => {
    await deliverWatchEvents([ev()]);
    const before = (await db.workoutDrafts.get('w1'))!;
    await db.workoutDrafts.put({ ...before, notes: 'כתף' });

    await deliverWatchEvents([ev({ exerciseId: 'e2', setIndex: 2, reps: 8 })]);
    const d = (await db.workoutDrafts.get('w1'))!;
    expect(d.notes).toBe('כתף');
    expect(d.drafts[0]!.sets[0]!.completed).toBe(true);
    expect(d.drafts[1]!.sets[2]).toMatchObject({ completed: true, reps: 8 });
    expect(d.startedAt).toBe(before.startedAt);
  });

  it('brings back an exercise removed from this session and clears the removal', async () => {
    await deliverWatchEvents([ev()]);
    const d0 = (await db.workoutDrafts.get('w1'))!;
    const without: WorkoutDraft = {
      ...d0,
      drafts: d0.drafts.filter((x) => x.exerciseId !== 'e2'),
      removedExerciseIds: ['e2'],
    };
    await db.workoutDrafts.put(without);

    await deliverWatchEvents([ev({ exerciseId: 'e2' })]);
    const d = (await db.workoutDrafts.get('w1'))!;
    expect(d.drafts.map((x) => x.exerciseId)).toEqual(['e1', 'e2']);
    expect(d.removedExerciseIds).toBeUndefined();
  });

  it('files sets for a deleted workout under the freestyle workout', async () => {
    const r = await deliverWatchEvents([ev({ workoutId: 'gone', exerciseId: 'nope', exerciseName: 'Old' })]);
    expect(r.retry).toBe(false);
    const fs = (await db.workouts.toArray()).find((w) => w.isFreestyle)!;
    const d = (await db.workoutDrafts.get(fs.id))!;
    expect(d.drafts[0]).toMatchObject({ exerciseName: 'Old', targetSets: 1 });
    expect(d.drafts[0]!.sets[0]!.completed).toBe(true);
  });

  it('writes nothing for events that change nothing', async () => {
    const e = ev();
    await deliverWatchEvents([e]);
    const before = (await db.workoutDrafts.get('w1'))!;
    const r = await deliverWatchEvents([{ ...e, id: 'again' }]);
    expect(r.ack).toEqual(['again']);
    expect((await db.workoutDrafts.get('w1'))!.updatedAt).toBe(before.updatedAt);
  });
});

describe('deliverWatchEvents with the workout screen open', () => {
  it('hands the events to the screen instead of writing behind its back', async () => {
    const got: WatchEvent[] = [];
    const off = registerWatchTarget('w1', async (events) => {
      got.push(...events);
      return 'applied';
    });
    const e = ev();
    const r = await deliverWatchEvents([e]);
    off();
    expect(got).toEqual([e]);
    expect(r.ack).toEqual([e.id]);
    expect(await db.workoutDrafts.get('w1')).toBeUndefined();
  });

  it('keeps the events for a retry while the screen is busy', async () => {
    const off = registerWatchTarget('w1', async () => 'busy');
    const r = await deliverWatchEvents([ev()]);
    off();
    expect(r).toEqual({ ack: [], retry: true });
  });

  it('does not acknowledge when the screen throws', async () => {
    const off = registerWatchTarget('w1', async () => {
      throw new Error('boom');
    });
    const r = await deliverWatchEvents([ev()]);
    off();
    expect(r).toEqual({ ack: [], retry: true });
  });

  it('routes each workout separately', async () => {
    await db.workouts.put({ id: 'w2', planId: 'p1', name: 'Legs', code: 'B', order: 1, defaultRestSec: 120, createdAt: T, updatedAt: T });
    const off = registerWatchTarget('w1', async () => 'busy');
    const a = ev();
    const b = ev({ workoutId: 'w2', exerciseId: 'e2' });
    const r = await deliverWatchEvents([a, b]);
    off();
    expect(r.ack).toEqual([b.id]);
    expect(r.retry).toBe(true);
  });

  it('an unregistered handler stops receiving events', async () => {
    let calls = 0;
    const off = registerWatchTarget('w1', async () => {
      calls += 1;
      return 'applied';
    });
    off();
    await deliverWatchEvents([ev()]);
    expect(calls).toBe(0);
    expect(await db.workoutDrafts.get('w1')).toBeDefined();
  });
});

describe('the RPE question after a set ticked away from its card', () => {
  const ask = () => useRpeAsk.getState().ask;
  const last = () => {
    const at = Date.now();
    return [0, 1, 2].map((setIndex) => ev({ setIndex, at: at + setIndex }));
  };

  beforeEach(() => useRpeAsk.setState({ ask: null }));

  it('waits for the set that finishes the exercise', async () => {
    const [a, b, c] = last();
    await deliverWatchEvents([a!, b!]);
    expect(ask()).toBeNull();
    await deliverWatchEvents([c!]);
    expect(ask()).toEqual({ workoutId: 'w1', exerciseId: 'e1', setIndex: 2 });
    // Moving on to the next exercise doesn't lose it.
    await deliverWatchEvents([ev({ exerciseId: 'e2', at: Date.now() + 9 })]);
    expect(ask()?.exerciseId).toBe('e1');
  });

  it.each([8, 0])('is dropped once answered or skipped there (%i)', async (rpe) => {
    const sets = last();
    await deliverWatchEvents(sets);
    await deliverWatchEvents([{ ...sets[2]!, id: 'answer', rpe }]);
    expect(ask()).toBeNull();
    await deliverWatchEvents([...last(), { ...sets[2]!, id: 'again', at: Date.now() + 5, rpe }]);
    expect(ask()).toBeNull();
  });

  it('is not asked long after the set', async () => {
    await deliverWatchEvents(last().map((e) => ({ ...e, at: e.at - 2 * 3_600_000 })));
    expect(ask()).toBeNull();
  });
});
