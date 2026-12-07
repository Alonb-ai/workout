import { describe, expect, it } from 'vitest';
import { claudeBody, decide, emptyCounters, limitsFromEnv, parseEstimateRequest, type Limits } from './logic';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const L: Limits = { perDevice: 3, perIp: 5, total: 8, minGapMs: 5000 };
const T0 = Date.UTC(2026, 11, 7, 10, 0, 0);

describe('parseEstimateRequest', () => {
  const ok = { deviceId: 'dev-12345678', description: 'חביתה ולחם', notes: '', photos: [] };
  it('accepts the app shape and defaults the model', () => {
    const r = parseEstimateRequest(ok);
    expect(r.ok && r.value.model).toBe('claude-opus-5-5');
  });
  it('accepts a photo-only meal, as base64 without the prefix', () => {
    const r = parseEstimateRequest({ ...ok, description: '', photos: [JPEG] });
    expect(r.ok && r.value.photos).toEqual(['/9j/4AAQSkZJRg==']);
  });
  it('refuses what it should', () => {
    expect(parseEstimateRequest(null)).toEqual({ ok: false, error: 'bad-json' });
    expect(parseEstimateRequest({ ...ok, deviceId: 'x' })).toMatchObject({ error: 'bad-device' });
    expect(parseEstimateRequest({ ...ok, model: 'claude-other' })).toMatchObject({ error: 'bad-model' });
    expect(parseEstimateRequest({ ...ok, description: 'a'.repeat(2001) })).toMatchObject({ error: 'too-long' });
    expect(parseEstimateRequest({ ...ok, photos: ['data:image/png;base64,AAAA'] })).toMatchObject({ error: 'bad-photos' });
    expect(parseEstimateRequest({ ...ok, photos: [JPEG, JPEG, JPEG, JPEG, JPEG] })).toMatchObject({ error: 'bad-photos' });
    expect(parseEstimateRequest({ ...ok, description: '  ' })).toMatchObject({ error: 'empty' });
  });
});

describe('claudeBody', () => {
  it('uses the fixed prompt and schema, images before the text', () => {
    const r = parseEstimateRequest({ deviceId: 'dev-12345678', description: 'סלט', notes: 'בלי שמן', photos: [JPEG] });
    if (!r.ok) throw new Error('parse');
    const b = claudeBody(r.value) as { system: string; messages: { content: { type: string; text?: string }[] }[] };
    expect(b.system).toContain('nutrition');
    expect(b.messages[0]!.content.map((c) => c.type)).toEqual(['image', 'text']);
    expect(b.messages[0]!.content[1]!.text).toBe('What I ate: סלט\nNotes: בלי שמן');
  });
});

describe('decide', () => {
  it('counts per device and stops at the device limit until UTC midnight', () => {
    let c = emptyCounters(T0);
    for (let i = 0; i < 3; i++) {
      const d = decide(c, 'a', '1.1.1.1', T0 + i * 10_000, L);
      if (!d.ok) throw new Error('should pass');
      c = d.next;
    }
    const blocked = decide(c, 'a', '1.1.1.1', T0 + 60_000, L);
    expect(blocked).toMatchObject({ ok: false, reason: 'device' });
    expect(decide(c, 'a', '1.1.1.1', Date.UTC(2026, 11, 8, 0, 0, 1), L).ok).toBe(true);
  });
  it('enforces the gap between two calls from one device only', () => {
    const d1 = decide(undefined, 'a', 'ip', T0, L);
    if (!d1.ok) throw new Error('first');
    expect(decide(d1.next, 'a', 'ip', T0 + 1000, L)).toMatchObject({ ok: false, reason: 'gap', retryAfterSec: 4 });
    expect(decide(d1.next, 'b', 'ip', T0 + 1000, L).ok).toBe(true);
  });
  it('caps an IP across device ids, and everyone together', () => {
    let c = emptyCounters(T0);
    for (let i = 0; i < 5; i++) {
      const d = decide(c, `dev${i}`, 'same-ip', T0, L);
      if (!d.ok) throw new Error('pass');
      c = d.next;
    }
    expect(decide(c, 'dev9', 'same-ip', T0, L)).toMatchObject({ ok: false, reason: 'ip' });
    for (let i = 0; i < 3; i++) {
      const d = decide(c, `x${i}`, `ip${i}`, T0, L);
      if (!d.ok) throw new Error('pass');
      c = d.next;
    }
    expect(decide(c, 'y', 'other', T0, L)).toMatchObject({ ok: false, reason: 'total' });
  });
  it('reads limits from vars, with defaults', () => {
    expect(limitsFromEnv({ DAILY_PER_DEVICE: '10' })).toEqual({ perDevice: 10, perIp: 60, total: 300, minGapMs: 5000 });
  });
});
