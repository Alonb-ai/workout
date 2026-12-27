import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'framer-motion';
import { db } from '@/db/db';
import { Section } from '@/components/Section';
import { EmptyState } from '@/components/EmptyState';
import { DayNavigator } from '@/components/DayNavigator';
import { IconCheck, IconEdit, IconList, IconTarget, IconX } from '@/components/Icon';
import { confirmDialog } from '@/components/Confirm';
import { useSettings } from '@/hooks/useSettings';
import { formatHebDayMonth, formatHebDate } from '@/utils/dates';
import { useToday } from '@/hooks/useToday';
import { cn } from '@/utils/cn';
import { DailyTabs } from './DailyTabs';
import { MealSheet } from './MealSheet';
import { MealSlotsSheet } from './MealSlotsSheet';
import { TargetsSheet } from './TargetsSheet';
import {
  dayTotals,
  approxText,
  isEstimated,
  mealHasContent,
  mealRowsForDay,
  type DayTotals,
  type MealRow,
} from './nutrition';
import { mealKey as keyOf, setMealStatus } from './mealStore';
import type { NutritionTargets } from '@/types';

/** 44×44 floor; same buttons as the supplement timeline so both halves feel alike. */
const TAP =
  'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl transition-[transform,background,color,border-color] duration-150 active:scale-95';
const EAT_DONE = `${TAP} border border-good/30 bg-good/[0.14] text-good`;
const EAT_IDLE = `${TAP} border border-line bg-ink-800/60 text-fg-muted hover:border-good/30 hover:text-good`;
const QUIET = `${TAP} text-fg-ghost hover:bg-bad/10 hover:text-bad`;

type MealState = 'eaten' | 'skipped' | 'pending';

const STATE_STYLE: Record<MealState, { tint: string }> = {
  eaten: { tint: 'bg-good/[0.06]' },
  skipped: { tint: 'bg-bad/[0.05]' },
  pending: { tint: '' },
};

export function NutritionPage() {
  const today = useToday();
  const [viewDate, setViewDate] = useState<string>(today);
  // At midnight, follow the new day only if the user was looking at "today";
  // someone back-filling last Tuesday stays on last Tuesday.
  const prevToday = useRef(today);
  useEffect(() => {
    const was = prevToday.current;
    prevToday.current = today;
    setViewDate((v) => (v === was ? today : v));
  }, [today]);
  const isToday = viewDate === today;

  const slots = useLiveQuery(() => db.mealSlots.toArray(), []);
  const logs = useLiveQuery(() => db.mealLogs.where('date').equals(viewDate).toArray(), [viewDate]);
  const settings = useSettings();
  const targets = settings.nutritionTargets ?? {};

  const rows = useMemo(
    () => mealRowsForDay(slots ?? [], logs ?? [], viewDate),
    [slots, logs, viewDate],
  );
  const totals = useMemo(() => dayTotals(rows), [rows]);

  // Which meal's sheet is open, by slot id (rows re-derive on every write).
  const [openSlotId, setOpenSlotId] = useState<string | null>(null);
  const openRow = openSlotId ? (rows.find((r) => r.slotId === openSlotId) ?? null) : null;
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);

  const onClear = async (row: MealRow) => {
    const ok = await confirmDialog({
      title: 'לאפס את הסימון?',
      body: mealHasContent(row.log)
        ? 'הסימון יוסר. מה שכתבת והתמונות נשארים.'
        : 'הסימון יוסר. תוכל לסמן שוב אחר כך.',
      confirmLabel: 'אפס',
      cancelLabel: 'ביטול',
      destructive: true,
    });
    if (ok) await setMealStatus(keyOf(row, viewDate), undefined);
  };

  const loading = slots === undefined || logs === undefined;

  return (
    <div className="pt-3">
      <DailyTabs />
      <header className="mb-3 flex items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-extrabold">{formatHebDayMonth(today)}</h1>
        </div>
        <button
          onClick={() => setSlotsOpen(true)}
          className="btn-ghost shrink-0 !min-h-9 !px-3 text-xs"
        >
          <IconList size={14} /> ניהול ארוחות
        </button>
      </header>

      <DayNavigator value={viewDate} today={today} onChange={setViewDate} />

      {!loading && (
        <TotalsCard totals={totals} targets={targets} onEditTargets={() => setTargetsOpen(true)} />
      )}

      <Section
        title={isToday ? 'היום' : formatHebDate(viewDate)}
        description={isToday ? 'סמנו כל ארוחה, ולחצו עליה כדי לרשום מה אכלתם' : 'סימון רטרואקטיבי של ארוחות'}
      >
        {loading ? null : rows.length === 0 ? (
          <EmptyState
            title="אין ארוחות ברשימה"
            description="הוסיפו את הארוחות שאתם רוצים לעקוב אחריהן."
            icon={<IconList />}
            action={
              <button className="btn-primary" onClick={() => setSlotsOpen(true)}>
                ניהול ארוחות
              </button>
            }
          />
        ) : (
          <motion.ul
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="card divide-y divide-line-muted overflow-hidden"
          >
            {rows.map((row) => (
              <MealRowItem
                key={row.slotId}
                row={row}
                onOpen={() => setOpenSlotId(row.slotId)}
                onEat={() => setMealStatus(keyOf(row, viewDate), 'eaten')}
                onSkip={() => setMealStatus(keyOf(row, viewDate), 'skipped')}
                onClear={() => onClear(row)}
              />
            ))}
          </motion.ul>
        )}
      </Section>

      <MealSheet
        row={openRow}
        date={viewDate}
        onClose={() => setOpenSlotId(null)}
      />
      <MealSlotsSheet open={slotsOpen} onClose={() => setSlotsOpen(false)} />
      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)} />
    </div>
  );
}

