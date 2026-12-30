import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { GatewayModel } from '@opencreator/protocol';
import { createDirectRuntime } from '../../src/gateway/direct-runtime.js';
import { createDirectTransport } from '../../src/gateway/direct-transport.js';
import { chatAnywhereOverseasBase, openRouterAttributionHeaders, supplierAttributionHeaders, supplierBases } from '../../src/gateway/supplier.js';

const roots: string[] = [];
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it('returns OpenRouter attribution headers only for the OpenRouter base URL', () => {
  expect(supplierAttributionHeaders(supplierBases.openrouter)).toEqual(openRouterAttributionHeaders);
  expect(supplierAttributionHeaders(supplierBases['88api'])).toEqual({});
  expect(supplierAttributionHeaders(supplierBases.chatanywhere)).toEqual({});
  expect(supplierAttributionHeaders(chatAnywhereOverseasBase)).toEqual({});
  expect(supplierAttributionHeaders('https://api.open-creator.ai/v1')).toEqual({});
});

it('sends OpenRouter attribution headers on direct media transport requests', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oc-or-attr-'));
  roots.push(root);
  const fetcher = vi.fn(async () => Response.json({ data: [{ b64_json: 'aW1hZ2U=' }] }));
  const transport = createDirectTransport(root, fetcher);
  const model: GatewayModel = { id: 'black-forest-labs/flux.2-klein-4b', modality: 'image', capabilities: [], imageOptions: { maxImages: 1, maxReferences: 0, aspectRatios: ['1:1'], resolutions: ['1K'] } };
  const res = await transport.request({
    account: 'account',
    key: 'sk-or-test',
    resource: 'images/generations',
    method: 'POST',
    body: { model: model.id, prompt: 'test', n: 1 },
    contentType: 'application/json',
    identity: 'req-or-1',
    fingerprint: 'fp-or-1',
    signal: AbortSignal.timeout(3_000),
    model,
    baseUrl: supplierBases.openrouter,
  });
  expect(res.status).toBe(200);
  expect(fetcher).toHaveBeenCalledOnce();
  const headers = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
  expect(headers['HTTP-Referer']).toBe('https://www.open-creator.ai');
  expect(headers['X-Title']).toBe('OpenCreator');
  expect(headers.Authorization).toBe('Bearer sk-or-test');
});

it('does not send OpenRouter attribution headers to non-OpenRouter suppliers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oc-88-attr-'));
  roots.push(root);
  const fetcher = vi.fn(async () => Response.json({ data: [{ b64_json: 'aW1hZ2U=' }] }));
  const transport = createDirectTransport(root, fetcher);
  const model: GatewayModel = { id: 'gpt-image-2', modality: 'image', capabilities: ['edit'], imageOptions: { maxImages: 1, maxReferences: 1, aspectRatios: ['3:2'], resolutions: ['1K'], qualities: ['high'] } };
  const res = await transport.request({
    account: 'account',
    key: 'sk-88-test',
    resource: 'images/generations',
    method: 'POST',
    body: { model: model.id, prompt: 'test', aspect_ratio: '3:2', resolution: '1K', quality: 'high' },
    contentType: 'application/json',
    identity: 'req-88-1',
    fingerprint: 'fp-88-1',
    signal: AbortSignal.timeout(3_000),
    model,
    baseUrl: supplierBases['88api'],
  });
  expect(res.status).toBe(200);
  const headers = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
  expect(headers['HTTP-Referer']).toBeUndefined();
  expect(headers['X-Title']).toBeUndefined();
  expect(headers.Authorization).toBe('Bearer sk-88-test');
});

it('sends OpenRouter attribution headers on direct text runtime requests only for OpenRouter', async () => {
  const orFetcher = vi.fn(async () => Response.json({ id: 'resp-1', output: [] }));
  const orRuntime = await createDirectRuntime('sk-or-test', orFetcher, undefined, undefined, supplierBases.openrouter);
  cleanups.push(() => orRuntime.close());
  const orRes = await fetch(`${orRuntime.baseUrl}/responses`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${orRuntime.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'openai/gpt-4.1-nano', input: 'hi' }),
  });
  expect(orRes.status).toBe(200);
  const orHeaders = (orFetcher.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
  expect(orHeaders['HTTP-Referer']).toBe('https://www.open-creator.ai');
  expect(orHeaders['X-Title']).toBe('OpenCreator');
  expect(orHeaders.Authorization).toBe('Bearer sk-or-test');

  const otherFetcher = vi.fn(async () => Response.json({ id: 'resp-2', output: [] }));
  const otherRuntime = await createDirectRuntime('sk-ca-test', otherFetcher, undefined, undefined, supplierBases.chatanywhere);
  cleanups.push(() => otherRuntime.close());
  const otherRes = await fetch(`${otherRuntime.baseUrl}/responses`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${otherRuntime.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini', input: 'hi' }),
  });
  expect(otherRes.status).toBe(200);
  const otherHeaders = (otherFetcher.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
  expect(otherHeaders['HTTP-Referer']).toBeUndefined();
  expect(otherHeaders['X-Title']).toBeUndefined();
  expect(otherHeaders.Authorization).toBe('Bearer sk-ca-test');
});
