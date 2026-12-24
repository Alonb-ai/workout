import { test, expect } from '@playwright/test';
import { failOnConsoleErrors, openWorkout, pickWorkout } from './helpers';

/** Tapping the iOS Live Activity lands on `/workout?w=<id>`. */
test('a workout link opens that workout, also over another one, and lets go of it', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  await openWorkout(page);
  const picker = page.getByRole('button', { name: 'החלף אימון' });
  await pickWorkout(page, 'LA');
  await expect(picker).toContainText('LA');

  const id = await page.evaluate(async () => {
    const open = indexedDB.open((await indexedDB.databases()).find((d) => d.name && !d.name.startsWith('workbox'))!.name!);
    const db = await new Promise<IDBDatabase>((ok) => (open.onsuccess = () => ok(open.result)));
    const req = db.transaction('workouts').objectStore('workouts').getAll();
    const rows = await new Promise<{ id: string; code: string }[]>((ok) => (req.onsuccess = () => ok(req.result)));
    db.close();
    return rows.find((w) => w.code === 'UA')!.id;
  });
  await page.evaluate((w) => (window.location.hash = `/workout?w=${w}`), id);
  await expect(picker).toContainText('UA');
  await expect(page).toHaveURL(/#\/workout$/);

  await pickWorkout(page, 'LA');
  await expect(picker).toContainText('LA');
  expect(errors).toEqual([]);
});
