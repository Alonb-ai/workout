import { db } from '@/db/db';
import type { ClaudeEstimateModel } from '@/types';
import { EstimateError, type EstimateInput, type Estimator, type RawEstimate } from './estimate';

/**
 * Estimates through Iron Track's own proxy (`ai-worker/`, a Cloudflare Worker
 * that holds the owner's Claude key as a secret and rate-limits every device).
 * Nothing secret is in the app: only the proxy's public URL. Chosen by the
 * owner 2026-12-07 over building a key into the app.
 */

/** Public URL of the deployed worker. Override per build with VITE_AI_PROXY_URL. */
export const AI_PROXY_URL: string = (
  import.meta.env.VITE_AI_PROXY_URL ?? 'https://iron-track-ai.abazak.workers.dev'
).replace(/\/+$/, '');

const TIMEOUT_MS = 60_000;

/** Anonymous id the proxy counts this device's daily estimates by. Created once. */
export async function aiDeviceId(): Promise<string> {
  return db.transaction('rw', db.settings, async () => {
    const s = await db.settings.get('singleton');
    if (s?.aiDeviceId) return s.aiDeviceId;
    const id = crypto.randomUUID();
    await db.settings.update('singleton', { aiDeviceId: id });
    return id;
  });
}

interface ProxyError {
  error?: string;
  reason?: string;
  retryAfterSec?: number;
}

/** The proxy's error codes, worded for the person. */
export function proxyErrorMessage(status: number, body: ProxyError): EstimateError {
  switch (body.error) {
    case 'rate-limited':
      if (body.reason === 'gap') return new EstimateError('רגע — אפשר לבקש הערכה נוספת בעוד כמה שניות', 'failed');
      if (body.reason === 'total' || body.reason === 'ip') {
        return new EstimateError('הגענו למכסת ההערכות של היום. אפשר שוב מחר, או להזין ערכים ידנית', 'failed');
      }
      return new EstimateError('הגעת למכסה היומית של הערכות AI. אפשר שוב מחר, או להזין ערכים ידנית', 'failed');
    case 'refused':
      return new EstimateError('Claude סירב להעריך את הארוחה הזאת', 'failed');
    case 'truncated':
    case 'invalid':
      return new EstimateError('התשובה מ-Claude לא תקינה — נסו שוב', 'invalid');
    case 'upstream-busy':
      return new EstimateError('Claude עמוס כרגע — נסו שוב בעוד רגע', 'failed');
    case 'empty':
      return new EstimateError('כתבו מה אכלתם או הוסיפו תמונה', 'empty');
    case 'too-long':
    case 'too-large':
    case 'bad-photos':
      return new EstimateError('התיאור או התמונות גדולים מדי להערכה', 'failed');
    default:
      return new EstimateError(
        status >= 500 ? 'שירות ההערכה לא זמין כרגע — נסו שוב מאוחר יותר' : 'ההערכה נכשלה — נסו שוב',
        'failed',
      );
  }
}

export function makeProxyEstimator(
  getConfig: () => Promise<{ url: string; model?: ClaudeEstimateModel; deviceId: () => Promise<string> }>,
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): Estimator {
  return {
    id: 'ai-claude',
    available: async () => {
      const { url } = await getConfig();
      return Boolean(url) && (typeof navigator === 'undefined' || navigator.onLine !== false);
    },
    run: async (input: EstimateInput): Promise<RawEstimate> => {
      const { url, model, deviceId } = await getConfig();
      if (!url) throw new EstimateError('שירות ההערכה לא מוגדר בגרסה הזו', 'failed');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetchImpl(`${url}/estimate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: await deviceId(),
            ...(model ? { model } : {}),
            description: input.description,
            notes: input.notes,
            photos: input.photos.slice(0, 4),
          }),
          signal: controller.signal,
        });
      } catch {
        throw new EstimateError('אין חיבור לשירות ההערכה — בדקו את האינטרנט ונסו שוב', 'failed');
      } finally {
        clearTimeout(timer);
      }
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) throw proxyErrorMessage(res.status, (body ?? {}) as ProxyError);
      const b = body as { estimate?: unknown; model?: unknown } | null;
      if (!b || typeof b.estimate !== 'object' || b.estimate === null) {
        throw new EstimateError('התשובה משירות ההערכה לא תקינה', 'invalid');
      }
      return { ...(b.estimate as RawEstimate), model: b.model };
    },
  };
}
