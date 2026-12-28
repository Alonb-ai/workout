import { describe, expect, it } from 'vitest';
import type { DraftExercise, DraftSet, WorkoutDraft } from '@/features/workout/types';
import { applyWatchEvents, missingExerciseIds } from './applyEvents';
import {
  buildWatchPack,
  fitPack,
  packBytes,
  packFingerprint,
  suggestNextWorkout,
  toWatchExercise,
} from './pack';
import { isWatchEvent, parseWatchEvent, WATCH_PROTOCOL, type WatchEvent, type WatchPack } from './protocol';

const PLATES = [
  { weight: 20, qty: 4 },
  { weight: 1.25, qty: 2 },
];

function set(n: number, over: Partial<DraftSet> = {}): DraftSet {
  return { setNumber: n, weight: '', reps: '', completed: false, ghostWeight: 60, ghostReps: 10, ...over };
}

function exercise(id: string, over: Partial<DraftExercise> = {}): DraftExercise {
  return {
    exerciseId: id,
    exerciseName: `Ex ${id}`,
    muscleGroupId: 'g1',
    muscleGroupName: 'חזה',
    targetSets: 3,
    targetRepsMin: 8,
    targetRepsMax: 10,
    barWeight: 20,
    isMachine: false,
    defaultRestSec: 120,
    sessionNote: '',
    order: 0,
    sets: [set(1), set(2), set(3)],
    ...over,
  };
}

let seq = 0;
function ev(over: Partial<WatchEvent> = {}): WatchEvent {
  seq += 1;
  return {
    v: WATCH_PROTOCOL,
    id: `e${seq}`,
    at: 1_000_000 + seq,
    workoutId: 'w1',
    exerciseId: 'a',
    exerciseName: 'Ex a',
    setIndex: 0,
    done: true,
    weight: 60,
    reps: 10,
    ...over,
  };
}

describe('parseWatchEvent', () => {
  const good = { v: 1, id: 'x', at: 5, workoutId: 'w', exerciseId: 'e', exerciseName: 'n', setIndex: 0, done: true, weight: 0, reps: 12 };

  it('accepts a valid event, as an object or a JSON string', () => {
    expect(isWatchEvent(parseWatchEvent(good))).toBe(true);
    expect(isWatchEvent(parseWatchEvent(JSON.stringify(good)))).toBe(true);
  });

  it('accepts 0 kg (bodyweight) but not a ticked set without reps', () => {
    expect(isWatchEvent(parseWatchEvent({ ...good, weight: 0 }))).toBe(true);
    expect(parseWatchEvent({ ...good, reps: 0 })).toEqual({ error: 'done without reps' });
    // Unticking with empty reps is fine.
    expect(isWatchEvent(parseWatchEvent({ ...good, reps: 0, done: false }))).toBe(true);
  });

  it.each([
    ['not JSON', '{oops'],
    ['wrong version', { ...good, v: 2 }],
    ['negative weight', { ...good, weight: -5 }],
    ['NaN weight', { ...good, weight: Number.NaN }],
    ['fractional reps', { ...good, reps: 8.5 }],
    ['negative index', { ...good, setIndex: -1 }],
    ['absurd index', { ...good, setIndex: 500 }],
    ['missing exercise', { ...good, exerciseId: '' }],
    ['string done', { ...good, done: 'yes' }],
    ['rpe off the scale', { ...good, rpe: 11 }],
    ['null', null],
  ])('rejects %s', (_label, raw) => {
    expect(isWatchEvent(parseWatchEvent(raw))).toBe(false);
  });
});

