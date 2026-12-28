import { test, expect, type Page } from '@playwright/test';
import { failOnConsoleErrors, openWorkout } from './helpers';

/**
 * The music bar in the workout dock, against a fake Spotify API. Login itself
 * is native (iOS sign-in sheet), so a login is planted in IndexedDB.
 */

const ART = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#4a5b8c"/><circle cx="150" cy="150" r="80" fill="#e8c468"/></svg>`;

async function plantLogin(page: Page) {
  await page.goto('/#/');
  await expect(page.getByRole('navigation', { name: 'ניווט ראשי' })).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('iron-track');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('settings', 'readwrite');
          const store = tx.objectStore('settings');
          const get = store.get('singleton');
          get.onsuccess = () =>
            store.put({
              ...get.result,
              spotifyAuth: { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 },
            });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
}

/** A tiny player: two tracks, play/pause/next. `status` overrides every answer. */
async function fakeSpotify(
  page: Page,
  /** `lagMs`: how long the player keeps reporting the old track after a skip.
   *  `slowArt`: the second track's artwork never arrives. */
  override: { status?: number; lagMs?: number; slowArt?: boolean } = {},
) {
  const state = { playing: true, index: 0, commands: [] as string[] };
  const titles = ['Eye of the Tiger', 'שיר עם שם ארוך במיוחד שלא נכנס בשורה אחת'];
  await page.route('https://i.scdn.co/**', (r) =>
    override.slowArt && r.request().url().endsWith('/1') ? undefined : r.fulfill({ contentType: 'image/svg+xml', body: ART }),
  );
  await page.route('https://api.spotify.com/**', async (route) => {
    const req = route.request();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (override.status) return route.fulfill({ status: override.status, headers });
    if (req.method() !== 'GET') {
      const command = new URL(req.url()).pathname.split('/').pop() ?? '';
      state.commands.push(command);
      if (command === 'pause') state.playing = false;
      if (command === 'play') state.playing = true;
      if (command === 'next') setTimeout(() => (state.index = 1), override.lagMs ?? 0);
      return route.fulfill({ status: 204, headers });
    }
    return route.fulfill({
      headers,
      json: {
        is_playing: state.playing,
        progress_ms: 10_000,
        item: {
          name: titles[state.index],
          duration_ms: 240_000,
          artists: [{ name: 'Survivor' }],
          album: { images: [{ url: `https://i.scdn.co/image/${state.index}`, width: 300 }] },
          external_urls: { spotify: `https://open.spotify.com/track/${state.index + 1}` },
        },
        actions: { disallows: {} },
      },
    });
  });
  return state;
}

const bar = (page: Page) => page.getByRole('group', { name: 'נגן Spotify' });

test('shows the current track and controls it from the workout', async ({ page }) => {
  const errors = failOnConsoleErrors(page);
  const spotify = await fakeSpotify(page);
  await plantLogin(page);
  await openWorkout(page);

  await expect(bar(page).getByText('Eye of the Tiger')).toBeVisible();
  await expect(bar(page).getByRole('link')).toHaveAttribute('href', 'https://open.spotify.com/track/1');

  await bar(page).getByRole('button', { name: 'השהה מוזיקה' }).click();
  await expect(bar(page).getByRole('button', { name: 'נגן מוזיקה' })).toBeEnabled();
  await bar(page).getByRole('button', { name: 'נגן מוזיקה' }).click();
  await expect(bar(page).getByRole('button', { name: 'השהה מוזיקה' })).toBeEnabled();

  await bar(page).getByRole('button', { name: 'השיר הבא' }).click();
  await expect(bar(page).getByText(/שיר עם שם ארוך/)).toBeVisible();
  expect(spotify.commands).toEqual(['pause', 'play', 'next']);

  // The dock grew, but Finish & Save is still in reach.
  await expect(page.getByRole('button', { name: 'סיים ושמור' })).toBeInViewport();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(errors).toEqual([]);
});

test('without an active player it says what to do, and no login means no bar', async ({ page }) => {
  await openWorkout(page);
  await expect(bar(page)).toHaveCount(0);

  await fakeSpotify(page, { status: 404 });
  await plantLogin(page);
  await openWorkout(page);
  await expect(bar(page).getByText(/פתחו את Spotify/)).toBeVisible();
});

test('after a skip the bar follows Spotify even when it reports the change late', async ({ page }) => {
  await fakeSpotify(page, { lagMs: 1500 });
  await plantLogin(page);
  await openWorkout(page);
  await expect(bar(page).getByText('Eye of the Tiger')).toBeVisible();

  await bar(page).getByRole('button', { name: 'השיר הבא' }).click();
  await expect(bar(page).getByText(/שיר עם שם ארוך/)).toBeVisible({ timeout: 6000 });
  await expect(bar(page).locator('img')).toHaveAttribute('src', /image\/1$/);
});

test("the last track's artwork never stays next to the new title", async ({ page }) => {
  await fakeSpotify(page, { slowArt: true });
  await plantLogin(page);
  await openWorkout(page);
  const art = bar(page).locator('img');
  const painted = () => art.evaluate((i: HTMLImageElement) => i.currentSrc.replace(/.*\//, '') + ':' + (i.naturalWidth > 0));
  await expect.poll(painted).toBe('0:true');
  const before = await art.elementHandle();

  await bar(page).getByRole('button', { name: 'השיר הבא' }).click();
  await expect(bar(page).getByText(/שיר עם שם ארוך/)).toBeVisible();
  // A browser keeps painting an <img>'s old picture until the new one loads,
  // so the element itself has to be a new one.
  expect(await before?.evaluate((i) => i.isConnected)).toBe(false);
});
