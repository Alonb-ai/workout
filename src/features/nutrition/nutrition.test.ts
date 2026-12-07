import { describe, it, expect } from 'vitest';
import type { MealLog, MealSlot, NutritionFieldKey } from '@/types';
import {
  checkNutritionValue,
  checkTarget,
  dayTotals,
  isEstimated,
  mealHasContent,
  mealRowsForDay,
  suggestTargets,
  withNutritionField,
} from './nutrition';

const T = 1_700_000_000_000;
const D = '2026-12-07';

const slot = (id: string, name: string, order: number, extra: Partial<MealSlot> = {}): MealSlot => ({
  id,
  name,
  order,
  createdAt: T,
  updatedAt: T,
  ...extra,
});
const log = (slotId: string, extra: Partial<MealLog> = {}): MealLog => ({
  id: `l-${slotId}-${extra.date ?? D}`,
  slotId,
  date: D,
  slotName: slotId,
  createdAt: T,
  updatedAt: T,
  ...extra,
});

const SLOTS = [slot('b', 'בוקר', 0, { time: '08:00' }), slot('l', 'צהריים', 1), slot('d', 'ערב', 2)];

describe('mealRowsForDay', () => {
  it('lists live slots in order with that day’s log only', () => {
    const rows = mealRowsForDay(SLOTS, [log('l', { status: 'eaten' }), log('b', { date: '2026-12-06', status: 'eaten' })], D);
    expect(rows.map((r) => r.name)).toEqual(['בוקר', 'צהריים', 'ערב']);
    expect(rows[0]!.log).toBeUndefined();
    expect(rows[1]!.log?.status).toBe('eaten');
  });

  it('keeps a meal logged under a removed slot, with its snapshot name', () => {
    const slots = [...SLOTS, slot('s', 'נשנוש', 3, { archivedAt: T })];
    const rows = mealRowsForDay(slots, [log('s', { slotName: 'נשנוש ישן', status: 'eaten' })], D);
    expect(rows).toHaveLength(4);
    expect(rows[3]).toMatchObject({ slot: null, name: 'נשנוש ישן' });
  });

  it('keeps a meal whose slot row was deleted outright', () => {
    const rows = mealRowsForDay(SLOTS, [log('gone', { slotName: 'ארוחת לילה', status: 'eaten' })], D);
    expect(rows.at(-1)).toMatchObject({ slot: null, name: 'ארוחת לילה' });
  });

  it('does not list an archived slot with nothing logged', () => {
    const rows = mealRowsForDay([...SLOTS, slot('s', 'נשנוש', 3, { archivedAt: T })], [], D);
    expect(rows).toHaveLength(3);
  });

  it('shows the newest of two logs for the same slot instead of two rows', () => {
    const rows = mealRowsForDay(
      SLOTS,
      [log('b', { id: 'x1', status: 'skipped', updatedAt: T }), log('b', { id: 'x2', status: 'eaten', updatedAt: T + 1 })],
      D,
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]!.log?.id).toBe('x2');
  });

  it('orders equal `order` values by time', () => {
    const rows = mealRowsForDay([slot('x', 'ערב', 0, { time: '19:00' }), slot('y', 'בוקר', 0, { time: '07:00' })], [], D);
    expect(rows.map((r) => r.name)).toEqual(['בוקר', 'ערב']);
  });
});

describe('dayTotals', () => {
  it('sums meals marked eaten, never skipped ones', () => {
    const rows = mealRowsForDay(
      SLOTS,
      [
        log('b', { status: 'eaten', nutrition: { kcal: 400, proteinG: 30.25, source: 'manual' } }),
        log('l', { status: 'skipped', nutrition: { kcal: 900, proteinG: 50, source: 'manual' } }),
        log('d', { status: 'eaten', nutrition: { kcal: 650.4, proteinG: 45, carbsG: 70, fatG: 20, source: 'ai-apple' } }),
      ],
      D,
    );
    const t = dayTotals(rows);
    expect(t).toMatchObject({ kcal: 1050, proteinG: 75.3, carbsG: 70, fatG: 20, eaten: 2, skipped: 1, pending: 0 });
  });

  it('counts eaten meals without numbers so the total can say it is partial', () => {
    const rows = mealRowsForDay(SLOTS, [log('b', { status: 'eaten' }), log('l', { status: 'eaten', description: 'סלט' })], D);
    const t = dayTotals(rows);
    expect(t.eatenWithoutValues).toBe(2);
    expect(t.pending).toBe(1);
    expect(t.kcal).toBe(0);
  });

  it('does not count an unmarked meal even if it holds numbers', () => {
    const rows = mealRowsForDay(SLOTS, [log('b', { nutrition: { kcal: 300, source: 'manual' } })], D);
    expect(dayTotals(rows)).toMatchObject({ kcal: 0, eaten: 0, pending: 3 });
  });

  it('an empty day is all zeros', () => {
    expect(dayTotals([])).toMatchObject({ kcal: 0, proteinG: 0, eaten: 0, pending: 0 });
  });
});

