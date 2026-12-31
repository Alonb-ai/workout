import { test, expect } from '@playwright/test';
import {
  BENCH,
  failOnConsoleErrors,
  finishAndSave,
  openWorkout,
  pickWorkout,
  repsBox,
  rpeDialog,
  tickButton,
  weightBox,
} from './helpers';

/** UA bench ships with 5 sets; tick them all without answering anything. */
async function finishBench(page: import('@playwright/test').Page) {
  for (let set = 1; set <= 5; set++) {
    await expect(rpeDialog(page)).toHaveCount(0); // never asked mid-exercise
    await weightBox(page, set).fill('60');
    await repsBox(page, set).fill('5');
    await tickButton(page, set).click();
  }
  await expect(rpeDialog(page)).toBeVisible();
}

test('finishing an exercise asks for RPE once; one tap stores it on the last set', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await openWorkout(page);
  await finishBench(page);

  await expect(rpeDialog(page)).toContainText('1 = קל מאוד');
  await expect(rpeDialog(page)).toContainText('10 = כשל');
  await rpeDialog(page).getByRole('button', { name: 'RPE 8', exact: true }).click();
  await expect(rpeDialog(page)).toHaveCount(0);

  // Un-ticking and re-ticking a rated set doesn't ask again.
  await page.getByLabel(`הצג סטים · ${BENCH}`).click();
  await tickButton(page, 5).click();
  await tickButton(page, 5).click();
  await expect(page.getByLabel(`הצג סטים · ${BENCH}`)).toContainText('RPE 8');
  await expect(rpeDialog(page)).toHaveCount(0);

  await page.waitForTimeout(700); // autosave debounce
  await page.reload();
  await pickWorkout(page, 'UA');
  // A finished exercise comes back folded.
  await page.getByLabel(`הצג סטים · ${BENCH}`).click();
  await expect(page.getByLabel(`ערוך RPE · ${BENCH} · סט 5`)).toHaveText('R8');
  await expect(page.getByLabel(`ערוך RPE · ${BENCH} · סט 4`)).toHaveCount(0);

  await finishAndSave(page);
  await page.getByRole('link', { name: /Upper A/ }).first().click();
  await expect(page.getByText('RPE 8', { exact: true })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the RPE question can be skipped, and the sets stay logged', async ({ page }) => {
  await openWorkout(page);
  await finishBench(page);
  await rpeDialog(page).getByRole('button', { name: 'דלג' }).click();
  await expect(rpeDialog(page)).toHaveCount(0);
  await expect(page.getByText('5 / 21 סטים')).toBeVisible();
  await expect(page.getByLabel(`הצג סטים · ${BENCH}`)).not.toContainText('RPE');
});
