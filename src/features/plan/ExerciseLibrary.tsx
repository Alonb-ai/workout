import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import {
  deleteArchivedExercise,
  historySummary,
  isLive,
  linkHistory,
} from '@/db/exerciseLibrary';
import { Section } from '@/components/Section';
import { InlineConfirm } from '@/components/InlineConfirm';
import { Modal } from '@/components/Modal';
import { IconChevronDown } from '@/components/Icon';
import { confirmDialog } from '@/components/Confirm';
import { toast } from '@/store/toast';
import { rankSimilar } from '@/utils/exerciseCatalog';
import { formatHebDateShort } from '@/utils/dates';
import { cn } from '@/utils/cn';
import type { Exercise } from '@/types';
import { PlaceExerciseModal } from './PlaceExerciseModal';

/** A short list is quicker to read than to search. */
const SEARCH_FROM = 8;

/**
 * Exercises that are not in the plan right now but keep their history:
 * removed from a workout, used once in a session, or recovered from an older
 * version that deleted them. From here an exercise can go back into the plan,
 * have its history linked into another exercise, or — only when it has no
 * history at all — be deleted for good.
 */
export function ExerciseLibrary({ planId }: { planId: string | null }) {
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [placing, setPlacing] = useState<Exercise | null>(null);
  const [linking, setLinking] = useState<Exercise | null>(null);

  const data = useLiveQuery(async () => {
    const all = await db.exercises.toArray();
    const archived = all.filter((e) => e.archivedAt !== undefined && e.mergedInto === undefined);
    const summary = await historySummary(archived);
    return archived
      .map((e) => ({ exercise: e, ...(summary.get(e.id) ?? { sessions: 0, lastDate: null }) }))
      .sort((a, b) => (b.lastDate ?? '').localeCompare(a.lastDate ?? '') || a.exercise.name.localeCompare(b.exercise.name));
  }, []);

  const rows = data ?? [];
  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.exercise.name.toLowerCase().includes(q)) : rows;

  return (
    <Section title="ספריית תרגילים">
      <div className="card overflow-hidden">
        <button
          className="w-full min-h-12 px-3 py-2.5 flex items-center gap-2 text-right"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold">
              <span className="num">{rows.length}</span> תרגילים מחוץ לתכנית
            </p>
            <p className="text-2xs text-fg-dim">
              אפשר להחזיר אותם, עם כל ההיסטוריה.
            </p>
          </div>
          <IconChevronDown
            size={18}
            className={cn('shrink-0 text-fg-dim transition-transform duration-150', open && 'rotate-180')}
          />
        </button>

        {open && (
          <div className="border-t border-line-muted bg-ink-950 shadow-field px-2 py-2">
            {rows.length === 0 ? (
              <p className="py-4 text-center text-2xs text-fg-dim">
                הספרייה ריקה. תרגיל שמוציאים מהתכנית מגיע לכאן במקום להימחק.
              </p>
            ) : (
              <>
              {rows.length > SEARCH_FROM && (
                <input
                  type="search"
                  className="input mb-2"
                  placeholder="חיפוש תרגיל"
                  aria-label="חיפוש בספרייה"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              <ul className="card-flat divide-y divide-line-muted">
                {shown.map(({ exercise: ex, sessions, lastDate }) => (
                  <li key={ex.id}>
                    <button
                      type="button"
                      className="block w-full min-h-12 px-3 py-2 text-right"
                      aria-expanded={openId === ex.id}
                      onClick={() => setOpenId((cur) => (cur === ex.id ? null : ex.id))}
                    >
                      <span className="block text-sm font-medium">{ex.name}</span>
                      <span className="block text-2xs text-fg-dim">
                        {sessions > 0 && lastDate
                          ? `${sessions === 1 ? 'אימון אחד' : `${sessions} אימונים`}, אחרון ${formatHebDateShort(lastDate)}`
                          : 'ללא היסטוריה'}
                      </span>
                    </button>
                    {openId === ex.id && (
                    <div className="flex flex-wrap gap-1.5 px-2 pb-2">
                      <button
                        className="btn-ghost !min-h-11 !px-3 text-xs"
                        disabled={!planId}
                        onClick={() => setPlacing(ex)}
                      >
                        החזר לתכנית
                      </button>
                      {sessions > 0 && (
                        <Link
                          to={`/workout/exercise/${ex.id}/history`}
                          className="btn-ghost !min-h-11 !px-3 text-xs"
                        >
                          היסטוריה
                        </Link>
                      )}
                      {sessions === 0 && (
                        <button
                          className="btn-ghost !min-h-11 !px-3 text-xs hover:text-bad"
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: `למחוק את "${ex.name}" לצמיתות?`,
                              body: 'אין לו היסטוריה, כך ששום נתון לא יאבד.',
                              destructive: true,
                              confirmLabel: 'מחק',
                            });
                            if (!ok) return;
                            const done = await deleteArchivedExercise(ex.id);
                            if (done) toast.success('נמחק');
                            else toast.error('יש לתרגיל נתונים (גם בטיוטה פתוחה) — הוא נשאר בספרייה.');
                          }}
                        >
                          מחק לצמיתות
                        </button>
                      )}
                      {sessions > 0 && (
                        <button
                          className="btn-ghost !min-h-11 !px-3 text-xs"
                          onClick={() => setLinking(ex)}
                        >
                          קשר היסטוריה לתרגיל אחר
                        </button>
                      )}
                    </div>
                    )}
                  </li>
                ))}
              </ul>
              </>
            )}
          </div>
        )}
      </div>

      {placing && (
        <PlaceExerciseModal
          exercise={placing}
          open
          planId={planId}
          onClose={() => setPlacing(null)}
        />
      )}
      {linking && (
        <LinkHistoryModal source={linking} planId={planId} onClose={() => setLinking(null)} />
      )}
    </Section>
  );
}

