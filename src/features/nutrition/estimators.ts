import { db } from '@/db/db';
import { appleEstimator } from '@/native/nutritionEstimator';
import { makeClaudeEstimator } from './claudeEstimator';
import type { Estimator } from './estimate';

/** Apple Intelligence first, then the owner's Claude key (decided 2026-12-07). */
export function defaultEstimators(): Estimator[] {
  return [
    appleEstimator,
    makeClaudeEstimator(async () => {
      const s = await db.settings.get('singleton');
      return { apiKey: s?.claudeApiKey, model: s?.claudeModel };
    }),
  ];
}
