import { useCallback, useRef } from 'react';
import { updateSettings, useSettings } from '@/hooks/useSettings';
import { canConnectSpotify } from '@/native/spotifyAuth';
import { toast } from '@/store/toast';

const TAPS = 7;
const WINDOW_MS = 4_000;

/** The recent taps including one at `at`; full when the gesture is complete. */
export function addTap(taps: number[], at: number): number[] {
  return [...taps.filter((t) => at - t < WINDOW_MS), at];
}

/**
 * Spotify is offered only on installs that asked for it: the owner's, for now
 * (2026-12-24). The app has no accounts to tell people apart, so seven quick
 * taps on the Settings title turn it on for this device. It only hides the
 * feature; who may really use it is Spotify's own allowed-users list.
 */
export function useSpotifyUnlock() {
  const settings = useSettings();
  // Someone already connected must always be able to reach "disconnect".
  const enabled = settings.spotifyEnabled === true || Boolean(settings.spotifyAuth);
  const taps = useRef<number[]>([]);
  const onTitleTap = useCallback(() => {
    if (enabled || !canConnectSpotify()) return;
    taps.current = addTap(taps.current, Date.now());
    if (taps.current.length < TAPS) return;
    taps.current = [];
    void updateSettings({ spotifyEnabled: true }).then(() => toast.success('Spotify הופעל במכשיר הזה'));
  }, [enabled]);
  return { showSpotify: enabled && canConnectSpotify(), onTitleTap };
}