describe('mealHasContent', () => {
  it('ignores whitespace-only text and empty photo lists', () => {
    expect(mealHasContent(log('b', { description: '   ', notes: '\n', photos: [] }))).toBe(false);
    expect(mealHasContent(log('b', { notes: 'רעב' }))).toBe(true);
    expect(mealHasContent(log('b', { photos: [{ id: 'p', dataUrl: 'data:' }] }))).toBe(true);
    expect(mealHasContent(log('b', { nutrition: { proteinG: 0, source: 'manual' } }))).toBe(true);
    expect(mealHasContent(undefined)).toBe(false);
  });
});

describe('checkNutritionValue', () => {
  it('refuses negatives and absurd values, accepts 0 and empty', () => {
    expect(checkNutritionValue('kcal', '')).toBeNull();
    expect(checkNutritionValue('kcal', 0)).toBeNull();
    expect(checkNutritionValue('kcal', 5000)).toBeNull();
    expect(checkNutritionValue('kcal', 5001)).toMatch(/קלוריות/);
    expect(checkNutritionValue('proteinG', -1)).toMatch(/שלילי/);
    expect(checkNutritionValue('fatG', Number.NaN)).toBe('מספר לא תקין');
  });
});

describe('checkTarget', () => {
  it('allows empty (no target) and refuses out-of-range', () => {
    expect(checkTarget('kcal', '')).toBeNull();
    expect(checkTarget('kcal', 2500)).toBeNull();
    expect(checkTarget('kcal', 500)).toMatch(/800/);
    expect(checkTarget('proteinG', 0)).toMatch(/חלבון/);
  });
});

describe('withNutritionField', () => {
  it('turns an estimate into manual when the user types, and drops an all-empty record', () => {
    const est = { kcal: 500, proteinG: 30, source: 'ai-apple' as const };
    expect(withNutritionField(est, 'kcal', 550)).toEqual({ kcal: 550, proteinG: 30, source: 'manual' });
    const one = withNutritionField(undefined, 'proteinG', 25);
    expect(one).toEqual({ proteinG: 25, source: 'manual' });
    expect(withNutritionField(one, 'proteinG', '')).toBeUndefined();
  });

  it('typing one field confirms only that field; the rest stay marked as estimates', () => {
    const est = { kcal: 500, proteinG: 30, carbsG: 50, fatG: 20, source: 'ai-claude' as const, estimatedFields: ['kcal', 'proteinG', 'carbsG', 'fatG'] as NutritionFieldKey[] };
    const a = withNutritionField(est, 'proteinG', 35)!;
    expect(a.source).toBe('ai-claude');
    expect(a.estimatedFields).toEqual(['kcal', 'carbsG', 'fatG']);
    expect(isEstimated(a, 'proteinG')).toBe(false);
    expect(isEstimated(a, 'kcal')).toBe(true);
    // Clearing an estimated field drops its mark too.
    const b = withNutritionField(a, 'kcal', '')!;
    expect(b.estimatedFields).toEqual(['carbsG', 'fatG']);
    // Typing the last estimated fields makes the record the user's own.
    const c = withNutritionField(withNutritionField(b, 'carbsG', 40), 'fatG', 15)!;
    expect(c.source).toBe('manual');
    expect(c.estimatedFields).toBeUndefined();
  });
});

describe('dayTotals estimated flags', () => {
  it('flags a field only when an eaten meal contributes an estimated number', () => {
    const s1 = slot('a', 'בוקר', 0);
    const s2 = slot('b', 'צהריים', 1);
    const rows = mealRowsForDay(
      [s1, s2],
      [
        log('a', { status: 'eaten', nutrition: { kcal: 300, proteinG: 20, source: 'ai-apple', estimatedFields: ['kcal'] } }),
        log('b', { status: 'skipped', nutrition: { kcal: 900, proteinG: 50, source: 'ai-apple', estimatedFields: ['kcal', 'proteinG'] } }),
      ],
      D,
    );
    const t = dayTotals(rows);
    expect(t.kcal).toBe(300);
    expect(t.estimated).toEqual({ kcal: true, proteinG: false, carbsG: false, fatG: false });
  });
});

describe('suggestTargets', () => {
  const profile = { sex: 'male' as const, birthYear: 1990, heightCm: 180 };
  it('Mifflin-St Jeor × 1.55 and 1.8 g/kg, rounded', () => {
    // BMR = 10*80 + 6.25*180 - 5*36 + 5 = 1750 → ×1.55 = 2712.5 → 2700
    expect(suggestTargets(profile, 80, 2026)).toEqual({ ok: true, kcal: 2700, proteinG: 145, weightKg: 80 });
  });
  it('women get the −161 constant', () => {
    const r = suggestTargets({ ...profile, sex: 'female' }, 60, 2026);
    // BMR = 600 + 1125 - 180 - 161 = 1384 → ×1.55 = 2145.2 → 2150
    expect(r).toMatchObject({ ok: true, kcal: 2150, proteinG: 110 });
  });
  it('names everything that is missing', () => {
    expect(suggestTargets(undefined, undefined, 2026)).toEqual({
      ok: false,
      missing: ['משקל גוף', 'גובה', 'שנת לידה', 'מין'],
    });
    expect(suggestTargets(profile, 0, 2026)).toEqual({ ok: false, missing: ['משקל גוף'] });
  });
});