function stateOf(row: MealRow): MealState {
  if (row.log?.status === 'skipped') return 'skipped';
  if (row.log?.status === 'eaten') return 'eaten';
  return 'pending';
}

function MealRowItem({
  row,
  onOpen,
  onEat,
  onSkip,
  onClear,
}: {
  row: MealRow;
  onOpen: () => void;
  onEat: () => void;
  onSkip: () => void;
  onClear: () => void;
}) {
  const state = stateOf(row);
  const style = STATE_STYLE[state];
  const log = row.log;
  const thumb = log?.photos?.[0]?.dataUrl;
  const n = log?.nutrition;
  // "≈" marks a number that is still an AI estimate, same mark as the sheet.
  const parts: Array<{ v: number; est: boolean; unit: string }> = [];
  if (typeof n?.kcal === 'number') parts.push({ v: n.kcal, est: isEstimated(n, 'kcal'), unit: 'קק״ל' });
  if (typeof n?.proteinG === 'number') parts.push({ v: n.proteinG, est: isEstimated(n, 'proteinG'), unit: 'ג׳ חלבון' });

  return (
    <li className={cn('relative flex items-center gap-2 px-2.5 py-2 transition-colors duration-150', style.tint)}>

      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-start"
        aria-label={`פרטי ארוחה: ${row.name}`}
      >
        <div className="w-12 shrink-0 text-center">
          <p className={cn('num-display text-sm leading-none', state === 'pending' ? 'text-fg' : 'text-fg-dim')}>
            {row.time ?? '—'}
          </p>
        </div>
        {thumb ? (
          <img src={thumb} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
        ) : null}
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'truncate text-sm font-semibold',
              state === 'skipped' && 'text-fg-dim line-through decoration-fg-ghost',
            )}
          >
            {row.name}
            {!row.slot && <span className="ms-1.5 text-2xs font-normal text-fg-dim">(הוסרה מהרשימה)</span>}
          </p>
          <p className="truncate text-2xs text-fg-dim">
            {/* Numbers first: a long description would truncate them away. */}
            {parts.map((p) => (
              <span key={p.unit}>
                <bdi dir="ltr" className="num">
                  {approxText(p.v, p.est)}
                </bdi>{' '}
                {p.unit} ·{' '}
              </span>
            ))}
            {log?.description?.trim() || (state === 'skipped' ? 'דילגת' : 'לחצו לפרטים')}
          </p>
        </div>
        <IconEdit size={14} className="shrink-0 text-fg-ghost" />
      </button>

      {state === 'eaten' ? (
        <button type="button" className={EAT_DONE} aria-label="נאכלה · לחץ לאיפוס" onClick={onClear}>
          <IconCheck size={18} />
        </button>
      ) : state === 'skipped' ? (
        <>
          <button type="button" className={EAT_IDLE} aria-label="סמן כנאכלה" onClick={onEat}>
            <IconCheck size={18} />
          </button>
          <button type="button" className={QUIET} aria-label="אפס סימון" onClick={onClear}>
            <IconX size={18} />
          </button>
        </>
      ) : (
        <>
          <button type="button" className={EAT_IDLE} aria-label={`אכלתי: ${row.name}`} onClick={onEat}>
            <IconCheck size={18} />
          </button>
          <button type="button" className={QUIET} aria-label={`דילגתי: ${row.name}`} onClick={onSkip}>
            <IconX size={18} />
          </button>
        </>
      )}
    </li>
  );
}

