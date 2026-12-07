import { describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { ensureSettings } from '@/db/seed';
import { estimateMeal, EstimateError } from './estimate';
import { aiDeviceId, makeProxyEstimator } from './proxyEstimator';

const INPUT = { description: 'ביצה קשה', notes: '', photos: [] };

function reply(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

const cfg = (url = 'https://proxy.test') => async () => ({ url, model: 'claude-haiku-5-5' as const, deviceId: async () => 'dev-12345678' });

describe('proxy estimator', () => {
  it('is unavailable without a proxy URL', async () => {
    expect(await makeProxyEstimator(cfg(''), reply(200, {})).available()).toBe(false);
  });

  it('posts the meal with the device id and model, and returns a validated estimate', async () => {
    const f = reply(200, {
      estimate: { items: [{ name: 'ביצה', amount: '1' }], kcal: 78, proteinG: 6.3, carbsG: 0.6, fatG: 5.3, confidence: 'high' },
      model: 'claude-haiku-5-5',
      remainingToday: 29,
    });
    const est = await estimateMeal(INPUT, [makeProxyEstimator(cfg(), f)]);
    expect(est.values.kcal).toBe(78);
    expect(est.info.source).toBe('ai-claude');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://proxy.test/estimate');
    expect(JSON.parse(init.body as string)).toMatchObject({ deviceId: 'dev-12345678', model: 'claude-haiku-5-5', description: 'ביצה קשה' });
  });

  it('turns the daily limit into a Hebrew message', async () => {
    const run = makeProxyEstimator(cfg(), reply(429, { error: 'rate-limited', reason: 'device', retryAfterSec: 100 })).run(INPUT);
    await expect(run).rejects.toThrow(/מכסה היומית/);
  });

  it('reports no connection when the request itself fails', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(makeProxyEstimator(cfg(), f).run(INPUT)).rejects.toThrow(/אין חיבור/);
  });

  it('refuses a malformed success body', async () => {
    await expect(makeProxyEstimator(cfg(), reply(200, { nope: 1 })).run(INPUT)).rejects.toBeInstanceOf(EstimateError);
  });
});

describe('aiDeviceId', () => {
  it('is created once and then kept', async () => {
    await ensureSettings();
    const a = await aiDeviceId();
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(await aiDeviceId()).toBe(a);
    expect((await db.settings.get('singleton'))?.aiDeviceId).toBe(a);
  });
});
