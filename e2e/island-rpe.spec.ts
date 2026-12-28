import { expect, test } from '@playwright/test';
import { BENCH, openWorkout, rpeDialog } from './helpers';

/** The iOS app's native inbox, where sets ticked on the Dynamic Island land. */
const fakeInbox = () => {
  const w = window as unknown as Record<string, unknown>;
  let entries: { id: string; json: string }[] = [];
  let notify = () => {};
  w.CapacitorCustomPlatform = { name: 'ios', plugins: {} };
  w.Capacitor = {
    PluginHeaders: [
      {
        name: 'WatchBridge',
        methods: [
          ...['status', 'readInbox', 'ack', 'updatePack'].map((name) => ({ name, rtype: 'promise' })),
          { name: 'addListener', rtype: 'callback' },
        ],
      },
    ],
    nativePromise: async (_plugin: string, method: string, options?: { ids: string[] }) => {
      if (method === 'readInbox') return { entries };
      if (method === 'ack') entries = entries.filter((e) => !options!.ids.includes(e.id));
      return { supported: false };
    },
    nativeCallback: (_plugin: string, _method: string, _options: unknown, callback: () => void) => {
      notify = callback;
      return 'inbox';
    },
  };
  w.islandTick = (event: { id: string }) => {
    entries.push({ id: event.id, json: JSON.stringify(event) });
    notify();
  };
};

async function tickOnIsland(page: import('@playwright/test').Page, setIndex: number, rpe?: number) {
  await page.evaluate(
    async ({ name, setIndex, rpe }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('iron-track');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => resolve(open.result);
      });
      const all = <T>(table: string) =>
        new Promise<T[]>((resolve) => {
          const get = db.transaction(table).objectStore(table).getAll();
          get.onsuccess = () => resolve(get.result as T[]);
        });
      const workout = (await all<{ id: string; code: string }>('workouts')).find((x) => x.code === 'UA')!;
      const groups = (await all<{ id: string; workoutId: string }>('muscleGroups')).filter((g) => g.workoutId === workout.id);
      const exercise = (await all<{ id: string; name: string; muscleGroupId: string }>('exercises')).find(
        (x) => x.name === name && groups.some((g) => g.id === x.muscleGroupId),
      )!;
      db.close();
      (window as unknown as { islandTick: (e: object) => void }).islandTick({
        v: 1,
        id: `${setIndex}-${rpe ?? 'tick'}`,
        at: Date.now(),
        workoutId: workout.id,
        exerciseId: exercise.id,
        exerciseName: name,
        setIndex,
        done: true,
        weight: 60,
        reps: 5,
        ...(rpe !== undefined ? { rpe } : {}),
      });
    },
    { name: BENCH, setIndex, rpe },
  );
}

test('an exercise finished on the Dynamic Island asks for RPE in the app', async ({ page }) => {
  await page.addInitScript(fakeInbox);
  await openWorkout(page);
  for (let i = 0; i < 4; i++) await tickOnIsland(page, i);
  await expect(page.getByText('4 / 21 סטים')).toBeVisible();
  await expect(rpeDialog(page)).toHaveCount(0);

  await tickOnIsland(page, 4);
  await expect(rpeDialog(page)).toContainText(BENCH);
  await rpeDialog(page).getByRole('button', { name: 'RPE 7', exact: true }).click();
  await expect(rpeDialog(page)).toHaveCount(0);
  await page.waitForTimeout(700); // autosave debounce
  await page.reload();
  await openWorkout(page);
  // A finished exercise comes back folded, with its rating on the summary line.
  await expect(page.getByLabel(`הצג סטים · ${BENCH}`)).toContainText('RPE 7');
  await expect(rpeDialog(page)).toHaveCount(0);
});

test('the question closes when it is skipped on the island', async ({ page }) => {
  await page.addInitScript(fakeInbox);
  await openWorkout(page);
  for (let i = 0; i < 5; i++) await tickOnIsland(page, i);
  await expect(rpeDialog(page)).toBeVisible();
  await tickOnIsland(page, 4, 0);
  await expect(rpeDialog(page)).toHaveCount(0);
  await expect(page.getByText('5 / 21 סטים')).toBeVisible();
});