function TotalsCard({
  totals,
  targets,
  onEditTargets,
}: {
  totals: DayTotals;
  targets: NutritionTargets;
  onEditTargets: () => void;
}) {
  const noTargets = targets.kcal === undefined && targets.proteinG === undefined;
  return (
    <section className="card mb-6 p-3" aria-label="סיכום יומי">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="eyebrow">סיכום יומי</p>
        <button
          type="button"
          onClick={onEditTargets}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-accent-text"
        >
          <IconTarget size={14} /> {noTargets ? 'הגדרת יעדים' : 'יעדים'}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Meter label="קלוריות" value={totals.kcal} target={targets.kcal} unit="קק״ל" estimated={totals.estimated.kcal} />
        <Meter
          label="חלבון"
          value={totals.proteinG}
          target={targets.proteinG}
          unit="ג׳"
          estimated={totals.estimated.proteinG}
        />
      </div>
      {/* Only what was actually entered: "0 ג׳" would state an unknown as a fact. */}
      {(totals.carbsG > 0 || totals.fatG > 0) && (
        <p className="mt-2.5 text-2xs text-fg-dim">
          {(
            [
              ['פחמימות', totals.carbsG, totals.estimated.carbsG],
              ['שומן', totals.fatG, totals.estimated.fatG],
            ] as const
          )
            .filter(([, grams]) => grams > 0)
            .map(([name, grams, estimated], i) => (
              <span key={name}>
                {i > 0 && ' · '}
                {name}{' '}
                <bdi dir="ltr" className="num text-fg-muted">
                  {approxText(grams, estimated)}
                </bdi>{' '}
                ג׳
              </span>
            ))}
        </p>
      )}
      {anyEstimated(totals) && (
        <p className="mt-1 text-2xs text-warn" data-testid="totals-estimated">
          ≈ כולל הערכות AI — מספרים משוערים, לא מדידה
        </p>
      )}
      {totals.eatenWithoutValues > 0 && (
        <p className="mt-1 text-2xs text-warn">
          {totals.eatenWithoutValues === 1
            ? 'ארוחה אחת בלי ערכים — הסיכום חלקי'
            : `${totals.eatenWithoutValues} ארוחות בלי ערכים — הסיכום חלקי`}
        </p>
      )}
    </section>
  );
}

function anyEstimated(t: DayTotals): boolean {
  return t.estimated.kcal || t.estimated.proteinG || t.estimated.carbsG || t.estimated.fatG;
}

function Meter({
  label,
  value,
  target,
  unit,
  estimated,
}: {
  label: string;
  value: number;
  target?: number;
  unit: string;
  estimated: boolean;
}) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  const over = target !== undefined && value > target * 1.1;
  return (
    <div>
      <p className="text-2xs text-fg-muted">{label}</p>
      <p className="mt-0.5 flex items-baseline gap-1">
        <bdi dir="ltr" className="num-display text-xl leading-none">
          {estimated && <span className="text-warn">≈</span>}
          {value}
        </bdi>
        {target !== undefined && <span className="num text-sm leading-none text-fg-dim">/ {target}</span>}
        <span className="text-2xs text-fg-dim">{unit}</span>
      </p>
      {target !== undefined && (
        <div className="field mt-2 h-1.5 overflow-hidden rounded-full">
          <div
            className={cn('h-full rounded-full transition-[width] duration-300', over ? 'bg-warn' : 'bg-good')}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}