describe('applyWatchEvents', () => {
  it('ticks a set with the watch numbers and the tap time', () => {
    const e = ev({ setIndex: 1, weight: 62.5, reps: 9 });
    const r = applyWatchEvents([exercise('a')], [e]);
    const s = r.drafts[0]!.sets[1]!;
    expect(s).toMatchObject({ weight: 62.5, reps: 9, completed: true, completedAt: e.at });
    expect(r.applied).toEqual([e.id]);
    expect(r.changed).toBe(true);
  });

  it('adds a rating given on the Live Activity to the set it follows, and leaves RPE alone otherwise', () => {
    const tick = ev({ setIndex: 1 });
    const rated = applyWatchEvents([exercise('a')], [tick, { ...tick, id: 'rate', rpe: 8 }]).drafts;
    expect(rated[0]!.sets[1]).toMatchObject({ completed: true, completedAt: tick.at, rpe: 8 });
    const skipped = applyWatchEvents([exercise('a')], [tick, { ...tick, id: 'skip', rpe: 0 }]).drafts;
    expect(skipped[0]!.sets[1]!.rpe).toBeUndefined();
    const undone = applyWatchEvents(rated, [ev({ setIndex: 1, done: false, reps: 0, weight: 0 })]).drafts;
    expect(undone[0]!.sets[1]).toMatchObject({ completed: false, weight: 60, reps: 10, rpe: 8 });
  });

  it('does not mutate the input drafts', () => {
    const drafts = [exercise('a')];
    const before = JSON.stringify(drafts);
    applyWatchEvents(drafts, [ev()]);
    expect(JSON.stringify(drafts)).toBe(before);
  });

  it('applies in tap order, whatever order they arrive in', () => {
    const tick = ev({ at: 100, done: true });
    const untick = ev({ at: 200, done: false });
    const retick = ev({ at: 300, done: true, reps: 8 });
    const r = applyWatchEvents([exercise('a')], [retick, tick, untick]);
    expect(r.drafts[0]!.sets[0]).toMatchObject({ completed: true, reps: 8, completedAt: 300 });
  });

  it('ignores a duplicate id in the same batch', () => {
    const e = ev();
    const r = applyWatchEvents([exercise('a')], [e, { ...e }]);
    expect(r.applied).toEqual([e.id]);
  });

  it('keeps a set the phone ticked after the watch event', () => {
    const drafts = [exercise('a', { sets: [set(1, { weight: 70, reps: 6, completed: true, completedAt: 5_000 })] })];
    const r = applyWatchEvents(drafts, [ev({ at: 4_000, weight: 60, reps: 10 })]);
    expect(r.drafts[0]!.sets[0]).toMatchObject({ weight: 70, reps: 6, completed: true });
    expect(r.superseded).toHaveLength(1);
    expect(r.applied).toHaveLength(0);
  });

  it('overrides an older phone tick with the newer watch values', () => {
    const drafts = [exercise('a', { sets: [set(1, { weight: 70, reps: 6, completed: true, completedAt: 1_000 })] })];
    const r = applyWatchEvents(drafts, [ev({ at: 2_000, weight: 60, reps: 10 })]);
    expect(r.drafts[0]!.sets[0]).toMatchObject({ weight: 60, reps: 10, completedAt: 2_000 });
  });

  it('unticks without losing the numbers, and drops completedAt', () => {
    const drafts = [exercise('a', { sets: [set(1, { weight: 60, reps: 10, completed: true, completedAt: 1 })] })];
    const r = applyWatchEvents(drafts, [ev({ at: 50, done: false, weight: 60, reps: 10 })]);
    const s = r.drafts[0]!.sets[0]!;
    expect(s.completed).toBe(false);
    expect(s.weight).toBe(60);
    expect('completedAt' in s).toBe(false);
  });

  it('adds sets when the watch logs past the last row, carrying ghosts', () => {
    const r = applyWatchEvents([exercise('a')], [ev({ setIndex: 4, reps: 7 })]);
    const sets = r.drafts[0]!.sets;
    expect(sets).toHaveLength(5);
    expect(sets[3]).toMatchObject({ setNumber: 4, completed: false, ghostWeight: 60, ghostReps: 10 });
    expect(sets[4]).toMatchObject({ setNumber: 5, completed: true, reps: 7 });
  });

  it('puts back an exercise removed on the phone, from the plan when available', () => {
    const extra = exercise('b', { exerciseName: 'Plan B', targetSets: 4, sets: [set(1), set(2), set(3), set(4)] });
    const r = applyWatchEvents([exercise('a')], [ev({ exerciseId: 'b', exerciseName: 'Snap B' })], new Map([['b', extra]]));
    expect(r.readded).toEqual(['b']);
    const b = r.drafts[1]!;
    expect(b.exerciseName).toBe('Plan B');
    expect(b.targetSets).toBe(4);
    expect(b.order).toBe(1);
    expect(b.sets[0]!.completed).toBe(true);
  });

  it('rebuilds a deleted exercise from the event snapshot, planned = logged', () => {
    const r = applyWatchEvents([], [ev({ exerciseId: 'gone', exerciseName: 'Old lift', setIndex: 1, reps: 12 })]);
    const d = r.drafts[0]!;
    expect(d.exerciseName).toBe('Old lift');
    expect(d.sets).toHaveLength(2);
    expect(d.targetSets).toBe(2);
    expect(d.sets[1]).toMatchObject({ completed: true, reps: 12 });
  });

  it('reports no change when the draft already says the same', () => {
    const drafts = [exercise('a', { sets: [set(1, { weight: 60, reps: 10, completed: true, completedAt: 100 })] })];
    const r = applyWatchEvents(drafts, [ev({ at: 100, weight: 60, reps: 10 })]);
    expect(r.changed).toBe(false);
    expect(r.applied).toHaveLength(1);
  });

  it('can tick a drop set row', () => {
    const drafts = [exercise('a', { sets: [set(1), set(2, { isDrop: true, ghostWeight: 48 })] })];
    const r = applyWatchEvents(drafts, [ev({ setIndex: 1, weight: 48, reps: 8 })]);
    expect(r.drafts[0]!.sets[1]).toMatchObject({ isDrop: true, completed: true, weight: 48 });
  });

  it('an untick for a set or exercise the draft lacks changes nothing, but is acked', () => {
    const r = applyWatchEvents(
      [exercise('a')],
      [ev({ setIndex: 7, done: false }), ev({ exerciseId: 'gone', done: false })],
    );
    expect(r.changed).toBe(false);
    expect(r.readded).toEqual([]);
    expect(r.drafts[0]!.sets).toHaveLength(3);
    expect(r.applied).toHaveLength(2);
  });

  it('tick then untick of a re-added exercise in one batch keeps the card, unticked', () => {
    const r = applyWatchEvents(
      [],
      [ev({ exerciseId: 'x', at: 10 }), ev({ exerciseId: 'x', at: 20, done: false })],
    );
    expect(r.readded).toEqual(['x']);
    expect(r.drafts[0]!.sets[0]!.completed).toBe(false);
  });

  it('an untick without reps leaves the phone row numbers alone', () => {
    const drafts = [exercise('a', { sets: [set(1, { weight: 60, reps: 9, completed: true, completedAt: 1 })] })];
    const r = applyWatchEvents(drafts, [ev({ at: 50, done: false, weight: 0, reps: 0 })]);
    expect(r.drafts[0]!.sets[0]).toMatchObject({ weight: 60, reps: 9, completed: false });
  });

  it('lists missing exercises once each', () => {
    expect(missingExerciseIds([exercise('a')], [ev({ exerciseId: 'b' }), ev({ exerciseId: 'b' }), ev()])).toEqual(['b']);
  });
});

