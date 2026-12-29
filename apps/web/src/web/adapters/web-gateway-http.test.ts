import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { beforeEach as beforeBinaryTest } from 'vitest';
beforeBinaryTest(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
});
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ensureCsrfToken, idempotentCall, onAuthRequired, type IdempotentCallOptions } from './web-gateway-http.js';
import { clearCheckoutOperation, createCheckout, validCheckoutURL } from './web-billing.js';
import { fetchVoiceLanguages, voicePreviewURL } from './voice-previews.js';
import { trackEvent, trackPageView } from '../engine/ui/telemetry.js';

let requests: RequestInit[];
let replies: Response[];
let csrf: number;
let delays: number[];
const json = (status: number, code?: string, requestId = '') =>
  Response.json(code ? { error: { code } } : { done: true }, { status, headers: { 'X-Request-ID': requestId } });
const keys = () => requests.map(r => new Headers(r.headers).get('Idempotency-Key'));

function call(extra: Partial<IdempotentCallOptions<unknown>> = {}) {
  return idempotentCall({
    accountId: 'abc', operation: 'chat/completions', canonicalPayload: 'payload',
    buildRequest: () => ({ url: '/v1/chat/completions', body: 'payload' }),
    parseResponse: res => res.json(), ...extra
  });
}

beforeEach(async () => {
  csrf = 0;
  requests = [];
  replies = [];
  delays = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/csrf') return Response.json({ csrfToken: `token${++csrf}` });
    requests.push(init);
    return replies.shift() ?? json(200);
  }));
  vi.stubGlobal('setTimeout', (cb: () => void, ms: number) => {
    delays.push(ms);
    queueMicrotask(cb);
    return 1;
  });
  await ensureCsrfToken(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('hashes the account and payload, rotates call ids and coalesces concurrent CSRF refreshes', async () => {
  const original = fetch;
  let release!: () => void;
  const bothSent = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const response = original(url, init);
    if (requests.length === 2) release();
    await bothSent;
    return response;
  });
  replies.push(json(403, 'invalid_origin'), json(403, 'invalid_origin'));
  await Promise.all([call(), call()]);
  expect(csrf).toBe(2);
  expect(requests).toHaveLength(4);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc:payload'));
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  expect(new Set(keys())).toEqual(new Set([`web:chat_completions:${hex.slice(0, 24)}:a1`]));
  const ids = requests.map(r => new Headers(r.headers).get('X-OC-Call-ID'));
  expect(new Set(ids).size).toBe(4);
  expect(ids[0]).toMatch(/^[\da-f-]{14}4[\da-f-]{21}$/);
  expect(requests.every(r => r.credentials === 'same-origin')).toBe(true);
  expect(new Headers(requests[3]?.headers).get('X-CSRF-Token')).toBe('token2');
});

it('does not loop on invalid origin', async () => {
  replies.push(json(403, 'invalid_origin'), json(403, 'invalid_origin'));
  await expect(call()).rejects.toMatchObject({ status: 403 });
  expect(requests).toHaveLength(2);
});

it('rejects external request paths before transmitting credentials or tokens', async () => {
  await expect(call({ buildRequest: () => ({ url: 'https://other.invalid/v1/chat/completions', body: 'payload' }) }))
    .rejects.toMatchObject({ code: 'invalid_path' });
  expect(requests).toEqual([]);
});

it('reports exhausted concurrency retries without rotating the reservation', async () => {
  replies.push(json(429, 'browser_concurrency_limited'), json(429, 'browser_concurrency_limited'));
  await expect(call({ maxAttempts: 2 })).rejects.toMatchObject({
    status: 429, code: 'browser_concurrency_limited', retryable: true
  });
  expect(new Set(keys()).size).toBe(1);
});

it('polls a pending reservation ten times at 1500 ms without changing its key', async () => {
  replies.push(...Array.from({ length: 11 }, () => Response.json({ state: 'submitting' }, { status: 202 })));
  await expect(call()).rejects.toMatchObject({ code: 'poll_timeout' });
  expect(delays).toEqual(Array(10).fill(1500));
  expect(new Set(keys()).size).toBe(1);
});

it('backs off on the same key for pre-reservation throttles, even during polling', async () => {
  replies.push(json(202), json(429, 'browser_concurrency_limited', 'trace'), json(429, 'rate_limited', '  '));
  await call();
  expect(new Set(keys()).size).toBe(1);
  expect(delays[1]).toBeGreaterThanOrEqual(800);
  expect(delays[2]).toBeGreaterThanOrEqual(1600);
});

it.each([
  json(429, 'upstream_rejected'), json(429, 'rate_limited', 'real-id'),
  json(409, 'request_already_finished'), json(410, 'result_expired'),
  Response.json({ state: 'failed' }), Response.json({ billingState: 'released' }, { status: 500 })
])('rotates a terminal reservation after polling %#', async response => {
  replies.push(json(202), response);
  await call();
  expect(keys().map(key => key?.slice(-2))).toEqual(['a1', 'a1', 'a2']);
});

it('caps unknown-outcome rotation even for a larger retry budget', async () => {
  replies.push(json(503, 'request_outcome_unknown'), json(503, 'request_outcome_unknown'));
  await expect(call({ maxAttempts: 9 })).rejects.toMatchObject({ status: 503 });
  expect(requests).toHaveLength(2);
});

