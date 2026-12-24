import { Modal } from '@/components/Modal';
import { cn } from '@/utils/cn';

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
 * "דלג", the backdrop or a swipe down all skip it.
 */
export function RpeModal({ open, exerciseName, onPick, onSkip }: Props) {
  return (
    <Modal
      open={open}
      onClose={onSkip}
      size="sm"
      title={
        <>
          <span className="eyebrow block">{exerciseName}</span>
          <span className="mt-0.5 block">כמה קשה היה הסט האחרון?</span>
        </>
      }
    >
      <p className="text-xs text-fg-muted">
        <bdi>RPE</bdi> הוא דירוג המאמץ שלך, מ־1 עד 10.
      </p>

      <div className="mt-3 grid grid-cols-5 gap-2" role="group" aria-label="דירוג מאמץ">
        {SCALE.map((n) => (
          <button
            key={n}
            type="button"
            className={cn(
              'btn-ghost num-display !min-h-12 !px-0 justify-center text-lg',
              n === 10 && 'text-bad',
            )}
            aria-label={`RPE ${n}`}
            onClick={() => onPick(n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-2xs text-fg-muted">
        <span>1 = קל מאוד</span>
        <span>10 = כשל</span>
      </div>

      <p className="mt-3 text-xs text-fg">
        איך בוחרים: לפי כמה חזרות עוד היית מצליח. אף אחת = 10, אחת = 9, שתיים = 8, שלוש = 7.
      </p>

      <button type="button" className="btn-subtle mt-3 w-full justify-center" onClick={onSkip}>
        דלג
      </button>
    </Modal>
  );
}
