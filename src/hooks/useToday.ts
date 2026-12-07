import { useEffect, useState } from 'react';
import { todayISO } from '@/utils/dates';

/**
 * Today's local date, kept fresh. A resumed PWA (or a phone left on the
 * dashboard overnight) would otherwise keep yesterday's date, and a tap after
 * midnight would land on the wrong day.
 */
export function useToday(): string {
  const [today, setToday] = useState<string>(todayISO);
  useEffect(() => {
    const sync = () => setToday(todayISO());
    const id = window.setInterval(sync, 30_000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);
  return today;
}
