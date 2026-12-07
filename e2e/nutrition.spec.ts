import { test, expect, type Page } from '@playwright/test';
import { failOnConsoleErrors } from './helpers';

/**
 * Meal tracking: the marks, the meal sheet (text, photo, numbers), totals vs
 * targets, the user's own meal list, and that all of it survives a reload —
 * IndexedDB is the only copy.
 */

/** 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

const totals = (page: Page) => page.getByRole('region', { name: 'סיכום יומי' });
const mealRow = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `פרטי ארוחה: ${name}` }) });

async function openMeals(page: Page) {
  await page.goto('/#/');
  await page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name: 'תזונה' }).click();
  await expect(page).toHaveURL(/#\/nutrition/);
  await expect(page.getByRole('button', { name: 'פרטי ארוחה: בוקר' })).toBeVisible();
}

test('mark meals, fill one in, and it all survives a reload', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await openMeals(page);

  // Defaults, in order.
  const names = await page.getByRole('button', { name: /^פרטי ארוחה: / }).allTextContents();
  expect(names.join('|')).toMatch(/בוקר.*צהריים.*ערב/);

  // One-tap ✓ and ✗.
  await page.getByRole('button', { name: 'אכלתי: בוקר' }).click();
  await expect(mealRow(page, 'בוקר').getByRole('button', { name: 'נאכלה · לחץ לאיפוס' })).toBeVisible();
  await page.getByRole('button', { name: 'דילגתי: ערב' }).click();
  await expect(mealRow(page, 'ערב').getByRole('button', { name: 'סמן כנאכלה' })).toBeVisible();

  // Fill lunch: typing marks it eaten; numbers flow into the totals.
  await page.getByRole('button', { name: 'פרטי ארוחה: צהריים' }).click();
  await page.getByLabel('מה אכלת?').fill('חזה עוף, אורז וסלט');
  await page.getByLabel('קלוריות', { exact: true }).fill('650');
  await page.getByLabel('חלבון (ג׳)').fill('45');
  await expect(page.getByRole('radio', { name: 'אכלתי' })).toHaveAttribute('aria-checked', 'true');

  // A typo is refused with a message, and the stored 650 stays.
  await page.getByLabel('קלוריות', { exact: true }).fill('65000');
  await expect(page.getByText(/קלוריות מעל 5000/)).toBeVisible();
  await page.getByLabel('קלוריות', { exact: true }).fill('650');
  await expect(page.getByText(/קלוריות מעל 5000/)).toBeHidden();

  // Photo is shrunk and attached.
  await page.getByLabel('הוסף תמונה').setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('img', { name: 'תמונה 1' })).toBeVisible();
  await page.getByLabel('הערות').fill('שבע');
  await page.getByRole('button', { name: 'סיום' }).click();

  await expect(mealRow(page, 'צהריים')).toContainText('חזה עוף, אורז וסלט');
  await expect(totals(page)).toContainText('650');
  await expect(totals(page)).toContainText('45');
  // Breakfast is eaten without numbers: the total says it is partial.
  await expect(totals(page)).toContainText('ארוחה אחת בלי ערכים');

  await page.reload();
  await expect(mealRow(page, 'צהריים')).toContainText('חזה עוף, אורז וסלט');
  await expect(mealRow(page, 'בוקר').getByRole('button', { name: 'נאכלה · לחץ לאיפוס' })).toBeVisible();
  await expect(mealRow(page, 'ערב').getByRole('button', { name: 'סמן כנאכלה' })).toBeVisible();
  await page.getByRole('button', { name: 'פרטי ארוחה: צהריים' }).click();
  await expect(page.getByLabel('הערות')).toHaveValue('שבע');
  await expect(page.getByRole('img', { name: 'תמונה 1' })).toBeVisible();
  await page.getByRole('button', { name: 'סיום' }).click();

  // Clearing a mark asks first and keeps what was typed.
  await mealRow(page, 'צהריים').getByRole('button', { name: 'נאכלה · לחץ לאיפוס' }).click();
  await expect(page.getByText('הסימון יוסר. מה שכתבת והתמונות נשארים.')).toBeVisible();
  await page.getByRole('button', { name: 'אפס', exact: true }).click();
  await expect(mealRow(page, 'צהריים')).toContainText('חזה עוף, אורז וסלט');
  await expect(mealRow(page, 'צהריים').getByRole('button', { name: 'אכלתי: צהריים' })).toBeVisible();

  // Dashboard glance.
  await page.goto('/#/');
  const card = page.getByRole('link', { name: 'ארוחות היום — פתח' });
  await expect(card).toContainText('✓ בוקר');
  await expect(card).toContainText('✗ ערב');

  expect(errors).toEqual([]);
});

test('targets: refused out of range, saved, shown against the day', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await openMeals(page);
  await totals(page).getByRole('button', { name: 'הגדרת יעדים' }).click();

  // No profile yet: the suggestion names what is missing.
  await page.getByRole('button', { name: 'הצע לפי הפרופיל' }).click();
  await expect(page.getByText(/חסר: משקל גוף, גובה, שנת לידה, מין/)).toBeVisible();

  await page.getByLabel('יעד קלוריות').fill('200');
  await page.getByRole('button', { name: 'שמור', exact: true }).click();
  await expect(page.getByText('יעד קלוריות צריך להיות בין 800 ל-8000')).toBeVisible();

  await page.getByLabel('יעד קלוריות').fill('2500');
  await page.getByLabel('יעד חלבון').fill('160');
  await page.getByRole('button', { name: 'שמור', exact: true }).click();
  await expect(totals(page)).toContainText('/ 2500');
  await expect(totals(page)).toContainText('/ 160');

  await page.reload();
  await expect(totals(page)).toContainText('/ 2500');
  expect(errors).toEqual([]);
});

test('own meal list: add, rename, remove keeps a logged day', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await openMeals(page);

  // Log lunch today so removing it has history to keep.
  await page.getByRole('button', { name: 'אכלתי: צהריים' }).click();

  await page.getByRole('button', { name: 'ניהול ארוחות' }).click();
  await page.getByLabel('שם ארוחה חדשה').fill('אחרי אימון');
  await page.getByLabel('שעה לארוחה חדשה').fill('18:30');
  await page.getByRole('button', { name: 'הוסף ארוחה' }).click();
  await expect(page.getByLabel('שם הארוחה אחרי אימון')).toBeVisible();

  // Duplicate names are refused.
  await page.getByLabel('שם ארוחה חדשה').fill('בוקר');
  await page.getByRole('button', { name: 'הוסף ארוחה' }).click();
  await expect(page.getByText('כבר יש ארוחה בשם הזה')).toBeVisible();

  // Rename dinner.
  await page.getByLabel('שם הארוחה ערב').fill('ארוחת ערב');

  // Remove lunch (has a log today).
  await page.getByRole('button', { name: 'הסר: צהריים' }).click();
  await page.getByRole('button', { name: 'הסר', exact: true }).click();
  await expect(page.getByText('הוסרה מהרשימה · ההיסטוריה נשמרה')).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.getByRole('button', { name: 'פרטי ארוחה: אחרי אימון' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'פרטי ארוחה: ארוחת ערב' })).toBeVisible();
  // Today's lunch is still on today, flagged as removed.
  await expect(mealRow(page, 'צהריים')).toContainText('הוסרה מהרשימה');

  // Yesterday has no lunch row anymore.
  await page.getByRole('button', { name: 'יום קודם' }).click();
  await expect(page.getByRole('button', { name: 'פרטי ארוחה: צהריים' })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('button', { name: 'פרטי ארוחה: אחרי אימון' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('meals and supplements share the tab', async ({ page }) => {
  await openMeals(page);
  await page.getByRole('navigation', { name: 'ארוחות או תוספים' }).getByRole('link', { name: 'תוספים' }).click();
  await expect(page).toHaveURL(/#\/supplements/);
  await expect(page.getByRole('link', { name: 'תזונה' })).toHaveClass(/text-accent-text/);
});
