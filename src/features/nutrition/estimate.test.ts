import { describe, it, expect, vi } from 'vitest';
import type { MealLog } from '@/types';
import {
  EstimateError,
  applyEstimate,
  estimateMeal,
  hasTypedValues,
  validateEstimate,
  type Estimate,
  type Estimator,
  type RawEstimate,
} from './estimate';
import { buildUserText, friendlyError, makeClaudeEstimator } from './claudeEstimator';

const T = 1_700_000_000_000;
const good: RawEstimate = {
  kcal: 512.4,
  proteinG: 31.26,
  carbsG: 40,
  fatG: 22.04,
  items: [{ name: 'חביתה', amount: '2 ביצים' }],
  confidence: 'high',
};
const input = { description: 'חביתה', notes: '', photos: [] };

const fake = (id: Estimator['id'], available: boolean, run: () => Promise<RawEstimate>): Estimator => ({
  id,
  available: async () => available,
  run,
});

const meal = (extra: Partial<MealLog> = {}): MealLog => ({
  id: 'm',
  slotId: 's',
  date: '2026-12-07',
  slotName: 'בוקר',
  createdAt: T,
  updatedAt: T,
  ...extra,
});

describe('validateEstimate', () => {
  it('rounds kcal to whole and grams to 0.1, keeps items and confidence', () => {
    const e = validateEstimate(good, 'ai-apple', T);
    expect(e.values).toEqual({ kcal: 512, proteinG: 31.3, carbsG: 40, fatG: 22 });
    expect(e.info).toMatchObject({ source: 'ai-apple', confidence: 'high', at: T });
    expect(e.info.items).toEqual([{ name: 'חביתה', amount: '2 ביצים' }]);
  });

  it.each([
    ['missing', { ...good, fatG: undefined }],
    ['negative', { ...good, proteinG: -1 }],
    ['absurd', { ...good, kcal: 99_999 }],
    ['string', { ...good, carbsG: '40' }],
    ['NaN', { ...good, kcal: Number.NaN }],
  ])('refuses the whole answer when a number is %s', (_, raw) => {
    expect(() => validateEstimate(raw as RawEstimate, 'ai-claude', T)).toThrow(EstimateError);
  });

  it('refuses all zeros (no food found)', () => {
    expect(() => validateEstimate({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }, 'ai-apple', T)).toThrow(
      /לא זוהה אוכל/,
    );
  });

  it('sanitises junk items and an unknown confidence', () => {
    const e = validateEstimate({ ...good, items: [null, 5, { name: '' }, { name: 'x'.repeat(100) }], confidence: 'sure' }, 'ai-apple', T);
    expect(e.info.items).toHaveLength(1);
    expect(e.info.items[0].name).toHaveLength(60);
    expect(e.info.confidence).toBe('medium');
  });
});

describe('estimateMeal routing', () => {
  it('refuses an empty meal before calling anything', async () => {
    const run = vi.fn(async () => good);
    await expect(estimateMeal({ description: '  ', notes: 'x', photos: [] }, [fake('ai-apple', true, run)])).rejects.toMatchObject({ kind: 'empty' });
    expect(run).not.toHaveBeenCalled();
  });

  it('a photo alone is enough to estimate', async () => {
    const e = await estimateMeal({ description: '', notes: '', photos: ['data:image/jpeg;base64,AAA'] }, [fake('ai-apple', true, async () => good)]);
    expect(e.info.source).toBe('ai-apple');
  });

  it('Apple first; Claude is not called when Apple answers', async () => {
    const claude = vi.fn(async () => good);
    const e = await estimateMeal(input, [fake('ai-apple', true, async () => good), fake('ai-claude', true, claude)]);
    expect(e.info.source).toBe('ai-apple');
    expect(claude).not.toHaveBeenCalled();
  });

  it('falls back to Claude when Apple is unavailable or fails', async () => {
    const a = await estimateMeal(input, [fake('ai-apple', false, async () => good), fake('ai-claude', true, async () => good)]);
    expect(a.info.source).toBe('ai-claude');
    const b = await estimateMeal(input, [
      fake('ai-apple', true, async () => {
        throw new Error('boom');
      }),
      fake('ai-claude', true, async () => good),
    ]);
    expect(b.info.source).toBe('ai-claude');
  });

  it('an availability check that throws counts as unavailable', async () => {
    const broken: Estimator = { id: 'ai-apple', available: () => Promise.reject(new Error('x')), run: async () => good };
    await expect(estimateMeal(input, [broken])).rejects.toMatchObject({ kind: 'no-estimator' });
  });

  it('says why when nothing can run, and passes on the last readable error', async () => {
    await expect(estimateMeal(input, [fake('ai-apple', false, async () => good)])).rejects.toMatchObject({ kind: 'no-estimator' });
    await expect(
      estimateMeal(input, [
        fake('ai-claude', true, async () => {
          throw new EstimateError('מפתח Claude לא תקין', 'failed');
        }),
      ]),
    ).rejects.toThrow('מפתח Claude לא תקין');
    await expect(
      estimateMeal(input, [
        fake('ai-claude', true, async () => {
          throw new TypeError('fetch failed');
        }),
      ]),
    ).rejects.toMatchObject({ kind: 'failed' });
  });
});

