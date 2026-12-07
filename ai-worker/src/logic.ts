/**
 * Pure parts of the meal-estimate proxy: request validation, the Claude
 * request it sends, and the rate-limit rules. No Cloudflare APIs here, so
 * vitest runs them directly.
 */

export const MODELS = ['claude-opus-5-5', 'claude-haiku-5-5'] as const;
export type Model = (typeof MODELS)[number];
export const DEFAULT_MODEL: Model = 'claude-opus-5-5';

export const LIMITS = {
  descriptionChars: 2000,
  notesChars: 1000,
  photos: 4,
  /** Base64 characters per photo (~150 KB of JPEG; the app sends ~30–50 KB). */
  photoBase64Chars: 200_000,
  deviceIdChars: 64,
} as const;

export interface EstimateRequest {
  deviceId: string;
  model: Model;
  description: string;
  notes: string;
  /** Base64 JPEG data, no data-URL prefix. */
  photos: string[];
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const DEVICE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function jpegBase64(dataUrl: unknown): string | null {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl);
  return m && BASE64.test(m[1]!) ? m[1]! : null;
}

/** Accepts only the shape the app sends; anything else is refused, not trimmed. */
export function parseEstimateRequest(raw: unknown): Parsed<EstimateRequest> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'bad-json' };
  const r = raw as Record<string, unknown>;
  if (typeof r.deviceId !== 'string' || !DEVICE_ID.test(r.deviceId)) return { ok: false, error: 'bad-device' };
  const model = r.model === undefined ? DEFAULT_MODEL : r.model;
  if (typeof model !== 'string' || !(MODELS as readonly string[]).includes(model)) {
    return { ok: false, error: 'bad-model' };
  }
  const description = typeof r.description === 'string' ? r.description : '';
  const notes = typeof r.notes === 'string' ? r.notes : '';
  if (description.length > LIMITS.descriptionChars || notes.length > LIMITS.notesChars) {
    return { ok: false, error: 'too-long' };
  }
  const rawPhotos = r.photos === undefined ? [] : r.photos;
  if (!Array.isArray(rawPhotos) || rawPhotos.length > LIMITS.photos) return { ok: false, error: 'bad-photos' };
  const photos: string[] = [];
  for (const p of rawPhotos) {
    const b = jpegBase64(p);
    if (!b || b.length > LIMITS.photoBase64Chars) return { ok: false, error: 'bad-photos' };
    photos.push(b);
  }
  if (!description.trim() && photos.length === 0) return { ok: false, error: 'empty' };
  return { ok: true, value: { deviceId: r.deviceId, model: model as Model, description, notes, photos } };
}

export const SYSTEM = [
  'You estimate the nutrition of one meal from a short description (usually Hebrew) and optional photos.',
  'Assume typical Israeli home and restaurant portions when amounts are not given.',
  'Return totals for the whole meal: kcal, protein, carbohydrate and fat in grams.',
  'List the foods you counted with the amount you assumed, item names in Hebrew.',
  'confidence: high when amounts are stated or clearly visible, low when you had to guess most portions.',
  'If the input contains no food at all, return zeros for every number and an empty items list.',
].join(' ');

export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'kcal', 'proteinG', 'carbsG', 'fatG', 'confidence'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'amount'],
        properties: { name: { type: 'string' }, amount: { type: 'string' } },
      },
    },
    kcal: { type: 'number' },
    proteinG: { type: 'number' },
    carbsG: { type: 'number' },
    fatG: { type: 'number' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
  },
} as const;

export function userText(req: Pick<EstimateRequest, 'description' | 'notes'>): string {
  const lines = [`What I ate: ${req.description.trim() || '(see photo)'}`];
  if (req.notes.trim()) lines.push(`Notes: ${req.notes.trim()}`);
  return lines.join('\n');
}

/** The Messages API body. Fixed prompt and schema: the proxy is not a general Claude endpoint. */
export function claudeBody(req: EstimateRequest): Record<string, unknown> {
  return {
    model: req.model,
    max_tokens: 2048,
    system: SYSTEM,
    // If the model declines, the server retries on its default fallback.
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          ...req.photos.map((data) => ({
            type: 'image',
            source: { type: 'base64', media_type: 'image/jpeg', data },
          })),
          { type: 'text', text: userText(req) },
        ],
      },
    ],
  };
}

// ----------------------------------------------------------------------------
// Rate limits
// ----------------------------------------------------------------------------

export interface Limits {
  perDevice: number;
  perIp: number;
  total: number;
  minGapMs: number;
}

export interface Counters {
  /** UTC day the counts belong to (yyyy-mm-dd). */
  day: string;
  devices: Record<string, number>;
  ips: Record<string, number>;
  total: number;
  lastAt: Record<string, number>;
}

export type LimitDecision =
  | { ok: true; next: Counters; remainingToday: number }
  | { ok: false; reason: 'gap' | 'device' | 'ip' | 'total'; retryAfterSec: number };

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function secondsToUtcMidnight(now: number): number {
  const d = new Date(now);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((midnight - now) / 1000));
}

export function emptyCounters(now: number): Counters {
  return { day: utcDay(now), devices: {}, ips: {}, total: 0, lastAt: {} };
}

/** May one more estimate start now? Counts it if so. Counters roll over at UTC midnight. */
export function decide(prev: Counters | undefined, deviceId: string, ip: string, now: number, limits: Limits): LimitDecision {
  const c = prev && prev.day === utcDay(now) ? prev : emptyCounters(now);
  const last = c.lastAt[deviceId];
  if (last !== undefined && now >= last && now - last < limits.minGapMs) {
    return { ok: false, reason: 'gap', retryAfterSec: Math.ceil((limits.minGapMs - (now - last)) / 1000) };
  }
  const device = c.devices[deviceId] ?? 0;
  const byIp = c.ips[ip] ?? 0;
  if (c.total >= limits.total) return { ok: false, reason: 'total', retryAfterSec: secondsToUtcMidnight(now) };
  if (device >= limits.perDevice) return { ok: false, reason: 'device', retryAfterSec: secondsToUtcMidnight(now) };
  if (byIp >= limits.perIp) return { ok: false, reason: 'ip', retryAfterSec: secondsToUtcMidnight(now) };
  const next: Counters = {
    day: c.day,
    devices: { ...c.devices, [deviceId]: device + 1 },
    ips: { ...c.ips, [ip]: byIp + 1 },
    total: c.total + 1,
    lastAt: { ...c.lastAt, [deviceId]: now },
  };
  return { ok: true, next, remainingToday: Math.min(limits.perDevice - device - 1, limits.total - c.total - 1) };
}

export function limitsFromEnv(env: Record<string, unknown>): Limits {
  const n = (k: string, d: number) => {
    const v = Number(env[k]);
    return Number.isFinite(v) && v >= 0 ? v : d;
  };
  return {
    perDevice: n('DAILY_PER_DEVICE', 30),
    perIp: n('DAILY_PER_IP', 60),
    total: n('DAILY_TOTAL', 300),
    minGapMs: n('MIN_GAP_SECONDS', 5) * 1000,
  };
}
