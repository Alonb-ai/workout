import type {
  BodyProfile,
  ISODate,
  MealLog,
  MealSlot,
  NutritionTargets,
  NutritionFieldKey,
  NutritionValues,
} from '@/types';

/**
 * Pure nutrition logic: which meals a day shows, the day's totals, range
 * checks for typed numbers, and suggested targets. No Dexie, no React — the
 * screen and the tests share it.
 */

export const DEFAULT_MEAL_SLOTS: ReadonlyArray<{ name: string; time: string }> = [
  { name: 'בוקר', time: '08:00' },
  { name: 'צהריים', time: '13:00' },
  { name: 'ערב', time: '19:00' },
];

/** Upper bound per meal, per field. A typo beyond this is refused, never clamped. */
export const NUTRITION_RANGE = {
  kcal: { max: 5000, label: 'קלוריות' },
  proteinG: { max: 400, label: 'חלבון' },
  carbsG: { max: 800, label: 'פחמימות' },
  fatG: { max: 400, label: 'שומן' },
} as const;

export type NutritionField = NutritionFieldKey;
export const NUTRITION_FIELDS: NutritionField[] = ['kcal', 'proteinG', 'carbsG', 'fatG'];

/** Daily targets are checked against these, same rule: refuse, never rewrite. */
export const TARGET_RANGE = {
  kcal: { min: 800, max: 8000 },
  proteinG: { min: 20, max: 500 },
} as const;

/** Most photos one meal keeps. Shrunk to ~40 KB each, so this is ~160 KB a meal at worst. */
export const MAX_MEAL_PHOTOS = 4;

/** A slot is on the day's list unless it was removed. */
export const isLiveSlot = (s: MealSlot): boolean => s.archivedAt === undefined;

export interface MealRow {
  /** The slot this row stands for. `null` when the slot is gone (archived/deleted). */
  slot: MealSlot | null;
  slotId: string;
  /** Live slot name, else the name the log captured. */
  name: string;
  time?: string;
  log?: MealLog;
}

/**
 * The rows a day shows: every live slot in the user's order, then any meal
 * logged that day under a slot that has since been removed — a removed slot
 * must never make an eaten meal disappear from its day.
 */
export function mealRowsForDay(slots: MealSlot[], logs: MealLog[], date: ISODate): MealRow[] {
  const dayLogs = logs.filter((l) => l.date === date);
  const bySlot = new Map<string, MealLog>();
  for (const l of dayLogs) {
    // One row per slot+date is the contract; if two ever exist (an import
    // merging two devices), show the one touched last rather than crash.
    const prev = bySlot.get(l.slotId);
    if (!prev || l.updatedAt > prev.updatedAt) bySlot.set(l.slotId, l);
  }
  const live = slots.filter(isLiveSlot).sort(bySlotOrder);
  const liveIds = new Set(live.map((s) => s.id));
  const rows: MealRow[] = live.map((s) => ({
    slot: s,
    slotId: s.id,
    name: s.name,
    time: s.time,
    log: bySlot.get(s.id),
  }));
  const allSlots = new Map(slots.map((s) => [s.id, s]));
  const orphans = [...bySlot.values()]
    .filter((l) => !liveIds.has(l.slotId))
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const l of orphans) {
    const s = allSlots.get(l.slotId);
    rows.push({ slot: null, slotId: l.slotId, name: l.slotName || s?.name || 'ארוחה', time: s?.time, log: l });
  }
  return rows;
}

/** User order first; time breaks ties so a fresh list still reads morning → night. */
export function bySlotOrder(a: MealSlot, b: MealSlot): number {
  if (a.order !== b.order) return a.order - b.order;
  return (a.time ?? '99:99').localeCompare(b.time ?? '99:99');
}

/** True when the log holds anything the user typed or attached. */
export function mealHasContent(log: MealLog | undefined): boolean {
  if (!log) return false;
  return Boolean(
    (log.description && log.description.trim()) ||
      (log.notes && log.notes.trim()) ||
      (log.photos && log.photos.length > 0) ||
      hasAnyValue(log.nutrition),
  );
}

export function hasAnyValue(n: NutritionValues | undefined): boolean {
  if (!n) return false;
  return NUTRITION_FIELDS.some((f) => typeof n[f] === 'number');
}

export interface DayTotals {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Meals marked eaten. */
  eaten: number;
  skipped: number;
  /** Live slots not marked yet. */
  pending: number;
  /** Eaten meals with no numbers at all — the totals understate the day by these. */
  eatenWithoutValues: number;
  /** Per field: true when an AI estimate is part of the sum. */
  estimated: Record<NutritionField, boolean>;
}

/**
 * Sum the day over meals marked eaten — the same rule the list colours by, so
 * the totals never disagree with the ticks. A skipped meal never counts, even
 * if it carries numbers from before it was marked skipped. (The first thing
 * typed into a meal marks it eaten, so this only excludes meals whose mark the
 * user cleared on purpose.)
 */
