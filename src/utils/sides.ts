import type { SetSides } from '@/types';

/**
 * One set done one arm / one leg at a time: two rep counts, one weight.
 *
 * `reps` stays the set's single number everywhere (volume, 1RM, progression,
 * the watch) and is always the WEAKER side: a target is met only when both
 * sides met it, and an exercise doesn't jump in volume the day it is split.
 * Everything that writes `sides` must write `reps` through here.
 */

/** Sides as edited: '' is a side not filled in yet. Right comes first. */
export interface DraftSides {
  right: number | '';
  left: number | '';
}

interface SplittableSet {
  reps: number | '';
  sides?: DraftSides;
}

/** The set's one rep count: the weaker of the sides filled in so far. */
export function repsOfSides(s: DraftSides): number | '' {
  const filled = [s.right, s.left].filter((v): v is number => v !== '');
  return filled.length === 0 ? '' : Math.min(...filled);
}

export function withSides<T extends SplittableSet>(set: T, sides: DraftSides): T {
  return { ...set, sides, reps: repsOfSides(sides) };
}

/** Split a set, both sides starting from what it already says. */
export function splitSet<T extends SplittableSet>(set: T): T {
  return set.sides ? set : { ...set, sides: { right: set.reps, left: set.reps } };
}

/** Back to one number (the weaker side). */
export function unsplitSet<T extends SplittableSet>(set: T): T {
  const { sides: _sides, ...rest } = set;
  void _sides;
  return rest as T;
}

/**
 * Set one rep count from outside the row (the watch, a typed total). A split
 * set stays split: its sides are kept if they already add up to that number.
 */
export function withReps<T extends SplittableSet>(set: T, reps: number): T {
  if (!set.sides) return { ...set, reps };
  const both = set.sides.right !== '' && set.sides.left !== '';
  if (both && repsOfSides(set.sides) === reps) return { ...set, reps };
  return withSides(set, { right: reps, left: reps });
}

/** What an empty side will be logged as: the target, else what the other side did. */
export function ghostForSide(
  sides: DraftSides,
  side: keyof DraftSides,
  ghostReps: number | undefined,
): number | undefined {
  if (ghostReps !== undefined && ghostReps > 0) return ghostReps;
  const other = sides[side === 'right' ? 'left' : 'right'];
  return other === '' || other <= 0 ? undefined : other;
}

/** For the saved log: only the sides that hold a number, or nothing at all. */
export function sidesForLog(sides: DraftSides | undefined): SetSides | undefined {
  if (!sides) return undefined;
  const out: SetSides = {
    ...(sides.right !== '' ? { right: sides.right } : {}),
    ...(sides.left !== '' ? { left: sides.left } : {}),
  };
  return out.right === undefined && out.left === undefined ? undefined : out;
}

/** "10/9" (right/left) when the sides differ, else just "10". */
export function repsText(s: { reps: number | ''; sides?: SetSides | DraftSides }): string {
  const { right, left } = s.sides ?? {};
  if (right === undefined || left === undefined || right === '' || left === '' || right === left) {
    return String(s.reps);
  }
  return `${right}/${left}`;
}

/** "ימין 10 · שמאל 9" for the journal; null when the set wasn't split. */
export function sidesLabel(sides: SetSides | undefined): string | null {
  if (!sides) return null;
  return `ימין ${sides.right ?? '—'} · שמאל ${sides.left ?? '—'}`;
}
