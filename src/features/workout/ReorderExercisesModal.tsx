import { Modal } from '@/components/Modal';
import { IconChevronDown, IconChevronUp } from '@/components/Icon';
import { moveDraft } from './reorder';
import type { DraftExercise } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  drafts: DraftExercise[];
  onChange: (next: DraftExercise[]) => void;
}

/**
 * Reorder today's exercises with arrows: one tap per step, which is easier
 * than a drag with sweaty hands. Changes apply
 * live and are session-only: the plan and past sessions are not touched.
 */
export function ReorderExercisesModal({ open, onClose, drafts, onChange }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="סדר התרגילים באימון"
      footer={
        <button className="btn-primary" onClick={onClose}>
          סיום
        </button>
      }
    >
      <p className="text-xs text-fg-dim mb-3">
        הסדר משתנה רק באימון הזה. התכנית וההיסטוריה לא משתנות.
      </p>
          <ul className="space-y-1.5" aria-label="רשימת תרגילים לסידור">
            {drafts.map((d, i) => (
              <ReorderRow
                key={d.exerciseId}
                draft={d}
                isFirst={i === 0}
                isLast={i === drafts.length - 1}
                onUp={() => onChange(moveDraft(drafts, i, i - 1))}
                onDown={() => onChange(moveDraft(drafts, i, i + 1))}
              />
            ))}
          </ul>
    </Modal>
  );
}

function ReorderRow({
  draft,
  isFirst,
  isLast,
  onUp,
  onDown,
}: {
  draft: DraftExercise;
  isFirst: boolean;
  isLast: boolean;
  onUp: () => void;
  onDown: () => void;
}) {
  return (
    <li className="card-flat flex items-center gap-1 p-1 ps-3">
      <p className="min-w-0 flex-1 text-sm font-semibold">{draft.exerciseName}</p>
      <button
        type="button"
        className="btn-icon text-fg-muted hover:text-accent-text disabled:opacity-30"
        aria-label={`הזז למעלה ${draft.exerciseName}`}
        disabled={isFirst}
        onClick={onUp}
      >
        <IconChevronUp size={18} />
      </button>
      <button
        type="button"
        className="btn-icon text-fg-muted hover:text-accent-text disabled:opacity-30"
        aria-label={`הזז למטה ${draft.exerciseName}`}
        disabled={isLast}
        onClick={onDown}
      >
        <IconChevronDown size={18} />
      </button>
    </li>
  );
}
