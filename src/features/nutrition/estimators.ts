import { db } from '@/db/db';
import { appleEstimator } from '@/native/nutritionEstimator';
import { makeClaudeEstimator } from './claudeEstimator';
import type { Estimator } from './estimate';
import { AI_PROXY_URL, aiDeviceId, makeProxyEstimator } from './proxyEstimator';

/**
 * Apple Intelligence first (on the device, free). Then Claude: with the
 * user's own key if they typed one in Settings, else through Iron Track's
 * proxy, which holds the owner's key and rate-limits every device (2026-12-07).
 */
export function defaultEstimators(): Estimator[] {
  const settings = () => db.settings.get('singleton');
  return [
    appleEstimator,
    makeClaudeEstimator(async () => {
      const s = await settings();
      return { apiKey: s?.claudeApiKey, model: s?.claudeModel };
    }),
    makeProxyEstimator(async () => ({ url: AI_PROXY_URL, model: (await settings())?.claudeModel, deviceId: aiDeviceId })),
  ];
}
