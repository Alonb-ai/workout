import type { AppSettings } from '@/types';

/**
 * Id of the news in `WhatsNewModal`. Change it together with the content, and
 * everyone who already had the app sees the window once more. Leave it alone
 * for a release with nothing to tell.
 */
export const WHATS_NEW_ID = '2026-12-island';

/**
 * Once per device after an update, on the home screen only. Never for a new
 * user (seeding and onboarding mark it as seen) and never during a workout.
 * `undefined` = still loading.
 */
export function shouldShowWhatsNew(
  settings: AppSettings | undefined,
  where: { native: boolean; pathname: string; workoutOpen: boolean | undefined },
): boolean {
  return (
    where.native &&
    where.pathname === '/' &&
    where.workoutOpen === false &&
    settings !== undefined &&
    settings.showWelcome !== true &&
    settings.whatsNewSeen !== WHATS_NEW_ID
  );
}
