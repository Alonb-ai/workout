import type { DraftExercise, DraftSet } from '@/features/workout/types';
import type { WatchEvent } from './protocol';
import { withReps } from '@/utils/sides';

/**
 * Folds sets logged on the watch into a workout draft. Pure: the caller loads
 * the draft, calls this, and writes the result back in one go.
 *
 * Rules, in the order they matter:
 *
 *  1. **Nothing the watch logged is dropped.** An event for an exercise that is
 *     not in the draft (removed or swapped on the phone, or a draft that was
 *     saved and wiped in the meantime) puts the exercise back, built from the
 *     plan when the caller could find it (`extras`) and from the event's
 *     snapshot otherwise. An event pointing past the last set adds sets.
 *  2. **The newer action wins, per set.** A set the phone ticked AFTER the watch
 *     event (its `completedAt` is later) keeps the phone's values. Everything
 *     else takes the watch's: the watch is where the set was just done.
 *  3. **Each event id counts once.** Duplicates within a batch are ignored;
 *     across batches the native inbox already deduplicates, and re-applying the
 *     same event is harmless because of rule 2.
 *
 * Events are applied in tap order (`at`), so tick → untick → tick on the watch
 * ends ticked, whatever order the radio delivered them in.
 */
export interface ApplyResult {
  drafts: DraftExercise[];
  /** Event ids written into the draft. */
  applied: string[];
  /** Event ids that lost to a newer phone action (rule 2). Still acknowledged. */
  superseded: string[];
  /** Exercises that were not in the draft and were put back for an event. */
  readded: string[];
  changed: boolean;
}

/** Default rest when an exercise comes back from an event snapshot alone. */
const FALLBACK_REST_SEC = 90;

/** Minimal card for an exercise the plan no longer has: keeps the sets, nothing else. */
export function fallbackDraftFromEvent(ev: WatchEvent, order: number): DraftExercise {
  return {
    exerciseId: ev.exerciseId,
    exerciseName: ev.exerciseName.trim() || 'תרגיל מהשעון',
    muscleGroupId: '',
    muscleGroupName: '',
    targetSets: 0,
    targetRepsMin: ev.reps > 0 ? ev.reps : 1,
    targetRepsMax: ev.reps > 0 ? ev.reps : 1,
    barWeight: 0,
    isMachine: false,
    defaultRestSec: FALLBACK_REST_SEC,
    sessionNote: '',
    order,
    sets: [],
  };
}

/** A new planned row copies the last planned row's numbers as ghosts (like "add set"). */
function blankSetAfter(sets: DraftSet[]): DraftSet {
  const last = [...sets].reverse().find((s) => !s.isDrop);
  const ghostWeight = last ? (last.weight === '' ? last.ghostWeight : Number(last.weight)) : undefined;
  const ghostReps = last ? (last.reps === '' ? last.ghostReps : Number(last.reps)) : undefined;
  return {
    setNumber: sets.length + 1,
    weight: '',
    reps: '',
    completed: false,
    ...(ghostWeight !== undefined ? { ghostWeight } : {}),
    ...(ghostReps !== undefined ? { ghostReps } : {}),
    ...(last?.sides ? { sides: { right: '', left: '' } } : {}),
  };
}

function sortEvents(events: WatchEvent[]): WatchEvent[] {
  const seen = new Set<string>();
  const unique: WatchEvent[] = [];
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    unique.push(e);
  }
  return unique.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Exercise ids the events need that the draft does not hold. */
export function missingExerciseIds(drafts: DraftExercise[], events: WatchEvent[]): string[] {
  const have = new Set(drafts.map((d) => d.exerciseId));
  const out: string[] = [];
  for (const e of events) {
    if (!have.has(e.exerciseId) && !out.includes(e.exerciseId)) out.push(e.exerciseId);
  }
  return out;
}

export function applyWatchEvents(
  drafts: DraftExercise[],
  events: WatchEvent[],
  extras: ReadonlyMap<string, DraftExercise> = new Map(),
): ApplyResult {
  const next = drafts.map((d) => ({ ...d, sets: [...d.sets] }));
  const fromSnapshot = new Set<string>();
  const result: ApplyResult = { drafts: next, applied: [], superseded: [], readded: [], changed: false };

  for (const ev of sortEvents(events)) {
    let ex = next.find((d) => d.exerciseId === ev.exerciseId);
    // An untick for a set the draft does not hold has nothing to undo: it must
    // not bring an exercise back or append empty rows.
    if (!ev.done && (!ex || ev.setIndex >= ex.sets.length)) {
      result.applied.push(ev.id);
      continue;
    }
    if (!ex) {
      const extra = extras.get(ev.exerciseId);
      ex = extra
        ? { ...extra, order: next.length, sets: [...extra.sets] }
        : fallbackDraftFromEvent(ev, next.length);
      if (!extra) fromSnapshot.add(ev.exerciseId);
      next.push(ex);
      result.readded.push(ev.exerciseId);
      result.changed = true;
    }

    while (ex.sets.length <= ev.setIndex) {
      ex.sets.push(blankSetAfter(ex.sets));
      result.changed = true;
    }

    const cur = ex.sets[ev.setIndex]!;
    // Rule 2: the phone ticked (or re-ticked) this set after the watch did.
    if (cur.completed && (cur.completedAt ?? 0) > ev.at) {
      result.superseded.push(ev.id);
      continue;
    }

    const { completedAt: _prev, ...rest } = cur;
    void _prev;
    const updated: DraftSet = ev.done
      ? { ...withReps(rest, ev.reps), weight: ev.weight, completed: true, completedAt: ev.at, ...(ev.rpe !== undefined ? { rpe: ev.rpe } : {}) }
      : // Unticked with no rep count chosen: leave the row's numbers to the phone.
        ev.reps > 0
        ? { ...withReps(rest, ev.reps), weight: ev.weight, completed: false }
        : { ...rest, completed: false };
    const same =
      updated.completed === cur.completed &&
      updated.weight === cur.weight &&
      updated.reps === cur.reps &&
      updated.sides?.right === cur.sides?.right &&
      updated.sides?.left === cur.sides?.left &&
      updated.rpe === cur.rpe &&
      updated.completedAt === cur.completedAt;
    if (!same) {
      ex.sets[ev.setIndex] = updated;
      result.changed = true;
    }
    result.applied.push(ev.id);
  }

  // An exercise rebuilt from a bare snapshot has no plan: its "planned" sets
  // are simply the ones that were logged, so it never reads as unfinished.
  for (const d of next) {
    if (fromSnapshot.has(d.exerciseId)) {
      d.targetSets = d.sets.filter((s) => !s.isDrop).length;
    }
  }
  return result;
}
