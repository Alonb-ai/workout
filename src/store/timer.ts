import { create } from 'zustand';

/**
 * Lightweight, global rest timer. Only one timer runs at a time
 * (we restart it on each completed set).
 *
 * `endsAt` is a real-clock timestamp so the countdown survives tab visibility
 * changes / app suspension up to the OS limit.
 */
interface TimerState {
  endsAt: number | null;
  totalSec: number; // configured duration
  label: string;
  start: (sec: number, label?: string) => void;
  add: (deltaSec: number) => void;
  stop: () => void;
}

export const useTimerStore = create<TimerState>((set, get) => ({
  endsAt: null,
  totalSec: 0,
  label: '',
  start: (sec: number, label = '') => {
    const endsAt = Date.now() + sec * 1000;
    set({ endsAt, totalSec: sec, label });
  },
  add: (deltaSec: number) => {
    const cur = get().endsAt;
    if (!cur) return;
    const nextEndsAt = Math.max(Date.now(), cur + deltaSec * 1000);
    set({ endsAt: nextEndsAt, totalSec: get().totalSec + deltaSec });
  },
  stop: () => set({ endsAt: null, label: '' }),
}));

/** True while the workout dock is on screen: it shows the rest itself, so the
 *  floating bar (which still owns the sound and the wake lock) stays hidden. */
export const useRestDocked = create<{ docked: boolean }>(() => ({ docked: false }));
