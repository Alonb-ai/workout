import type { MealEstimateInfo, MealLog, NutritionValues } from '@/types';
import { NUTRITION_FIELDS, NUTRITION_RANGE, type NutritionField } from './nutrition';

/**
 * AI nutrition estimate: input, validation, and the route between estimators.
 * Order (owner's choice, 2026-12-07): Apple Intelligence on the device → his
 * own Claude API key → nothing (the sheet offers manual entry). Estimators are
 * injected so the routing is unit-tested without a phone or a network.
 */

export interface EstimateInput {
  description: string;
  notes: string;
  /** JPEG data URLs, already shrunk (≤ 640 px). */
  photos: string[];
}

/** What any estimator must hand back. Numbers are per whole meal. */
export interface RawEstimate {
  kcal: unknown;
  proteinG: unknown;
  carbsG: unknown;
  fatG: unknown;
  items?: unknown;
  confidence?: unknown;
  model?: unknown;
}

export interface Estimate {
  values: Record<NutritionField, number>;
  info: MealEstimateInfo;
}

export type EstimatorId = 'ai-apple' | 'ai-claude';

export interface Estimator {
  id: EstimatorId;
  /** Resolves `true` only when this estimator can run right now. */
  available: () => Promise<boolean>;
  run: (input: EstimateInput) => Promise<RawEstimate>;
}

/** Why no estimate came back, worded for the person, in Hebrew. */
export class EstimateError extends Error {
  constructor(
    message: string,
    readonly kind: 'empty' | 'no-estimator' | 'failed' | 'invalid',
  ) {
    super(message);
    this.name = 'EstimateError';
  }
}

export function canEstimate(input: EstimateInput): boolean {
  return input.description.trim().length > 0 || input.photos.length > 0;
}

/**
 * Check an estimator's answer. An answer with a missing, negative or absurd
 * number is refused whole — half an estimate presented as an estimate is
 * worse than none. Rounds to what the screen shows (kcal whole, grams 0.1).
 */
export function validateEstimate(raw: RawEstimate, source: EstimatorId, at: number): Estimate {
  const values = {} as Record<NutritionField, number>;
  for (const f of NUTRITION_FIELDS) {
    const v = typeof raw[f] === 'number' ? raw[f] : Number.NaN;
    if (!Number.isFinite(v) || v < 0 || v > NUTRITION_RANGE[f].max) {
      throw new EstimateError('ההערכה שהתקבלה לא הגיונית — נסו לתאר את הארוחה יותר בפירוט', 'invalid');
    }
    values[f] = f === 'kcal' ? Math.round(v) : Math.round(v * 10) / 10;
  }
  if (values.kcal === 0 && values.proteinG === 0 && values.carbsG === 0 && values.fatG === 0) {
    throw new EstimateError('לא זוהה אוכל בתיאור או בתמונה', 'invalid');
  }
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter(
          (it): it is { name: unknown; amount: unknown } => typeof it === 'object' && it !== null && 'name' in it,
        )
        .map((it) => ({
          name: String(it.name).slice(0, 60),
          amount: typeof it.amount === 'string' ? it.amount.slice(0, 40) : '',
        }))
        .filter((it) => it.name.trim().length > 0)
        .slice(0, 12)
    : [];
  const confidence =
    raw.confidence === 'low' || raw.confidence === 'medium' || raw.confidence === 'high'
      ? raw.confidence
      : 'medium';
  const model = typeof raw.model === 'string' && raw.model ? raw.model : source;
  return { values, info: { source, model, items, confidence, at } };
}

/**
 * Try each estimator in order; the first that is available and returns a
 * valid answer wins. A failure moves on to the next one. When none can run,
 * says why in a way the person can act on.
 */
export async function estimateMeal(
  input: EstimateInput,
  estimators: Estimator[],
  now: () => number = Date.now,
): Promise<Estimate> {
  if (!canEstimate(input)) throw new EstimateError('כתבו מה אכלתם או הוסיפו תמונה', 'empty');
  let lastError: unknown = null;
  let anyAvailable = false;
  for (const e of estimators) {
    let ok = false;
    try {
      ok = await e.available();
    } catch {
      ok = false;
    }
    if (!ok) continue;
    anyAvailable = true;
    try {
      return validateEstimate(await e.run(input), e.id, now());
    } catch (err) {
      lastError = err;
    }
  }
  if (!anyAvailable) {
    throw new EstimateError(
      'אין כרגע מנוע הערכה זמין: Apple Intelligence עובד רק באפליקציית האייפון, ומפתח Claude לא הוגדר בהגדרות',
      'no-estimator',
    );
  }
  if (lastError instanceof EstimateError) throw lastError;
  throw new EstimateError('ההערכה נכשלה — בדקו חיבור לאינטרנט ונסו שוב', 'failed');
}

/**
 * Write an estimate into a meal. Only fields the user hasn't typed are filled
 * (a typed number always wins), unless `overwrite` — the user asked to
 * replace everything. Filled fields are marked as estimated.
 */
export function applyEstimate(cur: MealLog, est: Estimate, overwrite: boolean): MealLog {
  const n: NutritionValues = { ...(cur.nutrition ?? { source: 'manual' }) };
  const estimated = new Set(n.estimatedFields ?? []);
  for (const f of NUTRITION_FIELDS) {
    const typed = typeof n[f] === 'number' && !estimated.has(f);
    if (typed && !overwrite) continue;
    n[f] = est.values[f];
    estimated.add(f);
  }
  const fields = NUTRITION_FIELDS.filter((f) => estimated.has(f));
  if (fields.length === 0) return cur; // every number was typed: nothing to fill
  n.estimatedFields = fields;
  n.source = est.info.source;
  return { ...cur, nutrition: n, estimate: est.info };
}

/** True when the meal has numbers the user typed (an estimate would not replace them). */
export function hasTypedValues(n: NutritionValues | undefined): boolean {
  if (!n) return false;
  return NUTRITION_FIELDS.some((f) => typeof n[f] === 'number' && !n.estimatedFields?.includes(f));
}
