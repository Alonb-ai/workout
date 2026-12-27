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
  await expect(card).toContainText('אכלתי בוקר');
  await expect(card).toContainText('דילגתי ערב');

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
  await page.getByRole('button', { name: 'שמור יעדים', exact: true }).click();
  await expect(page.getByText('יעד קלוריות צריך להיות בין 800 ל-8000')).toBeVisible();

  await page.getByLabel('יעד קלוריות').fill('2500');
  await page.getByLabel('יעד חלבון').fill('160');
  await page.getByRole('button', { name: 'שמור יעדים', exact: true }).click();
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
  // A double tap adds once and shows no error over the new meal.
  await page.getByRole('button', { name: 'הוסף ארוחה' }).dblclick();
  await expect(page.getByLabel('שם הארוחה אחרי אימון')).toBeVisible();
  await expect(page.getByLabel('שם הארוחה אחרי אימון')).toHaveCount(1);
  await expect(page.getByText('כבר יש ארוחה בשם הזה')).toHaveCount(0);
  await expect(page.getByText('תנו שם לארוחה')).toHaveCount(0);
  await page.waitForTimeout(1100);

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

test('AI estimate via the Claude key: fills empty fields, marks them as estimates, keeps typed ones', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  const bodies: string[] = [];
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  await page.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    bodies.push(route.request().postData() ?? '');
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              items: [{ name: 'שקשוקה', amount: '2 ביצים' }],
              kcal: 420,
              proteinG: 22,
              carbsG: 18,
              fatG: 28,
              confidence: 'medium',
            }),
          },
        ],
      }),
    });
  });

  // Store a key (web build: Apple Intelligence is iPhone-only, so Claude runs).
  await page.goto('/#/settings');
  await expect(page.getByTestId('apple-status')).toHaveText(/רק באפליקציית האייפון/);
  await page.getByLabel('מפתח Claude API').fill('sk-ant-test-key');
  await page.getByRole('button', { name: 'שמור מפתח', exact: true }).click();
  await expect(page.getByRole('button', { name: 'מחק מפתח' })).toBeVisible();

  await openMeals(page);
  await page.getByRole('button', { name: 'פרטי ארוחה: בוקר' }).click();
  const estimate = page.getByRole('button', { name: /חשב ערכים/ });
  await expect(estimate).toBeDisabled(); // nothing to estimate from yet
  await page.getByLabel('מה אכלת?').fill('שקשוקה עם לחם');
  await page.getByLabel('חלבון (ג׳)').fill('30'); // the user's own number
  await estimate.click();
  // Typed protein exists: asked whether to replace it; keep it.
  await page.getByRole('button', { name: 'רק שדות ריקים' }).click();

  await expect(page.getByLabel('קלוריות', { exact: true })).toHaveValue('420');
  await expect(page.getByLabel('חלבון (ג׳)')).toHaveValue('30');
  await expect(page.getByTestId('estimate-note')).toContainText('הערכה של Claude');
  await expect(page.getByTestId('estimate-note')).toContainText('שקשוקה');
  await expect(page.getByText('≈ הערכה', { exact: true })).toHaveCount(3); // kcal, carbs, fat — not the typed protein
  expect(bodies[0]).toContain('שקשוקה עם לחם');
  expect(bodies[0]).toContain('claude-opus-5-5');

  // Correcting one estimated number confirms just that one.
  await page.getByLabel('פחמימות (ג׳)').fill('25');
  await expect(page.getByText('≈ הערכה', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'סיום' }).click();

  await expect(mealRow(page, 'בוקר')).toContainText('≈420 קק״ל');
  await expect(mealRow(page, 'בוקר')).not.toContainText('≈30');
  await expect(page.getByTestId('totals-estimated')).toBeVisible();

  // Survives a reload, marks and all.
  await page.reload();
  await expect(mealRow(page, 'בוקר')).toContainText('≈420 קק״ל');
  await page.getByRole('button', { name: 'פרטי ארוחה: בוקר' }).click();
  await expect(page.getByText('≈ הערכה', { exact: true })).toHaveCount(2);

  expect(errors).toEqual([]);
});

test('AI estimate without a key goes through the Iron Track service (mocked, never the real one)', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  const bodies: string[] = [];
  await page.route('https://iron-track-ai.*/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    bodies.push(route.request().postData() ?? '');
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({
        estimate: {
          items: [{ name: 'פסטה', amount: 'צלחת' }],
          kcal: 600,
          proteinG: 20,
          carbsG: 95,
          fatG: 14,
          confidence: 'medium',
        },
        model: 'claude-opus-5-5',
        remainingToday: 29,
      }),
    });
  });
  await openMeals(page);
  await page.getByRole('button', { name: 'פרטי ארוחה: ערב' }).click();
  await page.getByLabel('מה אכלת?').fill('פסטה');
  await page.getByRole('button', { name: /חשב ערכים/ }).click();
  await expect(page.getByLabel('קלוריות', { exact: true })).toHaveValue('600');
  expect(bodies).toHaveLength(1);
  const sent = JSON.parse(bodies[0]) as { description: string; deviceId: string };
  expect(sent.description).toBe('פסטה');
  expect(sent.deviceId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  expect(errors).toEqual([]);
});
