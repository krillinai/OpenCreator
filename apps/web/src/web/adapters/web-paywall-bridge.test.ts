import { afterEach, expect, it, vi } from 'vitest';
import { finishAuthPopup } from './web-adapters.js';
import { createPaywallBridge } from './web-paywall-bridge.js';
import { clearCsrfToken, idempotentCall } from './web-gateway-http.js';

afterEach(() => {
  clearCsrfToken();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(status: 401 | 402) {
  const paywall = createPaywallBridge();
  const keys: (string | null)[] = [];
  const popup = { close: vi.fn(), location: { replace: vi.fn() } };
  const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  const flush = vi.fn().mockResolvedValue(undefined);
  const onBalance = vi.fn();
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/plans')) return Response.json({ plans: [] });
    if (path.endsWith('/checkout')) return Response.json({ orderId: 'id', url: 'https://checkout.stripe.com/pay' });
    if (path.endsWith('/orders/id')) return Response.json({ order: { id: 'id', status: 'completed' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: '100' } });
    if (path.endsWith('/site-events')) return new Response(null, { status: 204 });
    keys.push(new Headers(init.headers).get('Idempotency-Key'));
    return keys.length === 1 ? new Response(null, { status }) : Response.json({ success: true });
  });
  vi.stubGlobal('fetch', fetch);
  const result = paywall.resume(() => idempotentCall({
    accountId: 'account', operation: 'chat/completions', canonicalPayload: 'payload',
    buildRequest: () => ({ url: '/v1/chat/completions', body: 'payload' }), parseResponse: res => res.json()
  }), { taskId: 'test', stage: 'translate', accountId: 'account', flush, onBalance });
  return { paywall, result, keys, open, flush, onBalance, popup };
}

it('verifies the exact popup completion message before resuming the interrupted call', async () => {
  const { paywall, result, keys, open, flush } = setup(401);
  await vi.waitFor(() => expect(paywall.getSnapshot()?.kind).toBe('auth'));
  const auth = paywall.getSnapshot();
  if (auth?.kind !== 'auth') throw new Error('expected_login');
  auth.open();
  expect(open).toHaveBeenCalledWith('/auth?returnTo=%2Fapp%3Fauth_popup%3D1', '_blank');
  window.history.replaceState(null, '', '/app?auth_popup=1');
  vi.spyOn(window, 'close').mockImplementation(vi.fn());
  expect(finishAuthPopup()).toBe(true);
  expect(await result).toEqual({ success: true });
  expect(keys).toEqual([expect.any(String), keys[0]]);
  expect(flush).toHaveBeenCalledOnce();
  expect(paywall.getSnapshot()).toBeUndefined();
  paywall.dispose();
});

it('opens checkout synchronously and verifies the order before replaying with the same key', async () => {
  const { paywall, result, keys, open, onBalance, popup } = setup(402);
  await vi.waitFor(() => expect(paywall.getSnapshot()).toMatchObject({ status: 'ready' }));
  const payment = paywall.getSnapshot();
  if (payment?.kind !== 'payment') throw new Error('expected_payment');
  const checkout = payment.checkout('starter', 'usd', 'en');
  expect(open).toHaveBeenCalledWith('about:blank', '_blank');
  await checkout;
  expect(popup.location.replace).toHaveBeenCalledWith('https://checkout.stripe.com/pay');
  const channel = new BroadcastChannel('opencreator-billing');
  channel.postMessage({ type: 'order_completed', orderId: 'id' });
  channel.close();
  expect(await result).toEqual({ success: true });
  expect(onBalance).toHaveBeenCalledOnce();
  expect(keys).toEqual([expect.any(String), keys[0]]);
  paywall.dispose();
});

it('coalesces concurrent pauses from the same project without replacing an unresolved payment', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ plans: [] })));
  const bridge = createPaywallBridge();
  const options = { accountId: 'a', taskId: 't', stage: 'preflight' as const, allowClip: true,
    flush: vi.fn().mockResolvedValue(undefined), onBalance: vi.fn() };
  const first = bridge.showPaywall(options);
  const second = bridge.showPaywall(options);
  await vi.waitFor(() => expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' }));
  expect(options.flush).toHaveBeenCalledOnce();
  const payment = bridge.getSnapshot();
  if (payment?.kind !== 'payment') throw new Error('expected_payment');
  payment.clip();
  expect(await Promise.all([first, second])).toEqual(['clip', 'clip']);
  bridge.dispose();
});
