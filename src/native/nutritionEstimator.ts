import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';
import type { EstimateInput, Estimator, RawEstimate } from '@/features/nutrition/estimate';

/**
 * Bridge to `ios/App/App/NutritionEstimatorPlugin.swift`: Apple's on-device
 * Foundation Models (Apple Intelligence). Free, no key, nothing leaves the
 * phone. Needs iOS 26+ with Apple Intelligence on (photos: iOS 27 + an app built with the iOS 27 SDK);
 * anywhere else `availability()` says no and the next estimator is tried.
 */
interface NutritionEstimatorPlugin {
  availability(): Promise<{ available: boolean; reason?: string }>;
  estimate(options: EstimateInput): Promise<RawEstimate>;
}

const Native = registerPlugin<NutritionEstimatorPlugin>('NutritionEstimator');

/** Human-readable status for Settings; `null` outside the iOS app. */
export async function appleIntelligenceStatus(): Promise<{ available: boolean; reason: string } | null> {
  if (!isNativeApp()) return null;
  try {
    const r = await Native.availability();
    return { available: r.available, reason: r.reason ?? '' };
  } catch {
    return { available: false, reason: 'unsupported' };
  }
}

export const appleEstimator: Estimator = {
  id: 'ai-apple',
  available: async () => (await appleIntelligenceStatus())?.available ?? false,
  run: (input) => Native.estimate(input),
};