describe('buildWatchPack', () => {
  const draft = (drafts: DraftExercise[]): WorkoutDraft => ({
    workoutId: 'w1',
    planId: 'p',
    workoutName: 'A',
    workoutCode: 'A',
    drafts,
    sessionDate: '2026-12-06',
    notes: '',
    startedAt: 1,
    updatedAt: 2,
  });

  it('uses the open draft over a fresh lineup, and today for a fresh one', () => {
    const logged = exercise('a', { sets: [set(1, { weight: 60, reps: 10, completed: true })] });
    const pack = buildWatchPack({
      inputs: [
        { workout: { id: 'w1', code: 'A', name: 'Push' }, draft: draft([logged]), fresh: [exercise('zzz')] },
        { workout: { id: 'w2', code: 'B', name: 'Legs' }, draft: null, fresh: [exercise('b')] },
      ],
      inventory: PLATES,
      suggestedWorkoutId: 'w2',
      now: 42,
      today: '2026-12-07',
    });
    expect(pack.workouts.map((w) => [w.id, w.inProgress, w.sessionDate])).toEqual([
      ['w1', true, '2026-12-06'],
      ['w2', false, '2026-12-07'],
    ]);
    expect(pack.workouts[0]!.exercises[0]!.sets[0]).toMatchObject({ weight: 60, reps: 10, done: true });
    expect(pack.suggestedWorkoutId).toBe('w2');
  });

  it('hides an empty freestyle workout but shows an open one', () => {
    const base = { inventory: PLATES, suggestedWorkoutId: null, now: 1, today: '2026-12-07' };
    const fs = { id: 'fs', code: 'F', name: 'חופשי', isFreestyle: true };
    expect(buildWatchPack({ ...base, inputs: [{ workout: fs, draft: null, fresh: [] }] }).workouts).toHaveLength(0);
    expect(
      buildWatchPack({ ...base, inputs: [{ workout: fs, draft: draft([exercise('a')]), fresh: null }] }).workouts,
    ).toHaveLength(1);
  });

  it('drops a suggestion that is not in the pack', () => {
    const pack = buildWatchPack({
      inputs: [{ workout: { id: 'w1', code: 'A', name: 'A' }, draft: null, fresh: [] }],
      inventory: PLATES,
      suggestedWorkoutId: 'nope',
      now: 1,
      today: '2026-12-07',
    });
    expect(pack.suggestedWorkoutId).toBeNull();
  });

  it('maps step, prescription and typed-vs-ghost values', () => {
    const d = exercise('a', {
      isMachine: true,
      prescription: { weight: 62.5, reps: 10, setReps: [10, 10, 9], kind: 'add-rep', fromWeight: 62.5 },
      sets: [set(1, { weight: 65, reps: '' })],
    });
    const w = toWatchExercise(d, PLATES);
    expect(w.stepKg).toBe(2.5);
    expect(w.prescription).toEqual({ kind: 'add-rep', label: 'עוד חזרה', weight: 62.5, reps: '10, 10, 9' });
    expect(w.sets[0]).toMatchObject({ weight: 65, reps: null, ghostWeight: 60, ghostReps: 10 });
    // Barbell falls back to the smallest owned pair.
    expect(toWatchExercise(exercise('b'), PLATES).stepKg).toBe(2.5);
    expect(toWatchExercise(exercise('c', { incrementKg: 5 }), PLATES).stepKg).toBe(5);
  });

  it('fingerprint ignores the build time only', () => {
    const mk = (now: number) =>
      buildWatchPack({ inputs: [], inventory: PLATES, suggestedWorkoutId: null, now, today: '2026-12-07' });
    expect(packFingerprint(mk(1))).toBe(packFingerprint(mk(2)));
  });
});

