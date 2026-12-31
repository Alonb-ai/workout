import { Fragment, useRef, useState } from 'react';
import { hapticTap } from '@/native/haptics';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { SetRow } from './SetRow';
import { PlateCalcModal } from './PlateCalcModal';
import { WarmupModal } from './WarmupModal';
import { RpeModal } from './RpeModal';
import { ExerciseNotesModal } from './ExerciseNotesModal';
import { afterSet, doneWorkSets } from './setFlow';
import type { DraftExercise, DraftSet } from './types';
import {
  formatSetReps,
  PRESCRIPTION_KIND_LABEL,
  type Prescription,
  type ProgressionKind,
} from '@/utils/progression';
import {
  IconChart,
  IconDots,
  IconPlus,
  IconCalc,
  IconCheck,
  IconClock,
  IconTarget,
  IconWarn,
  IconNote,
  IconStairs,
  IconLink,
  IconChevronUp,
  IconChevronDown,
  IconSplit,
} from '@/components/Icon';
import { toast } from '@/store/toast';
import { formatHebDate } from '@/utils/dates';
import { cn } from '@/utils/cn';
import { ghostForSide, repsOfSides, repsText, splitSet, unsplitSet, type DraftSides } from '@/utils/sides';
import { formatHM } from '@/utils/dates';
import { useTimerStore } from '@/store/timer';
import { Modal } from '@/components/Modal';
import { confirmDialog } from '@/components/Confirm';
import { NumberInput } from '@/components/NumberInput';
import { db } from '@/db/db';

/**
 * The prescription reads as a marginal note against the exercise, not as a
 * banner across it: an accent rule on the leading edge and a barely-there tint.
 * A solid colour block here out-shouted the exercise name it belonged to.
 */
const PRESCRIPTION_STYLE: Record<ProgressionKind, { rule: string; tint: string; text: string }> = {
  increase: { rule: 'bg-good', tint: 'bg-good/[0.06]', text: 'text-good' },
  break: { rule: 'bg-good', tint: 'bg-good/[0.06]', text: 'text-good' },
  'add-rep': { rule: 'bg-accent', tint: 'bg-accent/[0.07]', text: 'text-accent-text' },
  hold: { rule: 'bg-info', tint: 'bg-info/[0.06]', text: 'text-info' },
  deload: { rule: 'bg-warn', tint: 'bg-warn/[0.07]', text: 'text-warn' },
  first: { rule: 'bg-fg-ghost', tint: 'bg-ink-800/50', text: 'text-fg-muted' },
};


/**
 * Grow or shrink the visible set rows to match a new target, without ever
 * discarding a set the user already logged. New rows inherit the ghost values
 * so the one-tap flow keeps working on them.
 */
function resizeSets(sets: DraftSet[], targetSets: number): DraftSet[] {
  // "Has content" covers typed-but-not-yet-ticked rows too — lowering the
  // target (or just saving the rest time) must never silently swallow numbers
  // the user has already entered.
  const lastUsed = sets.reduce(
    (m, s, i) => (s.completed || s.weight !== '' || s.reps !== '' ? i : m),
    -1,
  );
  // Drop sets ride along on top of the planned sets, they are not part of it.
  const drops = sets.filter((s) => s.isDrop).length;
  const want = Math.max(targetSets + drops, lastUsed + 1);
  if (sets.length === want) return sets;
  if (sets.length > want) return sets.slice(0, want);
  const template = [...sets].reverse().find((s) => !s.isDrop);
  const extra: DraftSet[] = Array.from({ length: want - sets.length }, (_, i) => ({
    setNumber: sets.length + i + 1,
    weight: '',
    reps: '',
    completed: false,
    ...(template?.ghostWeight !== undefined ? { ghostWeight: template.ghostWeight } : {}),
    ...(template?.ghostReps !== undefined ? { ghostReps: template.ghostReps } : {}),
    ...(template?.sides ? { sides: { right: '' as const, left: '' as const } } : {}),
  }));
  return [...sets, ...extra];
}

/**
 * "What to lift now", with the numbers as the hero rather than a sentence —
 * this is the one thing the user reads between sets, at arm's length, tired.
 */
