import { test, expect, type Page } from '@playwright/test';
import {
  BENCH,
  exerciseCard,
  failOnConsoleErrors,
  logSet,
  openWorkout,
  pickWorkout,
  tickButton,
  weightBox,
} from './helpers';

const summary = (page: Page) => page.getByLabel(`הצג סטים · ${BENCH}`);
const nameButton = (page: Page) =>
  exerciseCard(page).getByRole('button', { name: BENCH, exact: true });

test('a finished exercise stays folded after leaving the workout, and its name toggles it', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await openWorkout(page);
  // Unfinished: the name is not a control.
  await expect(nameButton(page)).toHaveCount(0);
  for (let set = 1; set <= 5; set++) await logSet(page, set, '60', '5');
  await expect(summary(page)).toBeVisible();

  // Out to another screen and back.
  await page.goto('/#/');
  await expect(page.getByText('המשך טיוטה')).toBeVisible();
  await page.goto('/#/workout');
  await pickWorkout(page, 'UA');
  await expect(summary(page)).toBeVisible();
  await expect(weightBox(page, 1)).toHaveCount(0);

  // A reload, too.
  await page.reload();
  await pickWorkout(page, 'UA');
  await expect(summary(page)).toBeVisible();

  // The name opens it and folds it again.
  await nameButton(page).click();
  await expect(weightBox(page, 1)).toHaveValue('60');
  await expect(nameButton(page)).toHaveAttribute('aria-expanded', 'true');
  await nameButton(page).click();
  await expect(summary(page)).toBeVisible();

  // Unticking a set makes it an unfinished exercise again.
  await nameButton(page).click();
  await tickButton(page, 5).click();
  await expect(nameButton(page)).toHaveCount(0);
  await expect(weightBox(page, 5)).toBeVisible();
  expect(errors).toEqual([]);
});
