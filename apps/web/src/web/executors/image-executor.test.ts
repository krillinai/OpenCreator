import { afterEach, expect, it, vi } from 'vitest';
import { Blob as NativeBlob, Buffer } from 'node:buffer';
import { createImageExecutor } from './image-executor.js';
import { clearCsrfToken } from '../adapters/web-gateway-http.js';

afterEach(() => { vi.unstubAllGlobals(); clearCsrfToken(); });
const state = { prompt: 'lake', officialModels: { image: 'image-model' }, aspectRatio: '3:2' };
it('limits four synchronous candidates to two slots and drops base64 after decoding', async () => {
  let active = 0, peak = 0;
  const keys = new Set<string>();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).not.toMatch(/^data:/);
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

it('decodes padded chunks byte-for-byte without a CSP connect request and releases the source', async () => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('Uint8Array', class extends Uint8Array { static fromBase64 = undefined; });
  const decode = vi.fn(atob);
  vi.stubGlobal('atob', decode);
  const bytes = Buffer.alloc(400_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  const item = { b64_json: bytes.toString('base64'), mime: 'image/webp' };
  const { images } = await createImageExecutor(async () => ({ data: [item] }))(state, 'key');
  expect(fetch).not.toHaveBeenCalled();
  expect(decode.mock.calls.length).toBeGreaterThan(1);
  expect(decode.mock.calls.every(([chunk]) => chunk.length % 4 === 0 && chunk.length <= 256 * 1024)).toBe(true);
  expect(images[0]?.type).toBe('image/webp');
  expect(Buffer.from(await images[0]!.arrayBuffer()).equals(bytes)).toBe(true);
  expect(item.b64_json).toBe('');
});

it('uses the native decoder for a multi-image response with no MIME hints', async () => {
  const fromBase64 = vi.fn((value: string) => Buffer.from(value, 'base64'));
  vi.stubGlobal('Uint8Array', class extends Uint8Array { static fromBase64 = fromBase64; });
  vi.stubGlobal('atob', vi.fn());
  vi.stubGlobal('fetch', vi.fn());
  const execute = createImageExecutor(async () => ({ data: [{ b64_json: 'UklGRg==' }, { b64_json: 'iVBORw==' }] }));
  const { images } = await execute(state, 'key');
  expect(images.map(image => image.type)).toEqual(['image/webp', 'image/png']);
  expect(fromBase64).toHaveBeenCalledTimes(2);
  expect(atob).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('sends multipart edits with a browser-generated boundary and a single image field', async () => {
  const keys: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    expect(url).toBe('/v1/images/edits');
    const headers = new Headers(init.headers);
    expect(headers.has('Content-Type')).toBe(false);
    expect(headers.has('Prefer')).toBe(false);
    keys.push(headers.get('Idempotency-Key')!);
    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('image')).toMatchObject({ type: 'image/png', size: 5 });
    expect(form.get('n')).toBe('1');
    expect(form.get('aspect_ratio')).toBe('3:2');
    return Response.json({ data: [{ b64_json: '/9j/AA==' }] });
  });
  const { images } = await createImageExecutor()({ ...state, candidateCount: 2 }, 'edit', new Blob(['image'], { type: 'image/png' }));
  expect(images[0]?.type).toBe('image/jpeg');
  expect(keys.sort()).toEqual(['edit:0', 'edit:1']);
});

it('rejects oversized or non-image references before sending', async () => {
  const send = vi.fn();
  const execute = createImageExecutor(send);
  await expect(execute(state, 'edit', new Blob(['x'], { type: 'image/svg+xml' }))).rejects.toThrow('invalid_reference');
  await expect(execute(state, 'edit', new Blob([new Uint8Array(10485761)], { type: 'image/png' }))).rejects.toThrow('invalid_reference');
  expect(send).not.toHaveBeenCalled();
});
