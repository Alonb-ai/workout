import { describe, expect, it } from 'vitest';
import { ghostForSide, repsText, splitSet, unsplitSet, withReps, withSides } from './sides';

describe('split sets', () => {
  it('keeps reps at the weaker of the sides filled in', () => {
    const s = splitSet<{ reps: number | ''; sides?: { right: number | ''; left: number | '' } }>({ reps: '' });
    expect(s).toEqual({ reps: '', sides: { right: '', left: '' } });
    expect(withSides(s, { right: 10, left: '' }).reps).toBe(10);
    expect(withSides(s, { right: 10, left: 8 }).reps).toBe(8);
    expect(unsplitSet(withSides(s, { right: 10, left: 8 }))).toEqual({ reps: 8 });
  });

  it('a rep count from the watch keeps matching sides and replaces others', () => {
    const s = { reps: 8, sides: { right: 10, left: 8 } };
    expect(withReps(s, 8)).toEqual(s);
    expect(withReps(s, 9)).toEqual({ reps: 9, sides: { right: 9, left: 9 } });
    expect(withReps({ reps: 8 }, 9)).toEqual({ reps: 9 });
  });

  it('an empty side aims at the target, else at what the other side did', () => {
    expect(ghostForSide({ right: 9, left: '' }, 'left', 10)).toBe(10);
    expect(ghostForSide({ right: 9, left: '' }, 'left', undefined)).toBe(9);
    expect(ghostForSide({ right: '', left: '' }, 'left', undefined)).toBeUndefined();
  });

  it('prints both sides only when they differ', () => {
    expect(repsText({ reps: 8, sides: { right: 10, left: 8 } })).toBe('10/8');
    expect(repsText({ reps: 8, sides: { right: 8, left: 8 } })).toBe('8');
    expect(repsText({ reps: 8, sides: { right: 8 } })).toBe('8');
  });
});
