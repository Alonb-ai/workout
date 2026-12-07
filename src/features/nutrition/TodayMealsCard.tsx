import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { db } from '@/db/db';
import { Section } from '@/components/Section';
import { useSettings } from '@/hooks/useSettings';
import { todayISO } from '@/utils/dates';
import { cn } from '@/utils/cn';
import { dayTotals, mealRowsForDay } from './nutrition';

/**
 * Dashboard glance: which of today's meals are marked, and protein / calories
 * so far against the targets. Read-only — marking happens on the meals screen,
 * one tap away.
 */
export function TodayMealsCard() {
  const today = todayISO();
  const slots = useLiveQuery(() => db.mealSlots.toArray(), []);
  const logs = useLiveQuery(() => db.mealLogs.where('date').equals(today).toArray(), [today]);
  const targets = useSettings().nutritionTargets ?? {};
  const rows = useMemo(() => mealRowsForDay(slots ?? [], logs ?? [], today), [slots, logs, today]);
  const totals = useMemo(() => dayTotals(rows), [rows]);

  if (slots === undefined || logs === undefined) return null;
  // Nothing to track and nothing logged: the user removed every meal on purpose.
  if (rows.length === 0) return null;

  return (
    <Section
      title="ארוחות היום"
      action={
        <Link to="/nutrition" className="text-xs font-semibold text-accent-text">
          הכל ←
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
                {st === 'eaten' ? '✓ ' : st === 'skipped' ? '✗ ' : ''}
                {r.name}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-2xs text-fg-dim">
          <span className="num text-fg">{totals.kcal}</span>
          {targets.kcal !== undefined && <span className="num"> / {targets.kcal}</span>} קק״ל ·{' '}
          <span className="num text-fg">{totals.proteinG}</span>
          {targets.proteinG !== undefined && <span className="num"> / {targets.proteinG}</span>} ג׳ חלבון
        </p>
      </Link>
    </Section>
  );
}
