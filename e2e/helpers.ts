import { expect, type Page } from '@playwright/test';

/**
 * Shared E2E vocabulary. Every test gets a fresh browser context, so IndexedDB
 * starts empty and the app re-seeds the "תכנית לדוגמה · Upper/Lower" program on first paint.
 *
 * Controls are found by their Hebrew accessible names — the same strings a
 * VoiceOver user hears. If a selector here stops matching, that is usually a
 * real accessibility regression, not a test that needs loosening.
 */

/** UA, first exercise: 5 sets × 3-5 reps, barbell. */
export const BENCH = 'Barbell Bench Press';

export const weightBox = (page: Page, set: number, exercise = BENCH) =>
  page.getByLabel(`משקל · ${exercise} · סט ${set}`);

export const repsBox = (page: Page, set: number, exercise = BENCH) =>
  page.getByLabel(`חזרות · ${exercise} · סט ${set}`);

/** The ✓ button for a set. Its label changes with state, so match either form. */
export const tickButton = (page: Page, set: number, exercise = BENCH) =>
  page.getByLabel(new RegExp(`^(סמן|סמן לפי היעד|בטל סימון) · ${escapeRe(exercise)} · סט ${set}$`));

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Switch the logger to a workout ("חופשי" for freestyle) via the header's
 *  "החלף אימון" sheet. */
export async function pickWorkout(page: Page, code: string) {
  await page.getByRole('button', { name: 'החלף אימון' }).click();
  await page.getByRole('dialog').getByRole('button', { name: code, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

export async function openWorkout(page: Page, code = 'UA', firstExercise = BENCH) {
  await page.goto('/#/workout');
  await pickWorkout(page, code);
  await expect(page.getByRole('heading', { name: firstExercise })).toBeVisible();
}

/** The effort question that pops up when an exercise's last set is ticked. */
export const rpeDialog = (page: Page) =>
  page.getByRole('dialog').filter({ hasText: 'כמה קשה היה הסט האחרון?' });

/** Skip the effort question if this tick finished the exercise. */
export async function skipRpe(page: Page) {
  const dialog = rpeDialog(page);
  if (!(await dialog.isVisible())) return;
  await dialog.getByRole('button', { name: 'דלג' }).click();
  await expect(dialog).toHaveCount(0);
}

/** Fill weight+reps for one set row and tick it. Skips the RPE question. */
export async function logSet(
  page: Page,
  set: number,
  weight: string,
  reps: string,
  exercise = BENCH,
) {
  await weightBox(page, set, exercise).fill(weight);
  await repsBox(page, set, exercise).fill(reps);
  await tickButton(page, set, exercise).click();
  await skipRpe(page);
}

/** The logger card of one exercise. */
export const exerciseCard = (page: Page, exercise = BENCH) =>
  page.locator('.card', { has: page.getByRole('heading', { name: exercise, exact: true }) }).first();

/** Pick something from an exercise's ⋯ menu. */
export async function fromExerciseMenu(page: Page, item: string, exercise = BENCH) {
  await exerciseCard(page, exercise).getByLabel('פעולות').click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: item, exact: true })
    .or(dialog.getByRole('link', { name: item, exact: true }))
    .click();
}

/** Date the session, in the "החלף אימון" sheet. */
export async function setWorkoutDate(page: Page, date: string) {
  await page.getByRole('button', { name: 'החלף אימון' }).click();
  await page.getByLabel('תאריך האימון').fill(date);
  await page.getByRole('dialog').getByLabel('סגור').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Walk Finish & Save to a committed session. */
export async function finishAndSave(page: Page) {
  await skipRpe(page);
  await page.getByRole('button', { name: 'סיים אימון' }).click();
  await page.getByRole('button', { name: 'שמור אימון' }).click();
  await expect(page.getByText('האימון נשמר')).toBeVisible();
  await page.getByRole('button', { name: 'עבור להתקדמות' }).click();
}

/** Progress screen tab: 'סקירה' | 'תרגילים' | 'יומן'. */
export async function progressTab(page: Page, name: 'סקירה' | 'תרגילים' | 'יומן') {
  await page.getByRole('tablist', { name: 'תצוגה' }).getByRole('tab', { name, exact: true }).click();
}

/** Fail the test if the app logged anything to console.error during the run. */
export function failOnConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}