function PrescriptionStrip({
  prescription,
  lastSummary,
  isMachine,
}: {
  prescription: Prescription;
  lastSummary?: string;
  isMachine: boolean;
}) {
  const style = PRESCRIPTION_STYLE[prescription.kind];
  const delta = prescription.weight - prescription.fromWeight;
  const showDelta =
    prescription.kind === 'increase' || prescription.kind === 'break' || prescription.kind === 'deload';

  return (
    <div className={cn('relative flex items-center gap-3 px-3 py-2.5', style.tint)}>
      <span className={cn('absolute inset-y-0 start-0 w-[3px]', style.rule)} aria-hidden />

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className={cn('eyebrow', style.text)}>{PRESCRIPTION_KIND_LABEL[prescription.kind]}</span>
          {showDelta && delta !== 0 && (
            <span className={cn('num text-2xs font-bold', style.text)}>
              {delta > 0 ? '+' : ''}
              {delta % 1 === 0 ? delta : delta.toFixed(2).replace(/0$/, '')}
            </span>
          )}
        </div>

        {prescription.weight > 0 || prescription.kind !== 'first' ? (
          <p className="mt-0.5 flex items-baseline gap-1.5">
            {prescription.weight > 0 && (
              <>
                    <span className="num-display text-xl leading-none">{prescription.weight}</span>
                    <span className="text-2xs text-fg-muted">{isMachine ? 'סטאק' : 'ק״ג'}</span>
                    <span className="text-fg-ghost">×</span>
                  </>
                )}
                <span className="num-display text-xl leading-none"><bdi dir="ltr">{formatSetReps(prescription)}</bdi></span>
                <span className="text-2xs text-fg-muted">חזרות</span>
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-fg-muted">קבע משקל התחלה</p>
            )}

            {lastSummary && (
              <p className="mt-1 text-2xs text-fg-dim">
                קודם{' '}
                {/* Each weight reads left to right, the list itself right to left. */}
                {lastSummary.split(' · ').map((group, i) => (
                  <Fragment key={i}>
                    {i > 0 && ' · '}
                    <bdi dir="ltr" className="num">{group}</bdi>
                  </Fragment>
                ))}
              </p>
            )}
          </div>

          <IconTarget size={16} className={cn('shrink-0 opacity-40', style.text)} />
        </div>
      );
    }

    interface TargetForm {
      targetSets: number;
      targetRepsMin: number;
      targetRepsMax: number;
      defaultRestSec: number;
    }

    interface LoadForm {
      barWeight: number;
      isMachine: boolean;
      /** '' means "use the automatic step". */
      incrementKg: number | '';
    }

    export interface SupersetInfo {
      /** Every exercise in the superset, in lineup order (this one included). */
      members: DraftExercise[];
      /** This card's position in `members`. */
      index: number;
    }

    interface Props {
      draft: DraftExercise;
      /** Set when this card is part of a superset run. */
      superset?: SupersetInfo;
      /** Join this exercise and the one below it into a superset. */
      onLinkNext?: () => void;
      /** Take this exercise out of its superset. */
      onUnlink?: () => void;
      isStalled?: boolean;
      onChange: (next: DraftExercise) => void;
      onRemove: () => void;
      /** Open the swap picker for this exercise. */
      onSwap?: () => void;
      /** Take the exercise out of the plan for good (archived, history kept). */
      onRetire?: () => void;
      /** Move this card one slot up / down in today's session (absent at the edge). */
      onMoveUp?: () => void;
      onMoveDown?: () => void;
      /** Open the full reorder list for today's session. */
      onReorder?: () => void;
    }

    export function ExerciseCard({
      draft,
      superset,
      onLinkNext,
      onUnlink,
      isStalled,
      onChange,
      onRemove,
      onSwap,
      onRetire,
      onMoveUp,
      onMoveDown,
      onReorder,
    }: Props) {
      const [plateOpen, setPlateOpen] = useState(false);
      const [plateWeight, setPlateWeight] = useState(0);
      const [menuOpen, setMenuOpen] = useState(false);
      // The edit modals work on their own copy of the values and only write back on
      // Save. Editing `draft` live made "ביטול" a lie — the change was already in
      // the session (and already autosaved) by the time the user pressed it.
      const [targetForm, setTargetForm] = useState<TargetForm | null>(null);
      const [loadForm, setLoadForm] = useState<LoadForm | null>(null);
      const [notesOpen, setNotesOpen] = useState(false);
      const [warmupOpen, setWarmupOpen] = useState(false);
      // Focus mode: a finished lift folds to one summary line so the next one is
      // what fills the screen. It folds on the tick that finishes it, comes back
      // folded when the logger is opened again, and its name toggles it. Any edit
      // path (summary tap, an unticked set) opens it.
      const allDone = draft.sets.length > 0 && draft.sets.every((x) => x.completed);
      const [folded, setFolded] = useState(allDone);
      // Index of the set whose tick finished the exercise, while its RPE is asked.
      const [rpeFor, setRpeFor] = useState<number | null>(null);
      const cardRef = useRef<HTMLDivElement>(null);
      const [renameOpen, setRenameOpen] = useState(false);
      const [renameDraft, setRenameDraft] = useState('');
      const [renamePersist, setRenamePersist] = useState(false);

      const startTimer = useTimerStore((s) => s.start);

      const completedCount = doneWorkSets(draft);

      const updateSet = (index: number, next: DraftSet) => {
        const sets = [...draft.sets];
        sets[index] = next;
        onChange({ ...draft, sets });
      };

      /**
       * Tapping ✓ on an untouched set adopts the prescribed values shown as ghost
       * text and writes them in as real numbers — the whole point of the
       * prescription is that a normal set costs exactly one tap. Anything the user
       * actually typed always wins over the ghost.
       */
      const completeSet = (index: number) => {
        const sets = [...draft.sets];
        const s = sets[index]!;
        if (s.completed) {
          sets[index] = { ...s, completed: false, completedAt: undefined };
          onChange({ ...draft, sets });
          setFolded(false);
          return;
        }
        // Split set: each empty side adopts its own ghost, then the set's rep
        // count is the weaker side.
        const sides: DraftSides | undefined = s.sides && {
          right: s.sides.right !== '' ? s.sides.right : (ghostForSide(s.sides, 'right', s.ghostReps) ?? ''),
          left: s.sides.left !== '' ? s.sides.left : (ghostForSide(s.sides, 'left', s.ghostReps) ?? ''),
        };
        const entered = sides ? repsOfSides(sides) : s.reps;
        const reps = entered !== '' ? Number(entered) : s.ghostReps;
        if (reps === undefined || reps <= 0) return; // nothing to log yet
        const weight = s.weight !== '' ? Number(s.weight) : (s.ghostWeight ?? 0);
        sets[index] = {
          ...s,
          weight,
          reps,
          ...(sides ? { sides } : {}),
          completed: true,
          completedAt: Date.now(),
        };
        const next = { ...draft, sets };
        const finished = next.sets.every((x) => x.completed);
        hapticTap(finished ? 'success' : 'light');
        onChange(next);
        if (finished) {
          setFolded(true);
          if (s.rpe === undefined || s.rpe === '') setRpeFor(index);
          // Bring the next lift up under the thumb once the fold has settled.
          window.setTimeout(() => {
            const sib = cardRef.current?.nextElementSibling;
            if (sib instanceof HTMLElement) {
              const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
              sib.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
            }
          }, 220);
        }
        startRestAfter(next, index);
      };

      /** Rest, or straight on to a drop set / superset partner. Rules: setFlow.ts. */
      const startRestAfter = (next: DraftExercise, index: number) => {
        const after = afterSet(next, index, superset?.members ?? [next]);
        if (after.kind === 'partner') toast.info(`סופרסט · עכשיו ${after.exercise.exerciseName}`);
        else if (after.kind === 'rest') startTimer(after.sec, after.label);
      };

      const addSet = () => {
        // A new planned set copies the last planned set, never a drop.
        const last = [...draft.sets].reverse().find((s) => !s.isDrop);
        const next: DraftSet = {
          setNumber: draft.sets.length + 1,
          weight: '',
          reps: '',
          completed: false,
          ...(last
            ? {
                ghostWeight: last.weight === '' ? last.ghostWeight : Number(last.weight),
                ghostReps: last.reps === '' ? last.ghostReps : Number(last.reps),
                ...(last.sides ? { sides: { right: '' as const, left: '' as const } } : {}),
              }
            : {}),
        };
        onChange({ ...draft, sets: [...draft.sets, next] });
      };

      /**
       * Add a drop set after the set he is on (or after the drop chain already
       * hanging off it). Pre-filled with ~80% of that set's weight as a
       * ghost; reps are left to him — a drop goes to failure, there is no target.
       */
      const addDrop = () => {
        const sets = draft.sets;
        let anchor = -1;
        // The set he is on: the last one ticked or typed into.
        sets.forEach((s, i) => {
          if (s.completed || s.weight !== '' || s.reps !== '') anchor = i;
        });
        if (anchor < 0) anchor = sets.length - 1;
        while (sets[anchor + 1]?.isDrop) anchor++;
        const parent = sets[anchor];
        const parentW =
          parent === undefined ? 0 : parent.weight !== '' ? Number(parent.weight) : (parent.ghostWeight ?? 0);
        const step = draft.incrementKg ?? 2.5;
        const ghost = Math.round(Math.floor((parentW * 0.8) / step + 1e-9) * step * 100) / 100;
        const row: DraftSet = {
          setNumber: 0,
          weight: '',
          reps: '',
          completed: false,
          isDrop: true,
          ...(ghost > 0 ? { ghostWeight: ghost } : {}),
          ...(parent?.sides ? { sides: { right: '', left: '' } } : {}),
        };
        const next = [...sets.slice(0, anchor + 1), row, ...sets.slice(anchor + 1)].map((s, i) => ({
          ...s,
          setNumber: i + 1,
        }));
        onChange({ ...draft, sets: next });
      };

      /**
       * One arm / one leg at a time: every set still to do gets a rep count per
       * side. Sets already ticked keep what they say (⋯ on the row splits one of
       * those). Turning it off never throws away two different numbers.
       */
      const openSets = draft.sets.filter((s) => !s.completed);
      const sidesOn = openSets.length > 0 && openSets.every((s) => s.sides);
      const toggleSides = () => {
        const sets = draft.sets.map((s) => {
          if (s.completed) return s;
          if (!sidesOn) return splitSet(s);
          const differ =
            s.sides && s.sides.right !== '' && s.sides.left !== '' && s.sides.right !== s.sides.left;
          return differ ? s : unsplitSet(s);
        });
        onChange({ ...draft, sets });
      };

      const removeSet = (index: number) => {
        if (draft.sets.length <= 1) return;
        const sets = draft.sets.filter((_, i) => i !== index).map((s, i) => ({
          ...s,
          setNumber: i + 1,
        }));
        onChange({ ...draft, sets });
      };

      const incomplete = completedCount < draft.targetSets;

      // Planned sets are numbered 1..n; a drop set shows as "דרופ" under its set.
      let ordinal = 0;
      const ordinals = draft.sets.map((s) => (s.isDrop ? null : ++ordinal));

      const workWeight = (() => {
        const typed = draft.sets.find((s) => !s.isDrop && s.weight !== '');
        if (typed) return Number(typed.weight);
        return draft.prescription?.weight ?? draft.sets[0]?.ghostWeight ?? 0;
      })();

      const isFolded = folded && allDone;
      // "67.5×5,5,4" per weight, in set order — the same shorthand as "קודם" on
      // the prescription strip, so a folded card reads like last time's line.
      const foldRpe = [...draft.sets].reverse().find((x) => x.rpe !== undefined && x.rpe !== '')?.rpe;
      const foldSummary = (() => {
        const groups: { w: number; reps: string[] }[] = [];
        for (const x of draft.sets) {
          const w = Number(x.weight);
          const r = repsText(x);
          const last = groups[groups.length - 1];
          if (last && last.w === w) last.reps.push(r);
          else groups.push({ w, reps: [r] });
        }
        return groups.map((g) => `${g.w}×${g.reps.join(', ')}`).join(' · ');
      })();

      const hasNotes = !!(draft.notes || draft.lastNote || draft.sessionNote?.trim());

      return (
        // No `layout` prop: this card re-renders on every keystroke, and layout
        // animation made framer measure and tween all six cards each time — the
        // whole list visibly floated on every tap. A short fade is the only
        // entrance this needs.
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="card overflow-hidden scroll-mt-3"
          ref={cardRef}
        >
          <div className="px-3 py-2.5 flex items-center gap-2 border-b border-line/60">
            {/* `relative`: a finished lift's name button stretches over this whole block. */}
            <div className="flex-1 min-w-0 relative">
              <div className="flex items-center gap-1.5">
                <h3 className="font-bold leading-tight line-clamp-2 break-words">
                  {allDone ? (
                    <button
                      type="button"
                      className="text-right after:absolute after:-inset-y-2.5 after:inset-x-0"
                      aria-expanded={!isFolded}
                      onClick={() => {
                        setFolded(!isFolded);
                      }}
                    >
                      {draft.exerciseName}
                    </button>
                  ) : (
                    draft.exerciseName
                  )}
                </h3>
                {allDone &&
                  (isFolded ? (
                    <IconChevronDown size={16} className="shrink-0 text-fg-muted" />
                  ) : (
                    <IconChevronUp size={16} className="shrink-0 text-fg-muted" />
                  ))}
                {isStalled && (
                  <span className="chip border-warn/40 text-warn bg-warn-soft" title="תקוע 3 אימונים">
                    <IconWarn size={11} /> תקוע
                  </span>
                )}
              </div>
              <p className="text-2xs text-fg-muted">
                {draft.muscleGroupName} · <bdi dir="ltr">{draft.targetSets}×{draft.targetRepsMin}-{draft.targetRepsMax}</bdi>
                {' '}· מנוחה {formatHM(draft.defaultRestSec)}
                {draft.isMachine && ' · מכונה'}
              </p>
              {superset && (
                <p className="text-2xs text-accent-text flex items-center gap-1">
                  <IconLink size={11} /> סופרסט {superset.index + 1}/{superset.members.length}
                </p>
              )}
            </div>
            {/* Turns green the moment the exercise is finished — the card's own
                "done" signal, so the user can scan the list rather than count. */}
            <span
              className={cn(
                'num-display shrink-0 text-sm px-2 py-0.5 rounded-lg',
                completedCount === 0
                  ? 'field text-fg-dim'
                  : completedCount >= draft.targetSets
                    ? 'bg-good-soft text-good'
                    : 'field text-accent-text',
              )}
            >
              {completedCount}/{draft.targetSets}
            </span>
            <button
              type="button"
              className={cn(
                'btn-icon !min-w-10 !min-h-11',
                hasNotes ? 'text-accent-text' : 'text-fg-dim hover:text-accent-text',
              )}
              aria-label="הערות לתרגיל"
              onClick={() => setNotesOpen(true)}
            >
              <IconNote size={18} />
            </button>
            <Link
              to={`/workout/exercise/${draft.exerciseId}/history`}
              className="btn-icon !min-w-10 !min-h-11 text-fg-dim hover:text-info"
              aria-label="היסטוריה"
            >
              <IconChart size={18} />
            </Link>
            <button
              type="button"
              className="btn-icon !min-w-9 !min-h-9"
              aria-label="פעולות"
              onClick={() => setMenuOpen(true)}
            >
              <IconDots size={18} />
            </button>
          </div>

          {isFolded ? (
            <button
              type="button"
              onClick={() => setFolded(false)}
              className="w-full flex items-center gap-2 px-3 min-h-12 text-right bg-good/[0.06] relative"
              aria-label={`הצג סטים · ${draft.exerciseName}`}
            >
              <span className="absolute inset-y-0 start-0 w-[3px] bg-good" aria-hidden />
              <IconCheck size={16} className="text-good shrink-0" />
              <span className="flex-1 min-w-0 num text-sm text-fg truncate"><bdi dir="ltr">{foldSummary}</bdi></span>
              {foldRpe !== undefined && foldRpe !== '' && (
                <span className="num text-2xs text-fg-dim shrink-0">RPE {foldRpe}</span>
              )}
            </button>
          ) : (
            <>
          {hasNotes && (
            <button
              type="button"
              onClick={() => setNotesOpen(true)}
              className="relative block w-full text-right px-3 py-2 bg-ink-800/40 border-b border-line/60 space-y-0.5"
              aria-label="פתח הערות"
            >
              <span className="absolute inset-y-0 start-0 w-[3px] bg-accent/70" aria-hidden />
              {draft.notes && (
                <p className="text-xs text-fg whitespace-pre-wrap line-clamp-3">
                  <IconNote size={12} className="inline -mt-0.5 me-1 text-accent-text" />
                  {draft.notes}
                </p>
              )}
              {draft.lastNote && (
                <p className="text-2xs text-fg-muted whitespace-pre-wrap line-clamp-2">
                  <span className="text-fg-dim">פעם קודמת ({formatHebDate(draft.lastNote.date)}): </span>
                  {draft.lastNote.text}
                </p>
              )}
              {draft.sessionNote?.trim() && (
                <p className="text-2xs text-info whitespace-pre-wrap line-clamp-2">
                  <span className="text-fg-dim">היום: </span>
                  {draft.sessionNote}
                </p>
              )}
            </button>
          )}

          {draft.prescription && (
            <PrescriptionStrip
              prescription={draft.prescription}
              lastSummary={draft.lastSummary}
              isMachine={draft.isMachine}
            />
          )}

          <div className="px-2 pt-1 pb-2">
            <div className="flex items-center gap-1.5 px-1.5 pb-1 text-2xs text-fg-muted">
              <span className="w-5 shrink-0" />
              <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5">
                <span className="text-center">משקל (נטו kg)</span>
                <span className="text-center">חזרות</span>
              </div>
              {/* spacers align with the row's ✓ and ⋯ */}
              <span className="w-12 shrink-0" />
              <span className="w-9 shrink-0" />
            </div>

            <div className="space-y-1.5">
              {draft.sets.map((s, i) => (
                <SetRow
                  key={i}
                  set={s}
                  index={i}
                  ordinal={ordinals[i] ?? null}
                  exerciseName={draft.exerciseName}
                  canRemove={draft.sets.length > 1}
                  onChange={(n) => updateSet(i, n)}
                  onComplete={() => completeSet(i)}
                  onRemove={() => removeSet(i)}
                  onOpenPlate={(w) => {
                    setPlateWeight(w);
                    setPlateOpen(true);
                  }}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between mt-2 pt-2 border-t border-line/60 whitespace-nowrap">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={addSet}
                  className="btn-subtle !min-h-11 !px-2 text-xs"
                >
                  <IconPlus size={16} /> הוסף סט
                </button>
                <button
                  type="button"
                  onClick={addDrop}
                  className="btn-subtle !min-h-11 !px-2 text-xs"
                  aria-label={`הוסף דרופ סט · ${draft.exerciseName}`}
                >
                  <IconPlus size={14} /> דרופ
                </button>
                <button
                  type="button"
                  onClick={toggleSides}
                  disabled={openSets.length === 0}
                  aria-pressed={sidesOn}
                  className={cn('btn-subtle !min-h-11 !px-2 text-xs', sidesOn && 'text-accent-text')}
                  aria-label={`פיצול לשני צדדים · ${draft.exerciseName}`}
                >
                  <IconSplit size={16} /> צדדים
                </button>
              </div>
              <div className="flex items-center gap-1">
                {/* Only once he has actually started this lift. Flagging "חסר" on a
                    card he has not touched yet is nagging, not information — the
                    0/5 counter in the header already says it is untouched. */}
                {incomplete && completedCount > 0 && (
                  <span className="chip border-warn/30 text-warn bg-warn/[0.07]">
                    <IconWarn size={11} /> חסר
                  </span>
                )}
                <button
                  type="button"
                  className="btn-subtle !min-h-11 !px-2 text-xs"
                  aria-label={`חימום · ${draft.exerciseName}`}
                  onClick={() => setWarmupOpen(true)}
                >
                  <IconStairs size={16} /> חימום
                </button>
                <button
                  type="button"
                  className="btn-subtle !min-h-11 !px-2 text-xs"
                  onClick={() => {
                    const w = draft.sets.find((s) => s.weight !== '')?.weight ?? draft.sets[0]?.ghostWeight ?? 0;
                    setPlateWeight(typeof w === 'number' ? w : 0);
                    setPlateOpen(true);
                  }}
                >
                  <IconCalc size={16} /> פלטות
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <PlateCalcModal
        open={plateOpen}
        onClose={() => setPlateOpen(false)}
        netWeight={plateWeight}
        barWeight={draft.barWeight}
        isMachine={draft.isMachine}
        exerciseName={draft.exerciseName}
      />

      <WarmupModal
        open={warmupOpen}
        onClose={() => setWarmupOpen(false)}
        draft={draft}
        workWeight={workWeight}
      />

      <RpeModal
        open={rpeFor !== null}
        exerciseName={draft.exerciseName}
        onSkip={() => setRpeFor(null)}
        onPick={(rpe) => {
          const set = rpeFor === null ? undefined : draft.sets[rpeFor];
          if (rpeFor !== null && set) updateSet(rpeFor, { ...set, rpe });
          setRpeFor(null);
        }}
      />

      <ExerciseNotesModal
        open={notesOpen}
        onClose={() => setNotesOpen(false)}
        draft={draft}
        onChange={onChange}
      />

      <Modal open={menuOpen} onClose={() => setMenuOpen(false)} title="פעולות תרגיל">
        <ul className="divide-y divide-line">
          {(onMoveUp || onMoveDown) && (
            <li className="flex gap-2 py-2">
              <button
                type="button"
                className="btn-ghost flex-1 justify-center"
                disabled={!onMoveUp}
                onClick={() => {
                  setMenuOpen(false);
                  onMoveUp?.();
                }}
              >
                <IconChevronUp size={16} /> הזז למעלה
              </button>
              <button
                type="button"
                className="btn-ghost flex-1 justify-center"
                disabled={!onMoveDown}
                onClick={() => {
                  setMenuOpen(false);
                  onMoveDown?.();
                }}
              >
                <IconChevronDown size={16} /> הזז למטה
              </button>
            </li>
          )}
          {onReorder && (
            <li>
              <button
                className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
                onClick={() => {
                  setMenuOpen(false);
                  onReorder();
                }}
              >
                סדר תרגילים
                <span className="block text-2xs text-fg-dim">
                  שינוי הסדר של כל התרגילים באימון הזה בלבד. התכנית לא משתנה
                </span>
              </button>
            </li>
          )}
          {onLinkNext && (
            <li>
              <button
                className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
                onClick={() => {
                  setMenuOpen(false);
                  onLinkNext();
                }}
              >
                סופרסט עם התרגיל הבא
                <span className="block text-2xs text-fg-dim">
                  מנוחה רק אחרי שעשית סט בכל התרגילים שבסופרסט. נשמר גם לאימונים הבאים
                </span>
              </button>
            </li>
          )}
          {onUnlink && (
            <li>
              <button
                className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
                onClick={() => {
                  setMenuOpen(false);
                  onUnlink();
                }}
              >
                הוצא מהסופרסט
              </button>
            </li>
          )}
          {onSwap && (
            <li>
              <button
                className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
                onClick={() => {
                  setMenuOpen(false);
                  onSwap();
                }}
              >
                החלף תרגיל
                <span className="block text-2xs text-fg-dim">
                  לאימון הזה או גם בתכנית, עם הצעות לתרגילים דומים
                </span>
              </button>
            </li>
          )}
          <li>
            <button
              className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
              onClick={() => {
                setRenameDraft(draft.exerciseName);
                setRenamePersist(false);
                setMenuOpen(false);
                setRenameOpen(true);
              }}
            >
              שנה שם תרגיל
            </button>
          </li>
          <li>
            <button
              className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
              onClick={() => {
                setMenuOpen(false);
                setTargetForm({
                  targetSets: draft.targetSets,
                  targetRepsMin: draft.targetRepsMin,
                  targetRepsMax: draft.targetRepsMax,
                  defaultRestSec: draft.defaultRestSec,
                });
              }}
            >
              עריכת יעד (סטים × חזרות, מנוחה)
            </button>
          </li>
          <li>
            <button
              className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
              onClick={() => {
                setMenuOpen(false);
                setLoadForm({
                  barWeight: draft.barWeight,
                  isMachine: draft.isMachine,
                  incrementKg: draft.incrementKg ?? '',
                });
              }}
            >
              מוט וקפיצת משקל
            </button>
          </li>
          <li>
            <button
              className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg"
              onClick={() => {
                setMenuOpen(false);
                setNotesOpen(true);
              }}
            >
              הערות
            </button>
          </li>
          <li>
            <button
              className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg text-bad"
              onClick={async () => {
                setMenuOpen(false);
                const ok = await confirmDialog({
                  title: 'להסיר את התרגיל מהאימון?',
                  body:
                  completedCount > 0
                    ? `${draft.exerciseName} יוסר מהאימון הנוכחי בלבד. הוא יישאר בתכנית, אבל ${completedCount} הסטים שסומנו בו היום לא יישמרו.`
                    : `${draft.exerciseName} יוסר מהאימון הנוכחי בלבד. הוא יישאר בתכנית.`,
                  confirmLabel: 'הסר',
                  cancelLabel: 'ביטול',
                  destructive: true,
                });
                if (ok) onRemove();
              }}
            >
              הסר תרגיל מהאימון
            </button>
          </li>
          {onRetire && (
            <li>
              <button
                className="w-full text-right py-3 px-1 hover:bg-ink-800 rounded-lg text-fg-muted hover:text-bad"
                onClick={async () => {
                  setMenuOpen(false);
                  const ok = await confirmDialog({
                    title: 'להוציא מהתכנית?',
                    body:
                      `${draft.exerciseName} לא יופיע יותר באימונים הבאים. ההיסטוריה וההתקדמות שלו נשמרות בספריית התרגילים, ואפשר להחזיר אותו בכל רגע.` +
                      (completedCount > 0 ? ' הסטים שסומנו היום יישמרו עם האימון.' : ''),
                    confirmLabel: 'הוצא מהתכנית',
                    cancelLabel: 'ביטול',
                  });
                  if (ok) onRetire();
                }}
              >
                הוצא מהתכנית
                <span className="block text-2xs text-fg-dim">ההיסטוריה נשמרת בספריית התרגילים</span>
              </button>
            </li>
          )}
        </ul>
      </Modal>

      <Modal
        open={targetForm !== null}
        onClose={() => setTargetForm(null)}
        title="עריכת יעד"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setTargetForm(null)}>
              ביטול
            </button>
            <button
              className="btn-primary"
              onClick={async () => {
                if (!targetForm) return;
                // A backwards range is a typo: swap, never discard a number.
                const repsMin = Math.min(targetForm.targetRepsMin, targetForm.targetRepsMax);
                const repsMax = Math.max(targetForm.targetRepsMin, targetForm.targetRepsMax);
                const next = { ...targetForm, targetRepsMin: repsMin, targetRepsMax: repsMax };
                // Before the await: after it, `draft` could overwrite a set typed meanwhile.
                onChange({ ...draft, ...next, sets: resizeSets(draft.sets, next.targetSets) });
                // Persist to the source exercise so future sessions use it.
                await db.exercises.update(draft.exerciseId, { ...next, updatedAt: Date.now() });
                setTargetForm(null);
              }}
            >
              שמור
            </button>
          </>
        }
      >
        {targetForm && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">סטים</label>
              <NumberInput
                value={targetForm.targetSets}
                onChange={(v) =>
                  setTargetForm({ ...targetForm, targetSets: v === '' ? 1 : Math.max(1, Number(v)) })
                }
                min={1}
                max={20}
                step={1}
                decimals={0}
                withSteppers
              />
            </div>
            <div>
              <label className="label">מנוחה (שניות)</label>
              <NumberInput
                value={targetForm.defaultRestSec}
                onChange={(v) =>
                  setTargetForm({
                    ...targetForm,
                    defaultRestSec: v === '' ? 60 : Math.max(15, Number(v)),
                  })
                }
                min={15}
                step={15}
                decimals={0}
                withSteppers
              />
            </div>
            <div>
              <label className="label">חזרות מינ׳</label>
              <NumberInput
                value={targetForm.targetRepsMin}
                onChange={(v) =>
                  setTargetForm({
                    ...targetForm,
                    targetRepsMin: v === '' ? 1 : Math.max(1, Number(v)),
                  })
                }
                min={1}
                step={1}
                decimals={0}
                withSteppers
              />
            </div>
            <div>
              <label className="label">חזרות מקס׳</label>
              <NumberInput
                value={targetForm.targetRepsMax}
                onChange={(v) =>
                  setTargetForm({
                    ...targetForm,
                    targetRepsMax: v === '' ? 1 : Math.max(1, Number(v)),
                  })
                }
                min={1}
                step={1}
                decimals={0}
                withSteppers
              />
            </div>
            <p className="col-span-2 text-2xs text-fg-muted">
              היעד קובע מתי האפליקציה מעלה משקל: כל הסטים בקצה העליון של הטווח → עלייה.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={loadForm !== null}
        onClose={() => setLoadForm(null)}
        title="מוט וקפיצת משקל"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setLoadForm(null)}>
              ביטול
            </button>
            <button
              className="btn-primary"
              onClick={async () => {
                if (!loadForm) return;
                const incrementKg =
                  loadForm.incrementKg === '' || Number(loadForm.incrementKg) <= 0
                    ? undefined
                    : Number(loadForm.incrementKg);
                const next = {
                  barWeight: loadForm.barWeight,
                  isMachine: loadForm.isMachine,
                  incrementKg,
                };
                // Before the await: after it, `draft` could overwrite a set typed meanwhile.
                onChange({ ...draft, ...next });
                await db.exercises.update(draft.exerciseId, { ...next, updatedAt: Date.now() });
                setLoadForm(null);
              }}
            >
              שמור
            </button>
          </>
        }
      >
        {loadForm && (
          <div className="space-y-3">
            <div>
              <label className="label">משקל המוט (kg)</label>
              <NumberInput
                value={loadForm.barWeight}
                onChange={(v) => setLoadForm({ ...loadForm, barWeight: v === '' ? 0 : Number(v) })}
                min={0}
                step={2.5}
                decimals={2}
                withSteppers
              />
              <p className="text-2xs text-fg-muted mt-1">
                משמש <strong>אך ורק</strong> לחישוב הפלטות. המשקלים הנשמרים תמיד נטו.
              </p>
            </div>
            <div>
              <label className="label">קפיצת משקל (kg)</label>
              <NumberInput
                value={loadForm.incrementKg}
                onChange={(v) => setLoadForm({ ...loadForm, incrementKg: v })}
                min={0}
                step={0.25}
                decimals={2}
                withSteppers
                placeholder="אוטומטי"
              />
              <p className="text-2xs text-fg-muted mt-1">
                בכמה לעלות כשהיעד הושג. ריק = אוטומטי (זוג הפלטות הקטן שיש לך, או 2.5 במכונה).
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="w-5 h-5 accent-orange-500"
                checked={loadForm.isMachine}
                onChange={(e) => setLoadForm({ ...loadForm, isMachine: e.target.checked })}
              />
              תרגיל מכונה / סטאק (חישוב פלטות לא רלוונטי)
            </label>
          </div>
        )}
      </Modal>

      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="שינוי שם תרגיל"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setRenameOpen(false)}>
              ביטול
            </button>
            <button
              className="btn-primary"
              onClick={async () => {
                const next = renameDraft.trim();
                if (!next || next === draft.exerciseName) {
                  setRenameOpen(false);
                  return;
                }
                if (renamePersist) {
                  // Update the source exercise → future sessions use the new name.
                  await db.exercises.update(draft.exerciseId, {
                    name: next,
                    updatedAt: Date.now(),
                  });
                }
                // Always update the in-memory draft → reflected immediately and
                // snapshotted onto the session log when saved.
                onChange({ ...draft, exerciseName: next });
                setRenameOpen(false);
              }}
            >
              <IconCheck size={16} /> שמור
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">שם חדש</label>
            <input
              className="input"
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
            />
          </div>
          <label className="flex items-start gap-2 text-sm bg-ink-900 rounded-xl p-3 border border-line cursor-pointer">
            <input
              type="checkbox"
              className="w-5 h-5 accent-orange-500 mt-0.5 shrink-0"
              checked={renamePersist}
              onChange={(e) => setRenamePersist(e.target.checked)}
            />
            <span>
              <span className="font-semibold">החל גם על אימונים הבאים</span>
              <span className="block text-2xs text-fg-muted mt-0.5">
                אם לא תסמן — השם החדש יחול רק על האימון הזה. תרגיל המקור ושמות תרגילים
                באימונים הבאים יישארו ללא שינוי.
              </span>
            </span>
          </label>
          <p className="text-2xs text-fg-muted">
            אימונים שכבר נשמרו לא מושפעים בכל מקרה (שומרים תמיד את השם שהיה בעת השמירה).
          </p>
          {onSwap && (
            <p className="text-2xs text-fg-muted">
              עוברים לתרגיל אחר? עדיף{' '}
              <button
                type="button"
                className="text-accent-text underline underline-offset-2"
                onClick={() => {
                  setRenameOpen(false);
                  onSwap();
                }}
              >
                להחליף תרגיל
              </button>{' '}
              — שינוי שם מערבב את ההיסטוריה של שני תרגילים שונים.
            </p>
          )}
        </div>
      </Modal>

      <AnimatePresence>
        {completedCount === draft.targetSets && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-good-soft border-t border-good/30 px-3 py-2 text-xs text-good font-semibold flex items-center gap-1.5"
          >
            <IconCheck size={14} /> כל הסטים הושלמו · מנוחה
            <IconClock size={14} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
