import { describe, expect, it } from 'vitest';
import { niceAxis } from './niceAxis';
import { canonicalMuscleName } from './muscleName';

describe('niceAxis', () => {
  it('gives round, even ticks that contain the data', () => {
    expect(niceAxis([92.3, 109.1])).toEqual({ domain: [90, 110], ticks: [90, 95, 100, 105, 110] });
    expect(niceAxis([7.95, 9.5])).toEqual({ domain: [7.5, 9.5], ticks: [7.5, 8, 8.5, 9, 9.5] });
  });
  it('survives one value, repeated values and no data', () => {
    expect(niceAxis([80])).toEqual({ domain: [80, 80.5], ticks: [80, 80.5] });
    expect(niceAxis([null, undefined])).toEqual({});
  });
});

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
