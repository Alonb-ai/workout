import { addDays, format, isAfter, parseISO } from 'date-fns';
import { IconArrowLeft, IconArrowRight, IconCalendar } from './Icon';
import { formatHebDate, formatHebTodayLong } from '@/utils/dates';
import { cn } from '@/utils/cn';

/**
 * Day strip: previous / today / picker / next, never into the future. Same
 * recessed track as the supplements screen, so the two halves of the
 * nutrition tab read as one control.
 */
export function DayNavigator({
  value,
  today,
  onChange,
}: {
  value: string;
  today: string;
  onChange: (iso: string) => void;
}) {
  const isToday = value === today;
  const shift = (delta: number) => {
    const next = format(addDays(parseISO(value), delta), 'yyyy-MM-dd');
    if (isAfter(parseISO(next), parseISO(today))) return;
    onChange(next);
  };
  return (
    <div className="field mb-4 flex items-center gap-1 p-1">
      <button className="btn-icon" onClick={() => shift(-1)} aria-label="יום קודם">
        <IconArrowRight size={18} />
      </button>
      <button
        className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold transition-colors duration-150 hover:bg-ink-900"
        onClick={() => onChange(today)}
        title={isToday ? '' : 'חזור להיום'}
      >
        <span className={cn('truncate', isToday ? 'text-fg' : 'text-accent-text')}>
          {isToday ? formatHebTodayLong(value) : formatHebDate(value)}
        </span>
        {!isToday && (
          <span className="chip shrink-0 border-accent/30 bg-accent-soft text-accent-text">
            חזור להיום
          </span>
        )}
      </button>
      <span className="relative shrink-0">
        <span className="btn-icon pointer-events-none text-fg-dim">
          <IconCalendar size={18} />
        </span>
        <input
          type="date"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={value}
          max={today}
          onChange={(e) => {
            if (!e.target.value) return;
            if (isAfter(parseISO(e.target.value), parseISO(today))) return;
            onChange(e.target.value);
          }}
          aria-label="בחירת תאריך"
        />
      </span>
      <button
        className="btn-icon disabled:opacity-25"
        onClick={() => shift(1)}
        disabled={isToday}
        aria-label="יום הבא"
      >
        <IconArrowLeft size={18} />
      </button>
    </div>
  );
}
