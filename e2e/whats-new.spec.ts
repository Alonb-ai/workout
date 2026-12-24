import { expect, test } from '@playwright/test';

/** Make Capacitor report the iOS app, where the window opens by itself. */
const asNativeApp = () => {
  (window as unknown as { CapacitorCustomPlatform: unknown }).CapacitorCustomPlatform = { name: 'ios', plugins: {} };
};

const dialog = (page: import('@playwright/test').Page) => page.getByRole('dialog').filter({ hasText: 'מה חדש' });

test("what's new opens once after an update and stays closed", async ({ page }) => {
  // First run in the browser: a database that predates the window.
  await page.goto('/');
  await expect(page.getByRole('navigation')).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('iron-track');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction('settings', 'readwrite').objectStore('settings');
          const get = store.get('singleton');
          get.onsuccess = () => {
            const { whatsNewSeen: _seen, showWelcome: _welcome, ...rest } = get.result as Record<string, unknown>;
            void _seen;
            void _welcome;
            store.put(rest).onsuccess = () => {
              open.result.close();
              resolve();
            };
          };
        };
      }),
  );
  await expect(dialog(page)).toHaveCount(0);

  await page.addInitScript(asNativeApp);
  await page.reload();
  await expect(dialog(page)).toBeVisible();
  for (const img of await dialog(page).getByRole('img').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  }
  await dialog(page).getByRole('button', { name: 'הבנתי' }).click();
  await expect(dialog(page)).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('navigation')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(dialog(page)).toHaveCount(0);
});

test("what's new can be read again from Settings", async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('link', { name: 'מה חדש' }).click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'הבנתי' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
});
