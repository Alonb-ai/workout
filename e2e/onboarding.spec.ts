import { test, expect } from '@playwright/test';
import { failOnConsoleErrors } from './helpers';

/**
 * A fresh install walks a new trainee through choosing and editing a plan, then
 * a short tour. The other specs skip this via the storageState flag in
 * playwright.config.ts; this one clears it.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('new trainee picks a preset, edits it, and lands on their own plan', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await page.goto('/#/');

  await page.getByRole('button', { name: 'בואו נבנה תכנית' }).click();
  await page.getByRole('radio', { name: '3' }).click();
  await page.getByRole('button', { name: /^דחיפה · משיכה · רגליים/ }).click();

  // Drop one exercise, add one from the catalog by its English name.
  await page.getByRole('button', { name: /^הסר פרפר במכונה · / }).click();
  await page.getByRole('button', { name: 'הוסף תרגיל' }).first().click();
  await page.getByLabel('חיפוש תרגיל').fill('dips');
  await page.getByRole('dialog').getByRole('button', { name: /^מקבילים/ }).first().click();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /^צור תכנית/ }).click();
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'הבא' }).click();
  await page.getByRole('button', { name: 'מתחילים' }).click();

  await expect(page.getByRole('dialog', { name: 'ברוכים הבאים' })).toHaveCount(0);
  await page.goto('/#/plan');
  await page.getByRole('button', { name: /^Aדחיפה/ }).click();
  await expect(page.getByText('מקבילים', { exact: true })).toBeVisible();
  await expect(page.getByText('פרפר במכונה')).toHaveCount(0);
  await expect(page.getByText('Barbell Bench Press')).toHaveCount(0);

  // Done for good: a reload does not bring the flow back.
  await page.reload();
  await expect(page.getByRole('button', { name: 'בואו נבנה תכנית' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('starting from scratch leaves one empty workout to fill in the plan screen', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('button', { name: 'בואו נבנה תכנית' }).click();
  await page.getByRole('button', { name: /בנייה מאפס/ }).click();
  await page.getByRole('button', { name: 'הוסף תרגיל' }).click();
  await page.getByLabel('חיפוש תרגיל').fill('לחיצת חזה במוט');
  await page.getByRole('dialog').getByRole('button', { name: /^לחיצת חזה במוט/ }).first().click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^צור תכנית/ }).click();
  await page.getByRole('button', { name: 'דלג' }).click();
  await expect(page.getByRole('dialog', { name: 'ברוכים הבאים' })).toHaveCount(0);
  await page.goto('/#/plan');
  await page.getByRole('button', { name: /^Aאימון A/ }).click();
  await expect(page.getByText('לחיצת חזה במוט')).toBeVisible();
});

test('the tour can be replayed from Settings', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('button', { name: 'בואו נבנה תכנית' }).click();
  await page.getByRole('button', { name: /^מתחילים · גוף מלא/ }).click();
  await page.getByRole('button', { name: /^צור תכנית/ }).click();
  await page.getByRole('button', { name: 'דלג' }).click();
  await expect(page.getByRole('dialog', { name: 'ברוכים הבאים' })).toHaveCount(0);
  await page.goto('/#/settings');
  await page.getByRole('link', { name: 'סיור באפליקציה' }).click();
  await expect(page.getByRole('heading', { name: 'מה עושים היום' })).toBeVisible();
  await page.getByRole('button', { name: 'דלג' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
});
