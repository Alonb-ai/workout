import { Modal } from '@/components/Modal';
import { cn } from '@/utils/cn';

interface Props {
  open: boolean;
  exerciseName: string;
  onPick: (rpe: number) => void;
  onSkip: () => void;
}

const SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Easy → failure, as a faint tint so the scale reads before the digits do. */
function effortTone(n: number): string {
  if (n <= 4) return 'border-good/25 bg-good/[0.06] text-good';
  if (n <= 7) return 'border-accent/30 bg-accent/[0.07] text-accent-text';
  return 'border-bad/30 bg-bad/[0.07] text-bad';
}

/**
 * Asked once, when the last set of an exercise is ticked. The owner never opened
 * the RPE field behind ⋯, so the question comes to him: one tap answers it, and
 * "דלג", ✕ and the backdrop all skip it. A small centred card, not a bottom sheet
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
          <span className="block truncate text-2xs font-semibold text-fg-dim">{exerciseName}</span>
          <span className="mt-0.5 block">כמה קשה היה הסט האחרון?</span>
        </>
      }
    >
      <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="דירוג מאמץ RPE">
        {SCALE.map((n) => (
          <button
            key={n}
            type="button"
            className={cn(
              'num-display flex h-12 min-w-11 items-center justify-center rounded-xl border text-lg',
              'transition-transform duration-150 active:scale-90',
              effortTone(n),
            )}
            aria-label={`RPE ${n}`}
            onClick={() => onPick(n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs font-semibold">
        <span className="text-good">1 = קל מאוד</span>
        <span className="text-bad">10 = כשל</span>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-fg-muted">
        <bdi className="font-semibold text-fg">RPE</bdi> הוא דירוג המאמץ. בחר לפי כמה חזרות עוד
        היית מצליח: 0 נשארו = 10, אחת = 9, שתיים = 8.
      </p>

      <button type="button" className="btn-subtle mt-1 w-full justify-center" onClick={onSkip}>
        דלג
      </button>
    </Modal>
  );
}
