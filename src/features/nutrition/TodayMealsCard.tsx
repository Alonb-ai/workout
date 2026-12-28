import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { db } from '@/db/db';
import { IconCheck, IconX } from '@/components/Icon';
import { Section } from '@/components/Section';
import { useSettings } from '@/hooks/useSettings';
import { useToday } from '@/hooks/useToday';
import { cn } from '@/utils/cn';
import { approxText, dayTotals, mealRowsForDay } from './nutrition';

/**
 * Dashboard glance: which of today's meals are marked, and protein / calories
 * so far against the targets. Read-only — marking happens on the meals screen,
 * one tap away.
 */
export function TodayMealsCard() {
  const today = useToday();
  const slots = useLiveQuery(() => db.mealSlots.toArray(), []);
  const logs = useLiveQuery(() => db.mealLogs.where('date').equals(today).toArray(), [today]);
  const targets = useSettings().nutritionTargets ?? {};
  const rows = useMemo(() => mealRowsForDay(slots ?? [], logs ?? [], today), [slots, logs, today]);
  const totals = useMemo(() => dayTotals(rows), [rows]);

  if (slots === undefined || logs === undefined) {
    // Hold the card's place, or everything below it jumps when it loads.
    return (
      <Section title="ארוחות היום">
        <div className="card h-[4.25rem]" aria-busy="true" />
      </Section>
    );
  }
  // Nothing to track and nothing logged: the user removed every meal on purpose.
  if (rows.length === 0) return null;

  return (
    <Section
      title="ארוחות היום"
      action={
        <Link to="/nutrition" className="text-xs font-semibold text-accent-text">
          הכל
        </Link>
      }
    >
      <Link to="/nutrition" className="card block p-3" aria-label="ארוחות היום — פתח">
        <ul className="flex flex-wrap gap-1.5">
          {rows.map((r) => {
            const st = r.log?.status;
            return (
              <li
                key={r.slotId}
                className={cn(
                  'chip',
                  st === 'eaten'
                    ? 'border-good/40 bg-good-soft text-good'
                    : st === 'skipped'
                      ? 'border-bad/40 bg-bad-soft text-bad'
                      : 'border-line text-fg-muted',
                )}
              >
                {st === 'eaten' && <IconCheck size={12} />}
                {st !== null && st !== undefined && <span className="sr-only">{st === 'eaten' ? 'אכלתי' : 'דילגתי'} </span>}
                {st === 'skipped' && <IconX size={12} />}
                {r.name}
              </li>
            );
          })}
        </ul>
        {(totals.kcal > 0 || totals.proteinG > 0) && (
        <p className="mt-2 text-2xs text-fg-dim">
          <bdi dir="ltr" className="num text-fg">
            {approxText(totals.kcal, totals.estimated.kcal)}
          </bdi>
          {targets.kcal !== undefined && <span className="num"> / {targets.kcal}</span>} קק״ל ·{' '}
          <bdi dir="ltr" className="num text-fg">
            {approxText(totals.proteinG, totals.estimated.proteinG)}
          </bdi>
          {targets.proteinG !== undefined && <span className="num"> / {targets.proteinG}</span>} ג׳ חלבון
          {(totals.estimated.kcal || totals.estimated.proteinG) && <span className="text-warn"> · ≈ הערכה</span>}
        </p>
        )}
      </Link>
    </Section>
  );
}
