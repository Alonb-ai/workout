import { describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { DEFAULT_SETTINGS, seedIfNeeded } from '@/db/seed';
import { finishOnboarding } from '@/db/startFresh';
import { exportAll, importAll } from '@/features/settings/backup';
import { updateSettings } from '@/hooks/useSettings';
import { WHATS_NEW_ID, shouldShowWhatsNew } from './whatsNew';

const home = { native: true, pathname: '/', workoutOpen: false };

describe("what's new", () => {
  it('shows once to someone who already had the app', () => {
    expect(shouldShowWhatsNew(DEFAULT_SETTINGS, home)).toBe(true);
    expect(shouldShowWhatsNew({ ...DEFAULT_SETTINGS, whatsNewSeen: 'older' }, home)).toBe(true);
    expect(shouldShowWhatsNew({ ...DEFAULT_SETTINGS, whatsNewSeen: WHATS_NEW_ID }, home)).toBe(false);
  });

  it('waits for the home screen, a closed workout and loaded data', () => {
    expect(shouldShowWhatsNew(DEFAULT_SETTINGS, { ...home, pathname: '/workout' })).toBe(false);
    expect(shouldShowWhatsNew(DEFAULT_SETTINGS, { ...home, workoutOpen: true })).toBe(false);
    expect(shouldShowWhatsNew(DEFAULT_SETTINGS, { ...home, workoutOpen: undefined })).toBe(false);
    expect(shouldShowWhatsNew(undefined, home)).toBe(false);
    expect(shouldShowWhatsNew(DEFAULT_SETTINGS, { ...home, native: false })).toBe(false);
  });

  it('never shows to a new user, during onboarding or after it', async () => {
    await db.settings.clear();
    await seedIfNeeded();
    expect(shouldShowWhatsNew(await db.settings.get('singleton'), home)).toBe(false);
    // Onboarding started on an older version and finished on this one.
    await updateSettings({ whatsNewSeen: undefined });
    expect(shouldShowWhatsNew(await db.settings.get('singleton'), home)).toBe(false);
    await finishOnboarding();
    expect(shouldShowWhatsNew(await db.settings.get('singleton'), home)).toBe(false);
  });

  it('a restored backup does not bring it back', async () => {
    await updateSettings({ whatsNewSeen: undefined });
    const old = JSON.parse(JSON.stringify(await exportAll())) as unknown;
    await updateSettings({ whatsNewSeen: WHATS_NEW_ID });
    await importAll(old);
    expect((await db.settings.get('singleton'))?.whatsNewSeen).toBe(WHATS_NEW_ID);
  });
});
