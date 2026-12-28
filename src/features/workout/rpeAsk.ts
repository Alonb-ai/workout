import { create } from 'zustand';
import type { WatchEvent } from '@/features/watch/protocol';
import type { DraftExercise, DraftSet } from './types';

/**
 * The RPE question for a set that was not ticked on its card: on the Dynamic
 * Island, the lock screen or the watch. The card asks by itself only for its
 * own ✓, so a delivery that finished an exercise leaves the question here and
 * `RemoteRpeAsk` puts it up when the workout is on screen.
 *
 * In memory on purpose: it is a question about a set done just now, not data.
 */
export interface RpeAsk {
  workoutId: string;
  exerciseId: string;
  setIndex: number;
}

export const useRpeAsk = create<{ ask: RpeAsk | null }>(() => ({ ask: null }));

/** Later than this nobody remembers how hard the set was. */
const ASK_WITHIN_MS = 60 * 60_000;

export function hasRpe(set: DraftSet): boolean {
  return set.rpe !== undefined && set.rpe !== '';
}

/** The exercise the question is about, or null once it no longer applies. */
export function askedExercise(ask: RpeAsk | null, drafts: DraftExercise[]): DraftExercise | null {
  const d = ask && drafts.find((x) => x.exerciseId === ask.exerciseId);
  const set = d?.sets[ask!.setIndex];
  return d && set && !hasRpe(set) && d.sets.every((s) => s.completed) ? d : null;
}

/** `drafts` = the draft with the events already in it. */
export function askAfterDelivery(events: WatchEvent[], drafts: DraftExercise[], now = Date.now()): void {
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const { workoutId, exerciseId, setIndex } = e;
    const { ask } = useRpeAsk.getState();
    if (e.rpe !== undefined) {
      // Rated or skipped where the set was ticked.
      if (ask?.exerciseId === exerciseId && ask.setIndex === setIndex) useRpeAsk.setState({ ask: null });
    } else if (e.done && now - e.at < ASK_WITHIN_MS && askedExercise({ workoutId, exerciseId, setIndex }, drafts)) {
      // Only the set that finished it, not the ones delivered along with it.
      const sets = drafts.find((d) => d.exerciseId === exerciseId)!.sets;
      if (sets.some((s, i) => i !== setIndex && (s.completedAt ?? 0) > e.at)) continue;
      useRpeAsk.setState({ ask: { workoutId, exerciseId, setIndex } });
    }
  }
}