describe('fitPack', () => {
  it('keeps in-progress workouts first when the plan is too big to send', () => {
    const big = (id: string, inProgress: boolean) => ({
      id,
      code: id,
      name: 'x'.repeat(400),
      sessionDate: '2026-12-07',
      inProgress,
      exercises: [],
    });
    const pack: WatchPack = {
      v: WATCH_PROTOCOL,
      generatedAt: 1,
      suggestedWorkoutId: 'c',
      workouts: [big('a', false), big('b', true), big('c', false), big('d', false)],
    };
    const limit = packBytes({ ...pack, workouts: pack.workouts.slice(0, 2) }) + 10;
    const fitted = fitPack(pack, limit);
    expect(fitted.workouts.map((w) => w.id)).toEqual(['b', 'c']);
    expect(fitted.suggestedWorkoutId).toBe('c');
  });
});

describe('suggestNextWorkout', () => {
  it('picks the workout trained longest ago, never-trained first, skipping freestyle', () => {
    const ws = [
      { id: 'a', order: 0 },
      { id: 'b', order: 1 },
      { id: 'f', order: 2, isFreestyle: true },
    ];
    expect(suggestNextWorkout(ws, new Map([['a', '2026-12-01']]))).toBe('b');
    expect(suggestNextWorkout(ws, new Map([['a', '2026-12-01'], ['b', '2026-11-30']]))).toBe('b');
    expect(suggestNextWorkout([], new Map())).toBeNull();
  });
});
