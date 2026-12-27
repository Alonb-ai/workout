import { inferMuscles, MUSCLE_LABEL } from './exerciseCatalog';

/**
 * Logs snapshot the muscle-group name as it was typed, so an old plan's
 * "טריצפס" and a new one's "יד אחורית" showed up as two muscles in the charts.
 * Only exact synonyms are merged; any other name is the user's own and stays.
 */
const SYNONYMS: Record<string, string> = {
  טריצפס: 'יד אחורית',
  triceps: 'יד אחורית',
  ביצפס: 'יד קדמית',
  biceps: 'יד קדמית',
};

/** Where an old import parked exercises whose group was gone: a bucket, not a muscle. */
const RESCUED = 'תרגילים שמורים';

export function canonicalMuscleName(name: string | undefined, exerciseName = ''): string {
  const t = name?.trim() ?? '';
  if (t === RESCUED) {
    const [primary] = inferMuscles({ name: exerciseName });
    return primary ? MUSCLE_LABEL[primary] : 'אחר';
  }
  return t === '' ? 'אחר' : (SYNONYMS[t.toLowerCase()] ?? t);
}
