import { afterEach, expect, it, vi } from 'vitest';
import { clearCsrfToken, generationGateway } from '../adapters/web-gateway-http.js';
import { submitVideo, uploadVideoReference, videoQuote } from './video-executor.js';

afterEach(() => { vi.unstubAllGlobals(); clearCsrfToken(); });
const assetId = `ocasset_${'a'.repeat(48)}`;
const requestId = `ocreq_${'b'.repeat(48)}`;
const state = { officialModels: { video: 'movie' }, prompt: 'lake', size: '720p@16:9', duration: 5, generateAudio: false };
const settings = { model: 'movie', size: state.size, duration: 5, generate_audio: false };
it('quotes, uploads local image bytes, accepts a 202 exactly once and cancels the remote run', async () => {
  const routes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    routes.push(url);
    const headers = new Headers(init.headers);
    expect(headers.has('Prefer')).toBe(false);
    expect(headers.get('X-CSRF-Token')).toBe('token');
    expect(headers.get('Idempotency-Key')).toBeTruthy();
    if (url.endsWith('/quotes')) {
      expect(JSON.parse(String(init.body))).toEqual({ ...settings, prompt: expect.stringMatching(/\S/) });
      return Response.json({ model: 'movie', priceVersion: 'release', quotedUnits: '2750001' });
    }
    if (url.endsWith('/assets')) {
      expect(init.body).toBeInstanceOf(Blob);
      expect(headers.get('Content-Type')).toBe('image/webp');
      return Response.json({ assetId, mime: 'image/webp', size: 5, expiresAt: '2030-01-01T00:00:00Z' });
    }
    if (url.endsWith('/cancel')) return Response.json({ ok: true });
    expect(JSON.parse(String(init.body))).toEqual({ ...settings, prompt: 'lake', images: [assetId] });
    return Response.json({ requestId, state: 'submitting', billingState: 'reserved', errorCode: '',
      phase: 'queued', status: 'queued', progress: null, quotedUnits: '2750001', pollAfterMs: 12000 }, { status: 202 });
  });
  expect(await videoQuote(settings)).toBe(2.750001);
  await submitVideo(state, 'one', new Blob(['image'], { type: 'image/webp' }));
  await submitVideo({ ...state, videoReferences: [{ role: 'image', assetId }] }, 'two');
  expect(await generationGateway.cancel(requestId, 'cancel')).toEqual({ ok: true });
  expect(routes).toEqual(['/v1/video/quotes', '/v1/video/assets', '/v1/video/jobs', '/v1/video/jobs', `/v1/requests/${requestId}/cancel`]);
});

it('preserves same-origin MP4 range responses and gateway error codes', async () => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(init.credentials).toBe('same-origin');
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (url.endsWith('/cancel')) return Response.json({ error: { code: 'request_in_progress' } }, { status: 409 });
    expect(url).toBe(`/v1/requests/${requestId}/result`);
    return new Response('mp4', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  });
  expect((await generationGateway.download(requestId)).status).toBe(206);
  await expect(generationGateway.cancel(requestId, 'key')).rejects.toMatchObject({ status: 409, code: 'request_in_progress' });
});

it('rejects external references, invalid paths and images over 5 MiB before fetch', async () => {
  vi.stubGlobal('fetch', vi.fn());
  await expect(submitVideo({ ...state, videoReferences: [{ role: 'image', assetId: 'https://example.com/x' }] }, 'key')).rejects.toThrow();
  await expect(uploadVideoReference(new Blob([new Uint8Array(5242881)], { type: 'image/jpeg' }), 'key')).rejects.toThrow();
  expect(() => generationGateway.status('../other')).toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
