import { apiJson } from './web-gateway-http.js';

export const billingReturnUrl = () => `${window.location.origin}/app#/account?billing=return`;
export const authPopupUrl = '/auth?returnTo=%2Fapp%3Fauth_popup%3D1';

export interface CheckoutInput {
  accountId: string;
  planId: 'starter' | 'creator' | 'studio';
  currency: 'usd' | 'hkd';
  locale: 'zh' | 'en';
}

export interface PricingReference {
  unitScale?: number | string;
  defaults?: { transcription?: string; text?: string; speech?: string };
  models: {
    id: string;
    name?: string;
    price?: { perMinute?: number; inputPerMillion?: number; outputPerMillion?: number; perMillionCharacters?: number };
  }[];
}

export const fetchMe = () => apiJson<{ account: { id: string } }>('/api/v1/me');
export const fetchPricingReference = () => apiJson<PricingReference>('/api/v1/pricing/reference');
export const fetchBillingSummary = () =>
  apiJson<{ balance: { availableUnits: string | number } }>('/api/v1/billing/summary');
export const fetchPlans = () => apiJson<{ plans: Record<string, unknown>[] }>('/api/v1/plans');
export const fetchBillingOrder = (orderId: string) =>
  apiJson<{ order: { id: string; status: string; reviewRequired?: boolean } }>(`/api/v1/billing/orders/${encodeURIComponent(orderId)}`);

type CheckoutKey = Omit<CheckoutInput, 'locale'>;
type Operation = { operationId: string; createdAt: number };
const operations = new Map<string, Operation>();

function operationKey({ accountId, planId, currency }: CheckoutKey) {
  return `opencreator:web-checkout-op:${accountId}:${planId}:${currency}`;
}

export function clearCheckoutOperation(input: CheckoutKey) {
  const key = operationKey(input);
  operations.delete(key);
  try { localStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
}

function checkoutOperation(key: string) {
  let saved: Operation | undefined;
  try {
    saved = operations.get(key) ?? JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch { saved = operations.get(key); }
  const now = Date.now();
  if (saved && now >= saved.createdAt && now - saved.createdAt < 55 * 60_000 &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.operationId)) {
    return saved.operationId;
  }
  const op = { operationId: crypto.randomUUID(), createdAt: now };
  try {
    localStorage.setItem(key, JSON.stringify(op));
    operations.delete(key);
  } catch { operations.set(key, op); }
  return op.operationId;
}

export function createCheckout(input: CheckoutInput) {
  const { planId, currency, locale } = input;
  const operationId = checkoutOperation(operationKey(input));
  return checkout(planId, operationId, { currency, locale });
}

export function checkout(planId: string, operationId: string, options?: { currency?: string; locale?: 'zh' | 'en' }) {
  return apiJson<{ url: string; orderId: string }>('/api/v1/billing/checkout', {
    planId, operationId,
    ...(options?.currency ? { currency: options.currency } : {}),
    ...(options?.locale ? { locale: options.locale } : {})
  });
}

export function validCheckoutURL(raw: string, origin: string) {
  try {
    const url = new URL(raw);
    return !url.username && !url.password && (
      (url.protocol === 'https:' && url.host === 'checkout.stripe.com') ||
      (url.origin === origin && url.pathname === '/billing/return' && /^https?:$/.test(url.protocol))
    );
  } catch { return false; }
}