it('notifies on auth loss and propagates insufficient credits immediately', async () => {
  const handler = vi.fn();
  const unregister = onAuthRequired(handler);
  replies.push(json(402), json(401));
  await expect(call()).rejects.toMatchObject({ code: 'credits_insufficient' });
  await expect(call()).rejects.toMatchObject({ code: 'auth_required' });
  expect(handler).toHaveBeenCalledOnce();
  unregister();
  expect(delays).toEqual([]);
});

it('rejects wrong speech status, MIME, magic and truncated WAV before handing bytes to the parser', async () => {
  const parseResponse = vi.fn(async (res: Response) => res.blob());
  const speech = () => call({ operation: 'audio/speech', parseResponse });
  const wav = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'audio/wav' } });
  const valid = 'RIFF....WAVE' + '.'.repeat(33);
  replies.push(wav(valid, 201), new Response(valid), wav('.'.repeat(45)), wav(valid.slice(0, 44)), wav(valid));
  for (let i = 0; i < 4; i++) await expect(speech()).rejects.toThrow();
  await expect(speech()).resolves.toMatchObject({ size: 45 });
  expect(parseResponse).toHaveBeenCalledOnce();
});

it('returns the final WAV after a pending reservation, slot throttle and upstream rejection', async () => {
  const body = 'RIFF....WAVE' + '.'.repeat(33);
  replies.push(
    json(202), json(429, 'browser_concurrency_limited'), json(429, 'upstream_rejected'),
    new Response(body, { headers: { 'Content-Type': 'audio/wav' } })
  );
  const parseResponse = vi.fn((res: Response) => res.text());
  await expect(call({ operation: 'audio/speech', parseResponse })).resolves.toBe(body);
  expect(keys().map(key => key?.slice(-2))).toEqual(['a1', 'a1', 'a1', 'a2']);
  expect(parseResponse).toHaveBeenCalledOnce();
});

it.each([true, false])('reuses a checkout operation for 55 minutes with storage enabled = %s', async enabled => {
  const data = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => { if (enabled) data.set(key, value); else throw new Error(); },
    removeItem: (key: string) => data.delete(key)
  });
  const input = { accountId: String(enabled), planId: 'starter', currency: 'usd', locale: 'en' } as const;
  const now = vi.spyOn(Date, 'now').mockReturnValue(100);
  await createCheckout(input);
  if (enabled) expect(data.has('opencreator:web-checkout-op:true:starter:usd')).toBe(true);
  now.mockReturnValue(54 * 60_000);
  await createCheckout({ ...input, locale: 'zh' });
  now.mockReturnValue(55 * 60_000 + 100);
  await createCheckout(input);
  clearCheckoutOperation(input);
  await createCheckout(input);
  const bodies = requests.map(r => JSON.parse(String(r.body)));
  expect(bodies[1]).toEqual({ planId: 'starter', currency: 'usd', locale: 'zh', operationId: bodies[0].operationId,
    billingReturnUrl: `${location.origin}/app#/account?billing=return` });
  expect(new Set(bodies.map(b => b.operationId)).size).toBe(3);
});

it('only accepts Stripe Checkout or the local billing return URL', () => {
  const valid = (url: string) => validCheckoutURL(url, 'https://app.test');
  expect(valid('https://checkout.stripe.com/pay')).toBe(true);
  expect(valid('https://app.test/billing/return?ok=1')).toBe(true);
  for (const url of ['https://checkout.stripe.com.evil', 'blob:https://checkout.stripe.com/id',
    'https://x@checkout.stripe.com', 'https://app.test/', 'javascript:1']) {
    expect(valid(url)).toBe(false);
  }
});

it('caches public voice lists and escapes preview parameters', async () => {
  replies.push(Response.json({ voices: { a: ['en', 'en', 9, 'zh'] } }));
  await Promise.all([fetchVoiceLanguages('tts-1'), fetchVoiceLanguages('tts-1')]);
  expect(await fetchVoiceLanguages('tts-1')).toEqual({ a: ['en', 'zh'] });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.credentials).toBe('omit');
  expect(voicePreviewURL({ model: 'tts-1', voiceId: 'a&b', language: 'zh' })).toContain('voice=a%26b');
});

it('keeps task ids local, separates failure from success and caps video events at eleven', () => {
  vi.stubGlobal('location', { search: '?auth_popup=1' });
  trackPageView();
  expect(requests).toHaveLength(0);
  for (let n = 0; n < 3; n++) {
    trackEvent('private', 'web_export_mp4', 'failed');
    trackEvent('private', 'web_export_mp4', 'copy_mp4');
    trackEvent('private', 'web_segment_redub', 'shorten');
    trackEvent('private', 'web_export_srt', 'source');
    trackEvent('private', 'web_subtitle_edited', 'time');
  }
  expect(requests).toHaveLength(5);
  trackEvent('private', 'web_file_selected', 'audio');
  trackEvent('private', 'web_audio_extracted', 'wav');
  trackEvent('private', 'web_transcribe_start', '');
  trackEvent('private', 'web_transcribe_done', '');
  trackEvent('private', 'web_translate_done', '');
  trackEvent('private', 'web_paywall_402_open', 'stage:dubbing');
  trackEvent('private', 'web_paywall_resume_ok', 'starter');
  expect(requests).toHaveLength(11);
  trackEvent('other', 'web_export_mp4', 'burnin_mp4');
  expect(requests).toHaveLength(12);
  expect(requests[0]).toMatchObject({ credentials: 'omit', keepalive: true });
  expect(requests[0]?.body).not.toContain('private');
});
