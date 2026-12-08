/**
 * Iron Track meal-estimate proxy.
 *
 *   POST /estimate  { deviceId, model?, description, notes?, photos?[] }
 *        → 200 { estimate: { items, kcal, proteinG, carbsG, fatG, confidence }, model, remainingToday }
 *        → 4xx/5xx { error, reason?, retryAfterSec? }
 *   GET  /health    → { ok, configured }
 *
 * The owner's Claude key is the ANTHROPIC_API_KEY secret and never leaves
 * this worker. The prompt and output schema are fixed here, so the endpoint
 * can only estimate meals, and every call passes the rate limiter first (per
 * device id, per IP, and a daily total across everyone). The device id is not
 * proof of anything — the IP and total caps, plus a spend limit on the key in
 * the Anthropic console, are what bound the bill.
 */

import { DurableObject } from 'cloudflare:workers';
import { claudeBody, decide, limitsFromEnv, parseEstimateRequest, type Counters, type LimitDecision } from './logic';

interface Env {
  ANTHROPIC_API_KEY?: string;
  /** Only for local tests against a mock; production leaves it unset. */
  ANTHROPIC_BASE_URL?: string;
  LIMITER: DurableObjectNamespace<RateLimiter>;
  DAILY_PER_DEVICE?: string;
  DAILY_PER_IP?: string;
  DAILY_TOTAL?: string;
  MIN_GAP_SECONDS?: string;
}

const MAX_BODY_BYTES = 1_200_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS, ...extra },
  });
}

/** Holds every counter in one place, so two requests can never both take the last slot. */
export class RateLimiter extends DurableObject<Env> {
  async check(deviceId: string, ip: string, now: number): Promise<LimitDecision> {
    const prev = await this.ctx.storage.get<Counters>('counters');
    const d = decide(prev, deviceId, ip, now, limitsFromEnv(this.env as unknown as Record<string, unknown>));
    if (d.ok) await this.ctx.storage.put('counters', d.next);
    return d;
  }
}

interface ClaudeResponse {
  model?: string;
  stop_reason?: string;
  content?: { type: string; text?: string }[];
}

async function estimate(req: Request, env: Env): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'not-configured' }, 503);
  const length = Number(req.headers.get('Content-Length') ?? '0');
  if (length > MAX_BODY_BYTES) return json({ error: 'too-large' }, 413);

  let raw: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return json({ error: 'too-large' }, 413);
    raw = JSON.parse(text);
  } catch {
    return json({ error: 'bad-json' }, 400);
  }
  const parsed = parseEstimateRequest(raw);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const input = parsed.value;

  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const limiter = env.LIMITER.get(env.LIMITER.idFromName('global'));
  const decision = await limiter.check(input.deviceId, ip, Date.now());
  if (!decision.ok) {
    return json(
      { error: 'rate-limited', reason: decision.reason, retryAfterSec: decision.retryAfterSec },
      429,
      { 'Retry-After': String(decision.retryAfterSec) },
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify(claudeBody(input)),
    });
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }
  if (!upstream.ok) {
    const s = upstream.status;
    // Logged for `wrangler tail`; the body never goes back to the client.
    console.warn('Claude error', s, (await upstream.text()).slice(0, 500));
    if (s === 401 || s === 403) return json({ error: 'upstream-auth' }, 502);
    if (s === 402) return json({ error: 'upstream-billing' }, 502);
    if (s === 429 || s === 529) return json({ error: 'upstream-busy' }, 503);
    return json({ error: 'upstream' }, 502);
  }
  const res = (await upstream.json()) as ClaudeResponse;
  if (res.stop_reason === 'refusal') return json({ error: 'refused' }, 422);
  const text = (res.content ?? []).flatMap((b) => (b.type === 'text' && b.text ? [b.text] : [])).join('');
  let result: unknown;
  try {
    result = JSON.parse(text);
  } catch {
    return json({ error: 'truncated' }, 502);
  }
  if (typeof result !== 'object' || result === null) return json({ error: 'invalid' }, 502);
  return json({ estimate: result, model: res.model ?? input.model, remainingToday: decision.remainingToday });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return json({ ok: true, service: 'iron-track-ai', configured: Boolean(env.ANTHROPIC_API_KEY) });
    }
    if (url.pathname === '/estimate' && req.method === 'POST') return estimate(req, env);
    return json({ error: 'not-found' }, 404);
  },
} satisfies ExportedHandler<Env>;
