import { afterEach, expect, it, vi } from 'vitest';
import { createWebGatewayAccount } from './web-gateway-account.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  let signedIn = false;
  const channels = new Map<string, BroadcastChannel>();
  vi.stubGlobal('BroadcastChannel', class {
    close = vi.fn();
    constructor(name: string) { channels.set(name, this as unknown as BroadcastChannel); }
  });
  const fetch = vi.fn(async (path: string, _options: RequestInit) => {
    if (path === '/api/v1/me') return signedIn
      ? Response.json({ account: { id: 'id', email: 'owner@example.org', verified: true } })
      : new Response(null, { status: 401 });
    if (path === '/api/v1/auth/csrf') return Response.json({ csrfToken: 'token' });
    if (path === '/api/v1/auth/logout') {
      signedIn = false;
      return new Response(null, { status: 204 });
    }
    if (path === '/api/v1/billing/checkout') return Response.json({ orderId: 'order', url: 'https://checkout.stripe.com/pay' });
    if (path === '/api/v1/models/catalog?sizeLabels=1') return Response.json({
      models: [{ id: 'public', modality: 'image', capabilities: [] }], defaults: { image: 'public' }
    });
    throw new Error('unexpected_path');
  });
  vi.stubGlobal('fetch', fetch);
  return {
    service: createWebGatewayAccount(), fetch, login() { signedIn = true; },
    requests: () => fetch.mock.calls.filter(([url]) => url === '/api/v1/me').length,
    broadcast(name: string, type: string) {
      const channel = channels.get(`opencreator-${name}`);
      channel?.onmessage?.(new MessageEvent('message', { data: { type } }));
    }
  };
}

it('coalesces concurrent reads and serves signed-out 3s polls for 30s with only the public catalog', async () => {
  const { service, fetch, requests } = setup();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
  const [state] = await Promise.all([service.getState(), service.getState()]);
  expect(state).toMatchObject({ authState: 'signed_out', source: 'gateway', models: [{ id: 'public' }] });
  expect((await service.getImageCatalog?.())?.recommendedModelId).toBe('public');
  for (let i = 1; i < 10; i++) {
    clock.mockReturnValue(i * 3000);
    expect(await service.getState()).toBe(state);
  }
  expect(requests()).toBe(1);
  clock.mockReturnValue(30_000);
  await service.getState();
  expect(requests()).toBe(2);
  await service.getState({ refreshModels: true });
  await service.getState({ checkAuthorization: true });
  expect(requests()).toBe(4);
  expect(fetch.mock.calls.some(([url]) => url.startsWith('/v1/models'))).toBe(false);
  expect(fetch.mock.calls.every(([, init]) => init.credentials === 'same-origin' && init.mode === 'same-origin')).toBe(true);
  service.dispose();
});

it('refreshes on login, checkout, verified billing notifications and logout', async () => {
  const { service, fetch, requests, broadcast, login } = setup();
  const notify = vi.fn();
  service.subscribe(notify);
  await service.getState();
  login();
  broadcast('auth', 'auth-complete');
  expect((await service.getState()).account?.id).toBe('id');
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ authState: 'signed_in' }), 'auth');
  await service.checkout('starter', 'operation', { currency: 'usd' });
  const init = fetch.mock.calls.find(([path]) => path.endsWith('/checkout'))?.[1];
  expect(JSON.parse(String(init?.body))).toMatchObject({
    operationId: 'operation', billingReturnUrl: `${location.origin}/app#/account?billing=return`
  });
  await service.getState();
  expect(requests()).toBe(3);
  broadcast('billing', 'order_completed');
  await service.getState();
  expect(requests()).toBe(4);
  expect((await service.logout()).authState).toBe('signed_out');
  expect(requests()).toBe(5);
  service.dispose();
});
