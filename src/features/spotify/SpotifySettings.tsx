import { useState } from 'react';
import { Section } from '@/components/Section';
import { SpotifyMark } from '@/components/Icon';
import { updateSettings, useSettings } from '@/hooks/useSettings';
import { connectSpotify } from '@/native/spotifyAuth';
import { toast } from '@/store/toast';
import { disconnectSpotify } from './auth';
import { SpotifyError } from './errors';
import { getNowPlaying } from './player';
import { cn } from '@/utils/cn';

const ISLAND_VIEWS = [
  { v: 'both', label: 'משולב' },
  { v: 'workout', label: 'Iron Track' },
  { v: 'spotify', label: 'Spotify' },
] as const;

/** Connect / disconnect the user's own Spotify account. iOS app only. */
export function SpotifySettings() {
  const settings = useSettings();
  const connected = Boolean(settings.spotifyAuth);
  const islandView = settings.islandView ?? 'both';
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    try {
      await connectSpotify();
      // Login succeeds even for an account that isn't on the app's allowed
      // list; only a real request tells.
      await getNowPlaying();
      toast.success('Spotify מחובר — הנגן יופיע במסך האימון');
    } catch (err) {
      const e = err instanceof SpotifyError ? err : null;
      if (e?.kind === 'not-allowed') await disconnectSpotify();
      if (e?.kind !== 'cancelled') toast.error(e?.message ?? 'ההתחברות ל-Spotify נכשלה');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    await disconnectSpotify();
    toast.info('Spotify נותק ופרטי החיבור נמחקו מהמכשיר');
  };

  return (
    <Section title="מוזיקה" description="השיר שמתנגן ב-Spotify, עם נגן, עצור ודילוג, במסך האימון.">
      <div className="card space-y-3 p-3">
        <div className="flex items-center gap-3">
          <SpotifyMark size={28} className="shrink-0 text-white" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Spotify</p>
            <p className="mt-0.5 text-2xs text-fg-dim">{connected ? 'מחובר' : 'לא מחובר · דורש מנוי Premium'}</p>
          </div>
          {connected ? (
            <button type="button" className="btn-ghost text-fg-ghost hover:text-bad" onClick={() => void disconnect()}>
              נתק
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => void connect()} disabled={busy}>
              {busy ? 'מתחבר…' : 'התחבר'}
            </button>
          )}
        </div>
        {connected && settings.restTimerLockScreen !== false && (
          <div>
            <p className="text-sm font-medium">מה יוצג באי הדינמי</p>
            <div role="radiogroup" aria-label="מה יוצג באי הדינמי" className="field mt-2 grid grid-cols-3 gap-1 p-1">
              {ISLAND_VIEWS.map((o) => (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={islandView === o.v}
                  onClick={() => void updateSettings({ islandView: o.v })}
                  className={cn(
                    'min-h-11 rounded-xl text-sm font-semibold transition-colors duration-150',
                    islandView === o.v ? 'card-flat text-fg' : 'text-fg-dim hover:text-fg',
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-2xs text-fg-dim">
              במשולב האי הסגור מציג את האימון, ולחיצה ארוכה פותחת את הסט והנגן יחד. ספירת המנוחה נשארת תמיד. שם השיר מתעדכן בלחיצה
              על הנגן ולא לבד, כי iOS עוצר את האפליקציה ברקע.
            </p>
          </div>
        )}
        <p className="text-2xs text-fg-dim">
          פרטי החיבור נשמרים רק במכשיר הזה ולא נכללים בגיבוי. Spotify מבקש להתחבר מחדש פעם בחצי שנה. אפשר לבטל את
          ההרשאה לגמרי גם ב-
          <a className="underline" href="https://www.spotify.com/account/apps/" target="_blank" rel="noreferrer">
            חשבון Spotify
          </a>
          .
        </p>
      </div>
    </Section>
  );
}