describe('applyEstimate', () => {
  const est: Estimate = validateEstimate(good, 'ai-claude', T);

  it('fills an empty meal and marks every field as estimated', () => {
    const m = applyEstimate(meal(), est, false);
    expect(m.nutrition).toMatchObject({ kcal: 512, proteinG: 31.3, source: 'ai-claude' });
    expect(m.nutrition?.estimatedFields).toEqual(['kcal', 'proteinG', 'carbsG', 'fatG']);
    expect(m.estimate?.items).toHaveLength(1);
  });

  it('never replaces a typed number unless asked to', () => {
    const typed = meal({ nutrition: { proteinG: 40, source: 'manual' } });
    expect(hasTypedValues(typed.nutrition)).toBe(true);
    const keep = applyEstimate(typed, est, false);
    expect(keep.nutrition?.proteinG).toBe(40);
    expect(keep.nutrition?.estimatedFields).toEqual(['kcal', 'carbsG', 'fatG']);
    const all = applyEstimate(typed, est, true);
    expect(all.nutrition?.proteinG).toBe(31.3);
    expect(all.nutrition?.estimatedFields).toHaveLength(4);
  });

  it('a second estimate refreshes earlier estimated numbers but not typed ones', () => {
    const first = applyEstimate(meal({ nutrition: { fatG: 10, source: 'manual' } }), est, false);
    const second = applyEstimate(first, validateEstimate({ ...good, kcal: 700 }, 'ai-apple', T + 1), false);
    expect(second.nutrition?.kcal).toBe(700);
    expect(second.nutrition?.fatG).toBe(10);
    expect(second.nutrition?.source).toBe('ai-apple');
  });

  it('leaves a fully typed meal untouched (no estimate label on the user\'s own numbers)', () => {
    const typed = meal({ nutrition: { kcal: 1, proteinG: 2, carbsG: 3, fatG: 4, source: 'manual' } });
    expect(applyEstimate(typed, est, false)).toBe(typed);
  });
});

describe('Claude estimator', () => {
  it('is available only with a key', async () => {
    expect(await makeClaudeEstimator(async () => ({})).available()).toBe(false);
    expect(await makeClaudeEstimator(async () => ({ apiKey: '  ' })).available()).toBe(false);
    expect(await makeClaudeEstimator(async () => ({ apiKey: 'sk-ant-x' })).available()).toBe(true);
  });

  it('puts description and notes in the prompt', () => {
    expect(buildUserText({ description: ' סלט ', notes: 'בלי שמן', photos: [] })).toBe('What I ate: סלט\nNotes: בלי שמן');
    expect(buildUserText({ description: '', notes: '', photos: ['x'] })).toBe('What I ate: (see photo)');
  });

  it('maps API failures to Hebrew the user can act on', () => {
    expect(friendlyError({ status: 401 }).message).toMatch(/מפתח Claude לא תקין/);
    expect(friendlyError({ status: 402 }).message).toMatch(/יתרה/);
    expect(friendlyError({ status: 429 }).message).toMatch(/עמוס/);
    expect(friendlyError(new TypeError('Failed to fetch')).message).toMatch(/אינטרנט/);
    expect(friendlyError({ status: 500 }).message).toMatch(/נכשלה/);
  });
});
