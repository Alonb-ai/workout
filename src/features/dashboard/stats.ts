import type { Session } from '@/types';
import { weekStartOf } from '@/utils/weeklySummary';

/** Sunday to today: the same week the weekly summary counts. */
export function computeWeeklyVolume(sessions: Session[], today: string): number {
  const from = weekStartOf(today);
  return sessions.reduce(
    (sum, s) => (s.date < from || s.date > today ? sum : sum + (s.totalVolume ?? 0)),
    0,
  );
}
