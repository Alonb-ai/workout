import { IconPause, IconPlay, IconSkipNext, IconSkipPrevious, SpotifyMark } from '@/components/Icon';
import { useSpotifyPlayer } from './useSpotifyPlayer';

/** Height the bar adds to the workout dock. */
export const SPOTIFY_BAR_H = 52;

/**
 * What Spotify is playing, with previous / play-pause / next, on top of the
 * workout dock. Mounted only while the logger is open and an account is
 * connected. Spotify's design rules apply: artwork unaltered with 4px corners,
 * the mark always visible, and artwork + title link back to Spotify.
 */
export function SpotifyBar() {
  const { now, problem, busy, command } = useSpotifyPlayer();

  return (
    <div
      className="flex items-center gap-2 ps-3 pe-1 border-b border-line"
      style={{ height: SPOTIFY_BAR_H }}
      role="group"
      aria-label="נגן Spotify"
    >
      <a
        href={now?.link ?? 'https://open.spotify.com'}
        target="_blank"
        rel="noreferrer"
        className="flex-1 min-w-0 min-h-11 flex items-center gap-2.5"
        aria-label={now ? `פתח ב-Spotify: ${now.title} · ${now.subtitle}` : 'פתח את Spotify'}
      >
        {now?.artUrl && (
          // Keyed by picture: an <img> whose src changes keeps painting the old
          // artwork until the new one loads, next to the new song's title.
          <span className="h-10 w-10 shrink-0 rounded bg-ink-800">
            <img key={now.artUrl} src={now.artUrl} alt="" className="h-full w-full rounded object-contain" />
          </span>
        )}
        {now ? (
          <span className="min-w-0 flex-1">
            <bdi className="block truncate text-sm font-medium leading-tight">{now.title}</bdi>
            <span className="mt-0.5 flex items-center gap-1.5 text-2xs text-fg-muted">
              <SpotifyMark size={21} className="shrink-0 text-white" />
              <bdi className="truncate">{now.subtitle}</bdi>
            </span>
          </span>
        ) : (
          <>
            <SpotifyMark size={24} className="shrink-0 text-white" />
            <span className="min-w-0 text-xs text-fg-muted line-clamp-2">
              {now === undefined ? 'טוען…' : (problem ?? 'לא מתנגן כלום · פתח את Spotify')}
            </span>
          </>
        )}
      </a>
      {now && (
        // Transport controls keep their left-to-right order in Hebrew too.
        <div dir="ltr" className="flex shrink-0">
          <button
            className="btn-icon"
            aria-label="השיר הקודם"
            disabled={busy || !now.canPrevious}
            onClick={() => void command('previous')}
          >
            <IconSkipPrevious size={20} />
          </button>
          <button
            className="btn-icon text-fg"
            aria-label={now.isPlaying ? 'השהה מוזיקה' : 'נגן מוזיקה'}
            disabled={busy}
            onClick={() => void command(now.isPlaying ? 'pause' : 'play')}
          >
            {now.isPlaying ? <IconPause size={24} /> : <IconPlay size={24} />}
          </button>
          <button
            className="btn-icon"
            aria-label="השיר הבא"
            disabled={busy || !now.canNext}
            onClick={() => void command('next')}
          >
            <IconSkipNext size={20} />
          </button>
        </div>
      )}
    </div>
  );
}
