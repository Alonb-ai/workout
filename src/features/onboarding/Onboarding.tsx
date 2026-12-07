import { useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLocation, useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { useSettings } from '@/hooks/useSettings';
import { installPlan, finishOnboarding } from '@/db/startFresh';
import { Modal } from '@/components/Modal';
import { toast } from '@/store/toast';
import { cn } from '@/utils/cn';
import {
  IconArrowRight,
  IconBarbell,
  IconChart,
  IconCheck,
  IconClock,
  IconHome,
  IconList,
  IconMinus,
  IconPill,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUpload,
  IconX,
} from '@/components/Icon';
import { ALL_MUSCLES, EXERCISE_CATALOG, MUSCLE_LABEL, sameExerciseName } from '@/utils/exerciseCatalog';
import type { MuscleTag } from '@/types';
import {
  PRESETS,
  blankWorkout,
  customExercise,
  draftFromPreset,
  exerciseCount,
  fromCatalog,
  type BuilderExercise,
  type BuilderWorkout,
  type PlanDraft,
  type PlanPreset,
} from './templates';

/** E2E specs start from the sample plan; this per-browser flag (test-only,
 *  never app data) lets them skip the first-run flow. */
const SKIP_KEY = 'irontrack.e2e.skipOnboarding';
function skippedByTest(): boolean {
  try {
    return localStorage.getItem(SKIP_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Full-screen first-run flow over the app: build a plan, then a short tour.
 * Shown while `settings.showWelcome` is set and nothing has been saved yet.
 * `/tour` replays just the tour (from Settings). `/settings` stays reachable so
 * "restore a backup" works; a restore clears `showWelcome`.
 */
export function OnboardingGate() {
  const settings = useSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const sessionCount = useLiveQuery(() => db.sessions.count(), []);

  if (location.pathname === '/tour') {
    return (
      <Overlay>
        <Tour onDone={() => navigate('/settings', { replace: true })} />
      </Overlay>
    );
  }

  const show =
    settings.showWelcome === true &&
    sessionCount === 0 &&
    location.pathname !== '/settings' &&
    !skippedByTest();
  if (!show) return null;

  return (
    <Overlay>
      <Onboarding />
    </Overlay>
  );
}

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ברוכים הבאים"
      className="fixed inset-0 z-[45] overflow-y-auto bg-ink-950"
    >
      <div
        className="mx-auto flex min-h-full max-w-md flex-col px-4"
        style={{
          paddingTop: 'calc(1.25rem + var(--safe-top))',
          paddingBottom: 'calc(1.25rem + var(--safe-bottom))',
        }}
      >
        {children}
      </div>
    </div>
  );
}

type Step = 'welcome' | 'choose' | 'build' | 'tour';

function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('welcome');
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const ok = await installPlan(draft);
      if (!ok) {
        toast.error('כבר יש אימונים שמורים, התכנית לא הוחלפה');
        await finishOnboarding();
        return;
      }
      setStep('tour');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'tour') {
    return (
      <Tour
        onDone={async () => {
          navigate('/');
          await finishOnboarding();
        }}
      />
    );
  }

  if (step === 'welcome') {
    return (
      <div className="flex flex-1 flex-col">
        <div className="flex-1 space-y-5 pt-8">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent-text">
            <IconBarbell size={28} />
          </div>
          <div>
            <p className="eyebrow">ברוכים הבאים</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Iron Track</h1>
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">
              יומן אימונים שגם אומר לך מה להרים היום. בוחרים תכנית מוכנה או בונים אחת, ומתחילים להתאמן.
            </p>
          </div>
          <ul className="space-y-2.5">
            <Bullet>המשקל והחזרות לכל סט מוצעים לפי האימון הקודם</Bullet>
            <Bullet>כל הנתונים נשמרים רק במכשיר הזה, בלי חשבון ובלי שרת</Bullet>
            <Bullet>אפשר לשנות כל דבר בתכנית גם אחר כך</Bullet>
          </ul>
        </div>
        <div className="space-y-2 pt-6">
          <button className="btn-primary w-full !min-h-12" onClick={() => setStep('choose')}>
            בואו נבנה תכנית
          </button>
          <button className="btn-subtle w-full" onClick={() => navigate('/settings')}>
            <IconUpload size={16} /> יש לי גיבוי, לשחזר אותו
          </button>
        </div>
      </div>
    );
  }

  const index = step === 'choose' ? 0 : 1;
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-3 pb-4">
        <button
          className="btn-icon -ms-2"
          aria-label="חזרה"
          onClick={() => setStep(step === 'build' ? 'choose' : 'welcome')}
        >
          <IconArrowRight />
        </button>
        <div className="field flex h-1.5 flex-1 overflow-hidden rounded-full" aria-hidden>
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-200"
            style={{ width: `${((index + 1) / 2) * 100}%` }}
          />
        </div>
        <span className="num text-2xs text-fg-dim">{index + 1}/2</span>
      </header>

      {step === 'choose' && (
        <ChoosePlan
          onPick={(preset) => {
            setDraft(draftFromPreset(preset));
            setStep('build');
          }}
        />
      )}
      {step === 'build' && draft && (
        <PlanBuilder draft={draft} onChange={setDraft} busy={busy} onCreate={create} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1: pick a ready-made plan (or start blank)
// ---------------------------------------------------------------------------

const DAY_FILTERS = [0, 2, 3, 4, 5, 6] as const;

function ChoosePlan({ onPick }: { onPick: (preset: PlanPreset | null) => void }) {
  const [days, setDays] = useState<number>(0);
  const shown = PRESETS.filter((p) => days === 0 || p.days === days);

  return (
    <StepBody
      title="בחרו תכנית"
      hint="תכניות מוכנות לפי מספר האימונים בשבוע. בשלב הבא אפשר להוריד, להוסיף ולשנות תרגילים."
    >
      <div className="seg w-full justify-between" role="radiogroup" aria-label="אימונים בשבוע">
        {DAY_FILTERS.map((d) => (
          <button
            key={d}
            role="radio"
            aria-checked={days === d}
            data-active={days === d}
            className="pill-tab num flex-1 !px-0 !min-h-10"
            onClick={() => setDays(d)}
          >
            {d === 0 ? 'הכל' : d}
          </button>
        ))}
      </div>
      <p className="px-1 text-2xs text-fg-dim">ימי אימון בשבוע</p>

      {shown.map((p) => (
        <button
          key={p.id}
          onClick={() => onPick(p)}
          className="card block w-full p-4 text-start transition-colors active:bg-ink-800"
        >
          <span className="flex items-start justify-between gap-3">
            <span className="text-base font-bold leading-snug">{p.name}</span>
            <span className="chip shrink-0 border-accent/40 text-accent-text num">{p.days} ימים</span>
          </span>
          <span className="mt-1 block text-xs leading-relaxed text-fg-muted">{p.blurb}</span>
          <span className="mt-2 flex flex-wrap gap-1.5">
            <span className="chip border-line text-fg-muted">{p.level}</span>
            {p.workouts.map((wk) => (
              <span key={wk.code} className="chip border-line text-fg-dim">
                {wk.name.split(' · ')[0]}
              </span>
            ))}
          </span>
        </button>
      ))}

      <button
        onClick={() => onPick(null)}
        className="card block w-full border-dashed p-4 text-start transition-colors active:bg-ink-800"
      >
        <span className="flex items-center gap-2 text-base font-bold">
          <IconPlus size={18} /> בנייה מאפס
        </span>
        <span className="mt-1 block text-xs leading-relaxed text-fg-muted">
          מתחילים מאימון ריק ומוסיפים תרגילים מתוך מאגר של יותר מ־100 תרגילים.
        </span>
      </button>
    </StepBody>
  );
}

// ---------------------------------------------------------------------------
// Step 2: the plan builder
// ---------------------------------------------------------------------------

function PlanBuilder({
  draft,
  onChange,
  busy,
  onCreate,
}: {
  draft: PlanDraft;
  onChange: (d: PlanDraft) => void;
  busy: boolean;
  onCreate: () => void;
}) {
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const count = exerciseCount(draft);

  const updateWorkout = (key: string, fn: (w: BuilderWorkout) => BuilderWorkout) =>
    onChange({ ...draft, workouts: draft.workouts.map((w) => (w.key === key ? fn(w) : w)) });

  const pickerWorkout = draft.workouts.find((w) => w.key === pickerFor) ?? null;

  return (
    <StepBody
      title="התאימו את התכנית"
      hint="הורידו מה שלא מתאים, הוסיפו מה שחסר. סדר, מנוחה ומשקל המוט ניתנים לשינוי אחר כך במסך התכנית."
      footer={
        <button className="btn-primary w-full !min-h-12" disabled={busy} onClick={onCreate}>
          צור תכנית · {draft.workouts.length} אימונים · {count} תרגילים
        </button>
      }
    >
      <label className="block">
        <span className="label">שם התכנית</span>
        <input
          className="input"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          aria-label="שם התכנית"
        />
      </label>

      {draft.workouts.map((w) => (
        <div key={w.key} className="card space-y-2 p-3">
          <div className="flex items-center gap-2">
            <span className="chip shrink-0 border-accent/40 text-accent-text num">{w.code}</span>
            <input
              className="input !min-h-10 flex-1 !py-1.5 text-sm font-bold"
              value={w.name}
              onChange={(e) => updateWorkout(w.key, (x) => ({ ...x, name: e.target.value }))}
              aria-label={`שם האימון ${w.code}`}
            />
            {draft.workouts.length > 1 && (
              <button
                className="btn-icon text-fg-ghost hover:text-bad"
                aria-label={`מחק אימון ${w.code}`}
                onClick={() => onChange({ ...draft, workouts: draft.workouts.filter((x) => x.key !== w.key) })}
              >
                <IconTrash size={18} />
              </button>
            )}
          </div>

          {w.exercises.length === 0 && (
            <p className="py-2 text-center text-xs text-fg-dim">עוד אין תרגילים באימון הזה</p>
          )}
          <ul className="divide-y divide-line">
            {w.exercises.map((e, i) => (
              <BuilderRow
                key={`${e.name}-${i}`}
                exercise={e}
                workoutName={w.name}
                onSets={(sets) =>
                  updateWorkout(w.key, (x) => ({
                    ...x,
                    exercises: x.exercises.map((y, j) => (j === i ? { ...y, sets } : y)),
                  }))
                }
                onRemove={() =>
                  updateWorkout(w.key, (x) => ({ ...x, exercises: x.exercises.filter((_, j) => j !== i) }))
                }
              />
            ))}
          </ul>
          <button className="btn-subtle w-full text-sm" onClick={() => setPickerFor(w.key)}>
            <IconPlus size={16} /> הוסף תרגיל
          </button>
        </div>
      ))}

      <button
        className="btn-ghost w-full"
        onClick={() =>
          onChange({ ...draft, workouts: [...draft.workouts, blankWorkout(draft.workouts.length)] })
        }
      >
        <IconPlus size={16} /> הוסף אימון
      </button>

      <CatalogSheet
        open={pickerWorkout !== null}
        workout={pickerWorkout}
        onClose={() => setPickerFor(null)}
        onAdd={(ex) => {
          if (!pickerWorkout) return;
          updateWorkout(pickerWorkout.key, (x) => ({ ...x, exercises: [...x.exercises, ex] }));
          toast.success(`נוסף: ${ex.name}`);
        }}
      />
    </StepBody>
  );
}

function BuilderRow({
  exercise: e,
  workoutName,
  onSets,
  onRemove,
}: {
  exercise: BuilderExercise;
  workoutName: string;
  onSets: (n: number) => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug">{e.name}</p>
        <p className="mt-0.5 text-2xs text-fg-dim">
          <span className="num" dir="ltr">
            {e.repsMin === e.repsMax ? e.repsMin : `${e.repsMin}–${e.repsMax}`}
          </span>{' '}
          חזרות
          {e.nameEn && (
            <>
              {' · '}
              <bdi dir="ltr">{e.nameEn}</bdi>
            </>
          )}
        </p>
      </div>
      <div className="field flex shrink-0 items-center rounded-xl">
        <button
          className="btn-icon !min-h-10 !min-w-10"
          aria-label={`פחות סטים · ${e.name}`}
          disabled={e.sets <= 1}
          onClick={() => onSets(e.sets - 1)}
        >
          <IconMinus size={14} />
        </button>
        <span className="num w-6 text-center text-sm font-semibold" aria-label={`${e.sets} סטים`}>
          {e.sets}
        </span>
        <button
          className="btn-icon !min-h-10 !min-w-10"
          aria-label={`יותר סטים · ${e.name}`}
          disabled={e.sets >= 10}
          onClick={() => onSets(e.sets + 1)}
        >
          <IconPlus size={14} />
        </button>
      </div>
      <button
        className="btn-icon !min-w-10 shrink-0 text-fg-ghost hover:text-bad"
        aria-label={`הסר ${e.name} · ${workoutName}`}
        onClick={onRemove}
      >
        <IconX size={16} />
      </button>
    </li>
  );
}

function CatalogSheet({
  open,
  workout,
  onClose,
  onAdd,
}: {
  open: boolean;
  workout: BuilderWorkout | null;
  onClose: () => void;
  onAdd: (e: BuilderExercise) => void;
}) {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<MuscleTag | null>(null);
  const query = q.trim().toLowerCase();

  const rows = useMemo(
    () =>
      EXERCISE_CATALOG.filter(
        (c) =>
          (muscle === null || c.muscles[0] === muscle) &&
          (query === '' ||
            c.name.toLowerCase().includes(query) ||
            c.nameEn.toLowerCase().includes(query) ||
            c.muscles.some((m) => MUSCLE_LABEL[m].includes(query))),
      ),
    [muscle, query],
  );
  const inWorkout = (name: string) => workout?.exercises.some((e) => sameExerciseName(e.name, name)) ?? false;
  const exact = rows.some((c) => sameExerciseName(c.name, q) || sameExerciseName(c.nameEn, q));
  const primaryMuscles = ALL_MUSCLES.filter((m) => EXERCISE_CATALOG.some((c) => c.muscles[0] === m));

  return (
    <Modal open={open} onClose={onClose} title={workout ? `הוספה ל${workout.name}` : 'הוספת תרגיל'} size="lg">
      <div className="relative mb-2">
        <IconSearch
          size={18}
          className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-fg-dim"
        />
        <input
          className="input !min-h-12 ps-11 text-base"
          placeholder="חיפוש בעברית או באנגלית…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="חיפוש תרגיל"
        />
      </div>
      <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="סינון לפי שריר">
        <button
          className="pill-tab shrink-0 !py-1 text-xs"
          data-active={muscle === null}
          onClick={() => setMuscle(null)}
        >
          הכל
        </button>
        {primaryMuscles.map((m) => (
          <button
            key={m}
            className="pill-tab shrink-0 !py-1 text-xs"
            data-active={muscle === m}
            onClick={() => setMuscle(muscle === m ? null : m)}
          >
            {MUSCLE_LABEL[m]}
          </button>
        ))}
      </div>
      <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto">
        {q.trim() !== '' && !exact && (
          <li>
            <button
              className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-start"
              onClick={() => {
                onAdd(customExercise(q.trim()));
                setQ('');
              }}
            >
              <span className="field flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-accent-text">
                <IconPlus size={16} />
              </span>
              <span className="text-sm">
                הוסף <strong>״{q.trim()}״</strong> כתרגיל חדש
              </span>
            </button>
          </li>
        )}
        {rows.map((c) => {
          const added = inWorkout(c.name);
          return (
            <li key={c.name}>
              <button
                className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-start disabled:opacity-50"
                disabled={added}
                onClick={() => onAdd(fromCatalog(c))}
              >
                <span className="field flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-info">
                  {added ? <IconCheck size={16} /> : <IconPlus size={16} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{c.name}</span>
                  <span className="block truncate text-2xs text-fg-dim">
                    <bdi dir="ltr">{c.nameEn}</bdi> · {MUSCLE_LABEL[c.muscles[0]!]}
                  </span>
                </span>
                <span className="num shrink-0 text-2xs text-fg-muted" dir="ltr">
                  {c.repsMin}–{c.repsMax}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Tour
// ---------------------------------------------------------------------------

interface TourSlide {
  icon: ReactNode;
  where: string;
  title: string;
  points: string[];
}

const TOUR: TourSlide[] = [
  {
    icon: <IconHome size={26} />,
    where: 'בית',
    title: 'מה עושים היום',
    points: [
      'האימון הבא בתור, לפי מה שלא עשיתם הכי הרבה זמן. לחיצה מתחילה אותו.',
      'רצף אימונים, נפח שבועי, ותרגילים שנתקעו עם הצעה מה לשנות.',
      'אימון שהתחלתם ולא שמרתם מופיע כאן, ואפשר לשמור אותו בלחיצה.',
    ],
  },
  {
    icon: <IconBarbell size={26} />,
    where: 'אימון',
    title: 'רושמים סט בלחיצה אחת',
    points: [
      'בפעם הראשונה בכל תרגיל רושמים משקל וחזרות. המשקל תמיד נטו, בלי המוט.',
      'מהפעם השנייה האפליקציה מציעה משקל וחזרות לכל סט. לחיצה על ✓ מאמצת את ההצעה.',
      'הכפתור ⋯ בשורת הסט: מחשבון פלטות, RPE ומחיקה. ⋯ בכותרת התרגיל: החלפה, הזזה, סופרסט והערות.',
    ],
  },
  {
    icon: <IconClock size={26} />,
    where: 'אימון',
    title: 'מנוחה, ושמירה בסוף',
    points: [
      'אחרי ✓ מתחיל טיימר מנוחה, עם צפצוף והתראה כשהוא נגמר.',
      'כל מה שמקלידים נשמר מיד, גם אם יוצאים מהאפליקציה באמצע.',
      'בסוף לוחצים "סיים ושמור" בתחתית המסך. רק אז האימון נכנס להיסטוריה.',
    ],
  },
  {
    icon: <IconList size={26} />,
    where: 'תכנית',
    title: 'התכנית שלכם, גמישה',
    points: [
      'מוסיפים אימונים, קבוצות שרירים ותרגילים, וגוררים לשינוי סדר.',
      'לכל תרגיל: סטים, טווח חזרות, מנוחה ומשקל המוט.',
      'תרגיל שמוציאים מהתכנית עובר ל"ספריית תרגילים" עם כל ההיסטוריה שלו.',
    ],
  },
  {
    icon: <IconChart size={26} />,
    where: 'התקדמות',
    title: 'רואים שזה עובד',
    points: [
      'מדד כוח שמשווה כל תרגיל רק לעצמו, וגרף לכל תרגיל.',
      'יומן של כל האימונים, וסיכום שבועי עם שיאים וסטים לכל שריר.',
    ],
  },
  {
    icon: <IconPill size={26} />,
    where: 'תזונה והגדרות',
    title: 'עוד כמה דברים',
    points: [
      'תזונה: סימון ארוחות עם תמונה וערכים, יעדי חלבון וקלוריות, ולוח תוספים עם תזכורות.',
      'הגדרות (גלגל השיניים בבית): פלטות שיש לכם, טיימר, תזכורות.',
      'הנתונים נמצאים רק במכשיר. כדאי לייצא גיבוי מההגדרות מדי פעם.',
    ],
  },
];

export function Tour({ onDone }: { onDone: () => void | Promise<void> }) {
  const [i, setI] = useState(0);
  const slide = TOUR[i]!;
  const last = i === TOUR.length - 1;

  return (
    <div className="flex flex-1 flex-col" aria-label="סיור באפליקציה">
      <header className="flex items-center justify-between pb-2">
        <p className="eyebrow">סיור קצר</p>
        <button className="btn-subtle !px-2 text-xs" onClick={() => void onDone()}>
          דלג
        </button>
      </header>

      <div className="flex-1 space-y-5 pt-6" aria-live="polite">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent-text">
          {slide.icon}
        </div>
        <div>
          <p className="text-xs font-semibold text-accent-text">{slide.where}</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{slide.title}</h2>
        </div>
        <ul className="card space-y-3 p-4">
          {slide.points.map((p) => (
            <Bullet key={p}>{p}</Bullet>
          ))}
        </ul>
      </div>

      <div className="flex justify-center gap-1.5 py-5" aria-hidden>
        {TOUR.map((_, k) => (
          <span
            key={k}
            className={cn(
              'h-1.5 rounded-full transition-[width,background] duration-200',
              k === i ? 'w-5 bg-accent' : 'w-1.5 bg-ink-600',
            )}
          />
        ))}
      </div>
      <p className="sr-only">
        שקף {i + 1} מתוך {TOUR.length}
      </p>

      <div className="flex gap-2">
        {i > 0 && (
          <button className="btn-ghost flex-1 !min-h-12" onClick={() => setI(i - 1)}>
            הקודם
          </button>
        )}
        <button
          className="btn-primary flex-[2] !min-h-12"
          onClick={() => (last ? void onDone() : setI(i + 1))}
        >
          {last ? 'מתחילים' : 'הבא'}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function StepBody({
  title,
  hint,
  children,
  footer,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 space-y-3">
        <div className="pb-1">
          <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-fg-muted">{hint}</p>
        </div>
        {children}
      </div>
      {footer && (
        <div className="sticky bottom-0 -mx-4 mt-4 space-y-2 bg-ink-950/95 px-4 pb-1 pt-3 backdrop-blur">
          {footer}
        </div>
      )}
    </div>
  );
}

function Bullet({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm leading-relaxed">
      <span className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
      <span>{children}</span>
    </li>
  );
}