/**
 * "This old exercise is really that one" — fold an archived exercise's
 * history into another exercise. Nothing is rewritten, and it can be undone
 * from the target's history page.
 */
function LinkHistoryModal({
  source,
  planId,
  onClose,
}: {
  source: Exercise;
  planId: string | null;
  onClose: () => void;
}) {
  const candidates = useLiveQuery(async () => {
    const groups = await db.muscleGroups.toArray();
    const workouts = planId ? await db.workouts.where('planId').equals(planId).toArray() : [];
    const workoutIds = new Set(workouts.map((w) => w.id));
    const groupById = new Map(groups.map((g) => [g.id, g]));
    const all = (await db.exercises.toArray()).filter(
      (e) => e.id !== source.id && e.mergedInto === undefined,
    );
    // Live exercises of this plan first, then the rest of the library.
    const inPlan = all.filter((e) => {
      const g = groupById.get(e.muscleGroupId);
      return isLive(e) && !!g && workoutIds.has(g.workoutId);
    });
    const archived = all.filter((e) => !isLive(e));
    const describe = (e: Exercise) => ({
      name: e.name,
      ...(e.muscles ? { muscles: e.muscles } : {}),
      groupName: groupById.get(e.muscleGroupId)?.name ?? e.archivedFrom?.groupName ?? '',
    });
    const ranked = rankSimilar(describe(source), [...inPlan, ...archived], describe, 0).map((c) => ({
      exercise: c.item,
      score: c.score,
      groupName: describe(c.item).groupName,
      archived: !isLive(c.item),
    }));
    return ranked;
  }, [source.id, planId]);

  // Which candidate is being confirmed, in its own row.
  const [asking, setAsking] = useState<string | null>(null);

  return (
    <Modal open onClose={onClose} title="קישור היסטוריה">
      <p className="mb-3 text-xs text-fg-muted leading-relaxed">
        ההיסטוריה של <span className="font-semibold text-fg">{source.name}</span> תיספר כחלק מהתרגיל
        שתבחר. אפשר לבטל בדף ההיסטוריה שלו.
      </p>
      <ul className="card-flat divide-y divide-line-muted max-h-[55vh] overflow-y-auto">
        {(candidates ?? []).map(({ exercise: e, score, groupName, archived }) => (
          <li key={e.id}>
            {asking === e.id ? (
              <div className="p-3">
                <InlineConfirm
                  question={`לקשר את ההיסטוריה ל"${e.name}"?`}
                  confirmLabel="קשר"
                  onCancel={() => setAsking(null)}
                  onConfirm={async () => {
                    await linkHistory(source.id, e.id);
                    onClose();
                    toast.success(`ההיסטוריה קושרה ל${e.name}`);
                  }}
                />
              </div>
            ) : (
            <button
              className="w-full min-h-12 px-3 py-1.5 text-right hover:bg-ink-800 flex items-center gap-2"
              onClick={() => setAsking(e.id)}
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm">{e.name}</p>
                <p className="truncate text-2xs text-fg-dim">
                  {groupName}
                  {archived ? ' · בספרייה' : ''}
                </p>
              </div>
              {score >= 60 && <span className="shrink-0 text-2xs text-info">דומה</span>}
            </button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
