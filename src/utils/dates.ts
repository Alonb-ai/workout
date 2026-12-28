import {
  differenceInCalendarDays,
  format,
  parseISO,
  startOfDay,
  isToday,
  isYesterday,
} from 'date-fns';
import { he } from 'date-fns/locale';
import type { ISODate } from '@/types';

export function todayISO(): ISODate {
  return format(startOfDay(new Date()), 'yyyy-MM-dd');
}

export function formatHebDate(iso: ISODate): string {
  const d = parseISO(iso);
  if (isToday(d)) return 'היום';
  if (isYesterday(d)) return 'אתמול';
  // Another year must say so: "26 במאי" above "30 ביוני" reads as out of order.
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'EEEE, d בMMMM' : 'd בMMMM yyyy', { locale: he });
}

/** Compact date for dense rows: "20.11" this year, "20.11.25" otherwise. */
export function formatHebDateShort(iso: ISODate): string {
  const d = parseISO(iso);
  if (isToday(d)) return 'היום';
  if (isYesterday(d)) return 'אתמול';
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'd.M' : 'd.M.yy');
}

/** Screen heading: weekday, day and month. The year is noise for today. */
export function formatHebDayMonth(iso: ISODate): string {
  return format(parseISO(iso), 'EEEE, d בMMMM', { locale: he });
}

/** "היום, 25 בנובמבר" for the day strip, which has no other heading above it. */
export function formatHebTodayLong(iso: ISODate): string {
  return `היום, ${format(parseISO(iso), 'd בMMMM', { locale: he })}`;
}

export function formatHebDateFull(iso: ISODate): string {
  return format(parseISO(iso), 'EEEE, d בMMMM yyyy', { locale: he });
}

export function formatHM(seconds: number): string {
  if (seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const DAYS_HE_SHORT = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];

/**
 * Whole days since the most recent completed session. 0 = trained today,
 * 1 = yesterday. `null` when there is no session at all.
 *
 * This replaced a consecutive-day streak, which is the wrong metric for a
 * 4-days-a-week lifter: it read 1 almost every day and 0 on every rest day, so
 * it carried no information. "Days since" answers the question he actually has.
 */
export function daysSinceLastWorkout(dates: ISODate[], now: Date = new Date()): number | null {
  if (dates.length === 0) return null;
  const last = dates.reduce((max, d) => (d > max ? d : max));
  // differenceInCalendarDays, not raw ms, so DST transitions can't shift a day.
  return Math.max(0, differenceInCalendarDays(startOfDay(now), parseISO(last)));
}
