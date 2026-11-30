import { describe, it, expect, beforeEach } from 'vitest';
import { db } from './db';
import { seedIfNeeded, ensureSettings } from './seed';
import { installPlan, finishOnboarding, EMPTY_PLAN_NAME } from './startFresh';
import { PRESETS, draftFromPreset, customExercise } from '@/features/onboarding/templates';
import { groupByMuscle } from './startFresh';

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('first-run seed', () => {
  it('flags a brand-new database for onboarding and carries no starting weights', async () => {
    await ensureSettings();
    await seedIfNeeded();
    const s = await db.settings.get('singleton');
    expect(s?.showWelcome).toBe(true);
    const exs = await db.exercises.toArray();
    expect(exs.length).toBeGreaterThan(0);
    expect(exs.every((e) => e.seedWeight === undefined)).toBe(true);
  });

  it('never flags an already-seeded database (existing installs)', async () => {
    await db.settings.put({ ...(await ensureSettings()), seeded: true });
    await seedIfNeeded();
    expect((await db.settings.get('singleton'))?.showWelcome).toBeUndefined();
    expect(await db.plans.count()).toBe(0);
  });
});

describe('plan presets', () => {
  it('build without throwing, with unique ids and one workout per code', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const p of PRESETS) {
      const d = draftFromPreset(p);
      expect(d.workouts.length).toBeGreaterThan(0);
      expect(new Set(d.workouts.map((w) => w.code)).size).toBe(d.workouts.length);
      for (const w of d.workouts) expect(w.exercises.length).toBeGreaterThan(0);
    }
  });

  it('carry bar weight and English names from the catalog', () => {
    const ppl = draftFromPreset(PRESETS.find((p) => p.id === 'ppl3')!);
    const bench = ppl.workouts[0]!.exercises[0]!;
    expect(bench.barWeight).toBe(20);
    expect(bench.nameEn).toBe('Barbell Bench Press');
    const machine = ppl.workouts[0]!.exercises.find((e) => e.isMachine)!;
    expect(machine.barWeight).toBe(0);
  });

  it('offers a plan for every day count from 2 to 6', () => {
    for (const d of [2, 3, 4, 5, 6]) expect(PRESETS.some((p) => p.days === d)).toBe(true);
  });

  it('editing a draft never mutates the preset', () => {
    const p = PRESETS[0]!;
    const d = draftFromPreset(p);
    d.workouts[0]!.exercises[0]!.sets = 9;
    expect(p.workouts[0]!.exercises[0]!.sets).not.toBe(9);
  });

  it('groups neighbouring exercises by primary muscle', () => {
    const d = draftFromPreset(PRESETS.find((p) => p.id === 'ppl3')!);
    expect(groupByMuscle(d.workouts[0]!.exercises).map((g) => g.name)).toEqual([
      'חזה', 'כתף קדמית', 'כתף צידית', 'יד אחורית',
    ]);
  });

  it('a typed custom exercise gets an inferred muscle', () => {
    expect(customExercise('לחיצת רגליים צרה').muscle).toBe('quads');
  });
});

describe('installPlan', () => {
  it('replaces the sample with the built plan', async () => {
    await ensureSettings();
    await seedIfNeeded();
    expect(await installPlan(draftFromPreset(PRESETS.find((p) => p.id === 'ppl3')!))).toBe(true);
    const plans = await db.plans.toArray();
    expect(plans).toHaveLength(1);
    expect(plans[0]!.isActive).toBe(true);
    const workouts = await db.workouts.toArray();
    expect(workouts.map((w) => w.code).sort()).toEqual(['A', 'B', 'C']);
    expect((await db.exercises.toArray()).some((e) => e.name === 'Barbell Bench Press')).toBe(false);
  });

  it('leaves one empty plan when building from scratch', async () => {
    await ensureSettings();
    await seedIfNeeded();
    expect(await installPlan(null)).toBe(true);
    expect((await db.plans.toArray()).map((p) => p.name)).toEqual([EMPTY_PLAN_NAME]);
    expect(await db.workouts.count()).toBe(0);
    expect(await db.exercises.count()).toBe(0);
  });

  it('refuses once anything was trained, and touches nothing', async () => {
    await ensureSettings();
    await seedIfNeeded();
    await db.workoutDrafts.put({ workoutId: (await db.workouts.toCollection().first())!.id } as never);
    const before = await db.exercises.count();
    expect(await installPlan(null)).toBe(false);
    expect(await db.exercises.count()).toBe(before);
  });

  it('finishOnboarding clears the flag', async () => {
    await ensureSettings();
    await seedIfNeeded();
    await finishOnboarding();
    expect((await db.settings.get('singleton'))?.showWelcome).toBe(false);
  });
});
