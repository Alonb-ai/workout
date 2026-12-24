import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/store/toast';
import { SpotifyError } from './errors';
import { getNowPlaying, nextPollMs, sendCommand, type NowPlaying, type PlayerCommand } from './player';

/** Spotify needs a moment before its state reflects a command. */
const SETTLE_MS = 800;
const ERROR_RETRY_MS = 60_000;
/** setTimeout overflows (and fires at once) past ~24.8 days. */
const MAX_WAIT_MS = 24 * 60 * 60 * 1000;

/**
 * What is playing, kept fresh while mounted and on screen. `undefined` = not
 * known yet, `null` = nothing is playing.
 */
export function useSpotifyPlayer() {
  const [now, setNow] = useState<NowPlaying | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);
  const alive = useRef(true);
  /** Bumped by every read and command; an answer from an older one is dropped. */
  const seq = useRef(0);
  /** Spotify said 429: no automatic reads before this time. */
  const quietUntil = useRef(0);

  const schedule = useCallback((ms: number, run: () => void) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(run, Math.min(MAX_WAIT_MS, Math.max(ms, quietUntil.current - Date.now())));
  }, []);

  const refresh = useCallback(async () => {
    if (!alive.current || document.visibilityState === 'hidden') return;
    if (Date.now() < quietUntil.current) return schedule(0, () => void refresh());
    const mine = ++seq.current;
    let wait = ERROR_RETRY_MS;
    try {
      const next = await getNowPlaying();
      if (!alive.current || mine !== seq.current) return;
      setNow(next);
      setProblem(null);
      wait = nextPollMs(next);
    } catch (err) {
      if (!alive.current || mine !== seq.current) return;
      const e = err instanceof SpotifyError ? err : null;
      if (e?.kind === 'signed-out') return;
      if (e?.retryAfterSec) quietUntil.current = Date.now() + e.retryAfterSec * 1000;
      setNow(null);
      setProblem(e?.message ?? 'Spotify לא זמין כרגע');
    }
    schedule(wait, () => void refresh());
  }, [schedule]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const onVisible = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive.current = false;
      if (timer.current !== null) window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const command = useCallback(
    async (c: PlayerCommand) => {
      seq.current++;
      setBusy(true);
      try {
        await sendCommand(c);
        if (c === 'play' || c === 'pause') setNow((n) => (n ? { ...n, isPlaying: c === 'play' } : n));
      } catch (err) {
        if (err instanceof SpotifyError && err.kind === 'rate-limited') {
          quietUntil.current = Date.now() + (err.retryAfterSec ?? 30) * 1000;
        }
        if (!(err instanceof SpotifyError && err.kind === 'signed-out')) {
          toast.error(err instanceof SpotifyError ? err.message : 'הפעולה ב-Spotify נכשלה');
        }
      } finally {
        if (alive.current) {
          setBusy(false);
          schedule(SETTLE_MS, () => void refresh());
        }
      }
    },
    [refresh, schedule],
  );

  return { now, problem, busy, command };
}
