import { useEffect, useState } from 'react';
import { RpeModal } from './RpeModal';
import { askedExercise, useRpeAsk, type RpeAsk } from './rpeAsk';
import type { DraftExercise } from './types';

interface Props {
  workoutId: string | null;
  drafts: DraftExercise[];
  onPick: (ask: RpeAsk, rpe: number) => void;
}

/** Asks for the RPE of an exercise finished on the Dynamic Island. See rpeAsk.ts. */
export function RemoteRpeAsk({ workoutId, drafts, onPick }: Props) {
  const ask = useRpeAsk((s) => s.ask);
  const exercise = ask?.workoutId === workoutId ? askedExercise(ask, drafts) : null;
  const [open, setOpen] = useState(false);

  // Never on top of another sheet: then it waits for the next change to the workout.
  useEffect(() => {
    setOpen((was) => !!exercise && (was || !document.querySelector('[role="dialog"]')));
  }, [exercise]);

  const answer = (rpe: number | null) => {
    if (ask && rpe !== null) onPick(ask, rpe);
    useRpeAsk.setState({ ask: null });
  };
  return (
    <RpeModal
      open={open && !!exercise}
      exerciseName={exercise?.exerciseName ?? ''}
      onPick={answer}
      onSkip={() => answer(null)}
    />
  );
}