export function dayTotals(rows: MealRow[]): DayTotals {
  const t: DayTotals = {
    kcal: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    eaten: 0,
    skipped: 0,
    pending: 0,
    eatenWithoutValues: 0,
    estimated: { kcal: false, proteinG: false, carbsG: false, fatG: false },
  };
  for (const r of rows) {
    const log = r.log;
    if (log?.status === 'skipped') {
      t.skipped += 1;
      continue;
    }
    if (log?.status !== 'eaten') {
      if (r.slot) t.pending += 1;
      continue;
    }
    t.eaten += 1;
    const n = log?.nutrition;
    if (!hasAnyValue(n)) {
      t.eatenWithoutValues += 1;
      continue;
    }
    for (const f of NUTRITION_FIELDS) {
      t[f] += n?.[f] ?? 0;
      if (isEstimated(n, f)) t.estimated[f] = true;
    }
  }
  t.kcal = Math.round(t.kcal);
  t.proteinG = round1(t.proteinG);
  t.carbsG = round1(t.carbsG);
  t.fatG = round1(t.fatG);
  return t;
}

/**
 * Check one typed nutrition number. Returns a Hebrew message for a value that
 * must be refused, `null` when it is fine. Empty input (`''`) clears the field.
 */
export function checkNutritionValue(field: NutritionField, v: number | ''): string | null {
  if (v === '') return null;
  if (!Number.isFinite(v)) return 'מספר לא תקין';
  if (v < 0) return `${NUTRITION_RANGE[field].label} לא יכול להיות שלילי`;
  if (v > NUTRITION_RANGE[field].max) {
    return `${NUTRITION_RANGE[field].label} מעל ${NUTRITION_RANGE[field].max} לארוחה אחת — בדקו את המספר`;
  }
  return null;
}

export function checkTarget(field: keyof NutritionTargets, v: number | ''): string | null {
  if (v === '') return null;
  const r = TARGET_RANGE[field];
  const label = field === 'kcal' ? 'יעד קלוריות' : 'יעד חלבון';
  if (!Number.isFinite(v) || v < r.min || v > r.max) return `${label} צריך להיות בין ${r.min} ל-${r.max}`;
  return null;
}

/**
 * Apply one typed field to a nutrition record. A typed number is the user's
 * own: that field stops being an estimate, the others keep their mark.
 * Returns `undefined` once every field is empty, so an all-cleared record
 * doesn't linger as "has values".
 */
export function withNutritionField(
  cur: NutritionValues | undefined,
  field: NutritionField,
  v: number | '',
): NutritionValues | undefined {
  const next: NutritionValues = { ...(cur ?? { source: 'manual' }) };
  if (v === '') delete next[field];
  else next[field] = v;
  const est = (next.estimatedFields ?? []).filter((f) => f !== field && typeof next[f] === 'number');
  if (est.length > 0) next.estimatedFields = est;
  else {
    delete next.estimatedFields;
    next.source = 'manual';
  }
  return hasAnyValue(next) ? next : undefined;
}

/** True when this field's number is an unconfirmed AI estimate. */
export function isEstimated(n: NutritionValues | undefined, field: NutritionField): boolean {
  return Boolean(n?.estimatedFields?.includes(field) && typeof n[field] === 'number');
}

export type TargetSuggestion =
  | { ok: true; kcal: number; proteinG: number; weightKg: number }
  | { ok: false; missing: string[] };

/** Grams of protein per kg body weight. Middle of the 1.6–2.2 range for lifters. */
export const PROTEIN_PER_KG = 1.8;
/** Activity factor for 3–5 strength sessions a week. */
export const ACTIVITY_FACTOR = 1.55;

/**
 * Suggest daily targets from the body profile and the latest weigh-in:
 * protein = 1.8 g/kg, calories = Mifflin-St Jeor × 1.55 (maintenance).
 * Rounded to 5 g / 50 kcal — a target is a direction, not a measurement.
 * Says exactly what's missing instead of guessing it.
 */
export function suggestTargets(
  profile: BodyProfile | undefined,
  weightKg: number | undefined,
  year: number,
): TargetSuggestion {
  const missing: string[] = [];
  if (!weightKg || weightKg <= 0) missing.push('משקל גוף');
  if (!profile?.heightCm) missing.push('גובה');
  if (!profile?.birthYear) missing.push('שנת לידה');
  if (!profile?.sex) missing.push('מין');
  if (missing.length > 0 || !weightKg || !profile?.heightCm || !profile.birthYear || !profile.sex) {
    return { ok: false, missing };
  }
  const age = year - profile.birthYear;
  const bmr =
    10 * weightKg + 6.25 * profile.heightCm - 5 * age + (profile.sex === 'male' ? 5 : -161);
  return {
    ok: true,
    weightKg,
    kcal: Math.round((bmr * ACTIVITY_FACTOR) / 50) * 50,
    proteinG: Math.round((weightKg * PROTEIN_PER_KG) / 5) * 5,
  };
}

/** Next `order` for a new slot: after the last one. */
export function nextSlotOrder(slots: MealSlot[]): number {
  return slots.reduce((m, s) => Math.max(m, s.order), -1) + 1;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Text for a number that may be an estimate: "≈610". Wrap it in a
 * `<bdi dir="ltr">` when rendering, or RTL puts the sign after the digits.
 */
export function approxText(value: number, estimated: boolean): string {
  return `${estimated ? '≈' : ''}${value}`;
}
