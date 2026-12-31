import { afterEach, expect, it, vi } from 'vitest';
import { clearCsrfToken, generationGateway } from '../adapters/web-gateway-http.js';
import { submitVideo, uploadVideoReference, videoQuote } from './video-executor.js';

afterEach(() => { vi.unstubAllGlobals(); clearCsrfToken(); });
const assetId = `ocasset_${'a'.repeat(48)}`;
const state = { officialModels: { video: 'movie' }, prompt: 'lake', size: '1280x720', duration: 5 };
it('quotes, uploads local image bytes, accepts a 202 exactly once and cancels the remote run', async () => {
  const routes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    routes.push(url);
    const headers = new Headers(init.headers);
    expect(headers.has('Prefer')).toBe(false);
    expect(headers.get('X-CSRF-Token')).toBe('token');
    expect(headers.get('Idempotency-Key')).toBeTruthy();
    if (url.endsWith('/quotes')) return Response.json({ creditUnits: '2750000' });
    if (url.endsWith('/assets')) {
      expect(init.body).toBeInstanceOf(Blob);
      return Response.json({ assetId, expiresAt: '2030-01-01T00:00:00Z' });
    }
    if (url.endsWith('/cancel')) return Response.json({ state: 'canceled' });
    expect(JSON.parse(String(init.body))).toEqual({ model: 'movie', size: state.size, duration: 5, prompt: 'lake', images: [assetId] });
    return Response.json({ requestId: 'task', state: 'waiting_upstream' }, { status: 202 });
  });
  expect(await videoQuote({ model: 'movie', size: state.size, duration: 5 })).toBe(2.75);
  await submitVideo(state, 'one', new Blob(['image'], { type: 'image/webp' }));
  await submitVideo({ ...state, videoReferences: [{ role: 'image', assetId }] }, 'two');
  await generationGateway.cancel('task', 'cancel');
  expect(routes).toEqual(['/v1/video/quotes', '/v1/video/assets', '/v1/video/jobs', '/v1/video/jobs', '/v1/requests/task/cancel']);
});

it('rejects external references, invalid paths and images over 5 MiB before fetch', async () => {
  vi.stubGlobal('fetch', vi.fn());
  await expect(submitVideo({ ...state, videoReferences: [{ role: 'image', assetId: 'https://example.com/x' }] }, 'key')).rejects.toThrow();
  await expect(uploadVideoReference(new Blob([new Uint8Array(5242881)], { type: 'image/jpeg' }), 'key')).rejects.toThrow();
  expect(() => generationGateway.status('../other')).toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
