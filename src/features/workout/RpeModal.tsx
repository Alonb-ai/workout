import { Modal } from '@/components/Modal';

interface Props {
  open: boolean;
  exerciseName: string;
  onPick: (rpe: number) => void;
  onSkip: () => void;
}

const SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Asked once, when the last set of an exercise is ticked. The owner never opened
 * the RPE field behind ⋯, so the question comes to him: one tap answers it, and
 * "דלג" and the backdrop all skip it. A small centred card, not a bottom sheet
 * (owner, 2026-12-24).
 */
export function RpeModal({ open, exerciseName, onPick, onSkip }: Props) {
  return (
    <Modal
      open={open}
      onClose={onSkip}
      placement="center"
      title={
        <>
          <span className="block truncate text-xs font-normal text-fg-muted">{exerciseName}</span>
          <span className="mt-1 block text-base">כמה קשה היה הסט האחרון?</span>
        </>
      }
    >
      <div
        className="grid grid-cols-5 justify-items-center gap-y-2"
        role="group"
        aria-label="דירוג מאמץ RPE"
      >
        {SCALE.map((n) => (
          <button
            key={n}
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.07] text-xl font-semibold tabular-nums transition-[transform,background,color] duration-150 active:scale-90 active:bg-accent active:text-ink-950"
            aria-label={`RPE ${n}`}
            onClick={() => onPick(n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-3 flex justify-between px-1 text-2xs text-fg-muted">
        <span>1 = קל מאוד</span>
        <span>10 = כשל</span>
      </div>

      <p className="mt-4 text-center text-xs leading-relaxed text-fg-muted">
        <bdi>RPE</bdi> הוא דירוג המאמץ.
        <br />
        נשארו לך 2 חזרות? בחר 8. אף אחת? 10.
      </p>

      <button
        type="button"
        className="mt-1 h-11 w-full rounded-xl text-sm font-medium text-fg-muted transition-colors hover:text-fg"
        onClick={onSkip}
      >
        דלג
      </button>
    </Modal>
  );
}
