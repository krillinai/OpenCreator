import { afterEach, expect, it, vi } from 'vitest';
import { createImageExecutor } from './image-executor.js';
import { clearCsrfToken } from '../adapters/web-gateway-http.js';

afterEach(() => { vi.unstubAllGlobals(); clearCsrfToken(); });
const state = { prompt: 'lake', officialModels: { image: 'image-model' }, aspectRatio: '3:2' };
it('limits four synchronous candidates to two slots and drops base64 after decoding', async () => {
  let active = 0, peak = 0;
  const keys = new Set<string>();
  const decode = fetch;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.startsWith('data:')) return decode(url);
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    expect(url).toBe('/v1/images/generations');
    const headers = new Headers(init.headers);
    expect(headers.get('X-CSRF-Token')).toBe('token');
    expect(headers.has('Prefer')).toBe(false);
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(String(init.body))).toEqual({ model: 'image-model', prompt: 'lake', n: 1, aspect_ratio: '3:2' });
    keys.add(headers.get('Idempotency-Key')!);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return Response.json({ data: [{ b64_json: 'YWJj' }] });
  });
  const { images } = await createImageExecutor()({ ...state, candidateCount: 4 }, 'key');
  expect(images.map(image => image.size)).toEqual([3, 3, 3, 3]);
  expect(keys.size).toBe(4);
  expect(peak).toBe(2);
});

it('uses multipart edits and rejects oversized or non-image references before sending', async () => {
  const send = vi.fn(async () => ({ data: [{ b64_json: 'YWJj' }] }));
  const execute = createImageExecutor(send);
  await expect(execute(state, 'edit', new Blob(['x'], { type: 'image/svg+xml' }))).rejects.toThrow('invalid_reference');
  await expect(execute(state, 'edit', new Blob([new Uint8Array(10485761)], { type: 'image/png' }))).rejects.toThrow('invalid_reference');
  await execute({ ...state, candidateCount: 2 }, 'edit', new Blob(['image'], { type: 'image/png' }));
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledWith(expect.any(FormData), 'edit:0');
});
