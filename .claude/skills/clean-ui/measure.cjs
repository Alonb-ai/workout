/**
 * Measures the clean-ui rules on the running app, so a cleanup can loop
 * against numbers: change, measure, review, fix.
 *
 *   npm run dev
 *   node .claude/skills/clean-ui/measure.cjs <backup.json> [out.json] [--now=2026-11-25T18:10:00+02:00] [--shots=dir]
 *
 * <backup.json> is an app export; an empty database measures nothing useful.
 * Counts what is rendered on an iPhone viewport, one row per screen.
 */
const fs = require('fs');
const { chromium, devices } = require('playwright');

const args = process.argv.slice(2);
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const [backup, out] = args.filter((a) => !a.startsWith('--'));
if (!backup) throw new Error('usage: measure.cjs <backup.json> [out.json] [--now=] [--shots=]');
const BASE = opt('base') ?? 'http://localhost:5173';
const now = opt('now');
const shots = opt('shots');

/** Runs in the page. */
function collect() {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0';
  };
  const chroma = (css) => {
    const m = css.match(/rgba?\(([^)]+)\)/g) ?? [];
    return m.some((c) => {
      const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number);
      return a > 0.02 && Math.max(r, g, b) - Math.min(r, g, b) > 60;
    });
  };
  const all = [...document.querySelectorAll('#root *, [role=dialog] *')].filter(visible);
  const text = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
  const texts = all.filter((el) => text(el) && !el.closest('svg, nav[aria-label="ניווט ראשי"]'));
  const body = texts.map(text).join(' ');
  const sizes = [...new Set(texts.map((el) => parseFloat(getComputedStyle(el).fontSize)))].sort((a, b) => a - b);
  const count = (f) => all.filter(f).length;
  return {
    words: body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length,
    controls: count((el) => el.matches('button, a, input, textarea, select') && !el.closest('nav[aria-label="ניווט ראשי"]')),
    sizes: sizes.length,
    sizeList: sizes.join('/'),
    stripes: count((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return s.position === 'absolute' && r.width <= 5 && r.height >= 16 && s.backgroundColor !== 'rgba(0, 0, 0, 0)';
    }),
    glow: count((el) => {
      const s = getComputedStyle(el).boxShadow;
      return s !== 'none' && chroma(s);
    }),
    gradients: count((el) => {
      const s = getComputedStyle(el).backgroundImage;
      return s.includes('gradient') && chroma(s);
    }),
    kickers: [...document.querySelectorAll('h1, h2')].filter((h) => {
      const p = h.previousElementSibling ?? (h.parentElement.children.length <= 2 ? h.parentElement.previousElementSibling : null);
      return visible(h) && p && p.tagName === 'P' && parseFloat(getComputedStyle(p).fontSize) < parseFloat(getComputedStyle(h).fontSize);
    }).length,
    symbols: (body.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}←→▲▼§¶]/gu) ?? []).length,
    badges: count((el) => el.classList.contains('chip')),
    cut: count((el) => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1),
    latinUnits: (body.match(/kg|cm\b/g) ?? []).length,
    height: Math.round(document.documentElement.scrollHeight),
  };
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const ctx = await browser.newContext({
    ...devices['iPhone 13'],
    deviceScaleFactor: 1.5,
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    storageState: { cookies: [], origins: [{ origin: BASE, localStorage: [{ name: 'irontrack.e2e.skipOnboarding', value: '1' }] }] },
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  if (now) await page.clock.install({ time: new Date(now) });
  const go = async (hash) => {
    await page.goto(`${BASE}/#${hash}`);
    await page.waitForTimeout(700);
  };
  const result = {};
  const measure = async (name) => {
    result[name] = await page.evaluate(collect);
    if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  };

  await go('/settings');
  await page.locator('input[type=file]').setInputFiles(backup);
  await page.getByRole('button', { name: /ייבא והחלף|החלף את כל הנתונים/ }).click();
  await page.waitForTimeout(2000);

  await go('/nutrition');
  await page.getByRole('button', { name: 'אכלתי: בוקר' }).click();
  await page.getByRole('button', { name: 'דילגתי: ערב' }).click();
  await page.waitForTimeout(300);
  await measure('nutrition');
  for (const [name, hash] of [['dashboard', '/'], ['workout', '/workout'], ['supplements', '/supplements'], ['progress', '/progress'], ['progress-exercises', '/progress?tab=exercises'], ['journal', '/progress?tab=journal']]) {
    await go(hash);
    await measure(name);
  }
  await page.locator('a[href*="/progress/session/"]').first().click();
  await page.waitForTimeout(700);
  await measure('session');
  await go('/progress?tab=exercises');
  await page.locator('a[href*="/history"]').first().click();
  await page.waitForTimeout(700);
  await measure('exercise-history');
  await go('/progress/week');
  await page.getByRole('button', { name: 'שבוע קודם' }).click();
  await page.waitForTimeout(400);
  await measure('week');
  await go('/plan');
  await page.getByRole('button', { name: /דחיפה/ }).first().click().catch(() => {});
  await page.waitForTimeout(400);
  await measure('plan');
  for (const s of ['body', 'settings']) {
    await go(`/${s}`);
    await measure(s);
  }
  // Mid-workout, last: it leaves a draft behind.
  await go('/workout');
  await page.getByRole('button', { name: /^סמן לפי היעד/ }).first().click();
  await page.waitForTimeout(500);
  await measure('workout-active');
  await browser.close();

  console.table(result);
  if (out) fs.writeFileSync(out, JSON.stringify(result, null, 1));
})();
