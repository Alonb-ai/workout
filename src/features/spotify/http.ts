import { CapacitorHttp } from '@capacitor/core';
import { isNativeApp } from '@/native/platform';

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PUT';
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  /** Parsed JSON, or null for an empty / non-JSON body. */
  data: unknown;
  retryAfterSec?: number;
}

export type Http = (req: HttpRequest) => Promise<HttpResponse>;

const TIMEOUT_MS = 15_000;

/** Player commands sometimes answer 200 with a body that isn't JSON. */
function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw ?? null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function retryAfter(v: string | null | undefined): number | undefined {
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * In the iOS app requests go through URLSession: the web view's origin is
 * capacitor://localhost, which leaves CORS (and reading Retry-After) up to
 * Spotify's servers. In a browser, plain fetch.
 */
export const http: Http = async ({ method, url, headers, body }) => {
  if (isNativeApp()) {
    const r = await CapacitorHttp.request({
      method,
      url,
      headers: headers ?? {},
      ...(body === undefined ? {} : { data: body }),
      connectTimeout: TIMEOUT_MS,
      readTimeout: TIMEOUT_MS,
    });
    return { status: r.status, data: parse(r.data), retryAfterSec: retryAfter(r.headers['retry-after']) };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { method, headers, body, signal: controller.signal });
    return {
      status: r.status,
      data: parse(await r.text()),
      retryAfterSec: retryAfter(r.headers.get('Retry-After')),
    };
  } finally {
    clearTimeout(timer);
  }
};
