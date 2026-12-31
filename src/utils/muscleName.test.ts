import { describe, expect, it } from 'vitest';
import { canonicalMuscleName } from './muscleName';

describe('canonicalMuscleName', () => {
  it('merges exact synonyms and leaves other names alone', () => {
    expect(canonicalMuscleName('טריצפס')).toBe('יד אחורית');
    expect(canonicalMuscleName(' Biceps ')).toBe('יד קדמית');
    expect(canonicalMuscleName('גב עליון')).toBe('גב עליון');
    expect(canonicalMuscleName('')).toBe('אחר');
  });
  it('files exercises rescued from an old plan under their own muscle', () => {
    expect(canonicalMuscleName('תרגילים שמורים', 'לחיצת חזה במוט')).toBe('חזה');
  });
});
