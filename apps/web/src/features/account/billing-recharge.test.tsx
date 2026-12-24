import type { GatewayAccountState } from '@opencreator/protocol';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import { BillingRechargeProvider, useBillingRecharge } from './billing-recharge.js';

const signedInState: GatewayAccountState = {
  source: 'gateway',
  transport: 'gateway',
  authState: 'signed_in',
  activationState: 'ready',
  account: { id: 'acc_1', email: 'u@example.com', verified: true },
  bindingVersion: 'acc_1:1',
  models: [],
  activationError: null
};

function Trigger() {
  const { openRecharge, opening } = useBillingRecharge();
  return (
    <button type="button" disabled={opening} onClick={() => void openRecharge()}>
      Buy credits
    </button>
  );
}

function makeService(overrides: Partial<GatewayAccountSettingsService> = {}): GatewayAccountSettingsService {
  return {
    getBalance: vi.fn(),
    getSummary: vi.fn(async () => ({ plansUrl: 'https://www.open-creator.ai/pricing' } as never)),
    getCachedSummary: vi.fn(() => undefined),
    getState: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
    logout: vi.fn(),
    activate: vi.fn(),
    setSource: vi.fn(),
    selectModel: vi.fn(),
    getPlans: vi.fn(),
    getOrders: vi.fn(),
    getOrder: vi.fn(),
    getCreditGrants: vi.fn(),
    checkout: vi.fn(),
    portal: vi.fn(),
    openWebAccount: vi.fn(),
    ...overrides
  };
}

describe('BillingRechargeProvider', () => {
  it('fetches plansUrl on cold cache and navigates with the valid handoff URL', async () => {
    const navigate = vi.fn();
    const close = vi.fn();
    const prepareExternalNavigation = vi.fn(() => ({ navigate, close }));
    const handoffUrl = `https://www.open-creator.ai/auth#handoff=${'a'.repeat(40)}`;
    const service = makeService({
      openWebAccount: vi.fn(async () => ({ url: handoffUrl }))
    });
    render(
      <LanguageProvider initialPreference="en-US">
        <BillingRechargeProvider
          gatewayAccountService={service}
          gatewayState={signedInState}
          billingReturnUrl="opencreator://billing/return"
          prepareExternalNavigation={prepareExternalNavigation}
        >
          <Trigger />
        </BillingRechargeProvider>
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Buy credits' }));
    expect(prepareExternalNavigation).toHaveBeenCalledOnce();
    await waitFor(() => expect(service.getSummary).toHaveBeenCalledOnce());
    await waitFor(() => expect(service.openWebAccount).toHaveBeenCalledWith('recharge', 'en'));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(handoffUrl));
    expect(close).not.toHaveBeenCalled();
  });

  it.each([
    ['network error', () => Promise.reject(new Error('network down'))],
    ['HTTP 500', () => Promise.reject(Object.assign(new Error('internal error'), { status: 500 }))],
    ['origin mismatch', () => Promise.resolve({ url: `https://evil.example/auth#handoff=${'b'.repeat(40)}` })]
  ] as const)('falls back to the starter-pack URL when openWebAccount fails (%s)', async (_label, impl) => {
    const navigate = vi.fn();
    const close = vi.fn();
    const service = makeService({
      getCachedSummary: vi.fn(() => ({ plansUrl: 'https://www.open-creator.ai/pricing' } as never)),
      openWebAccount: vi.fn(impl)
    });
    render(
      <LanguageProvider initialPreference="en-US">
        <BillingRechargeProvider
          gatewayAccountService={service}
          gatewayState={signedInState}
          billingReturnUrl="opencreator://billing/return"
          prepareExternalNavigation={() => ({ navigate, close })}
        >
          <Trigger />
        </BillingRechargeProvider>
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Buy credits' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    const navigated = new URL(navigate.mock.calls[0]![0] as string);
    expect(navigated.origin).toBe('https://www.open-creator.ai');
    expect(navigated.searchParams.get('view')).toBe('packs');
    expect(navigated.searchParams.get('pack')).toBe('starter');
    expect(navigated.searchParams.get('returnTo')).toBe('opencreator://billing/return');
    expect(navigated.searchParams.get('account')).toBe('acc_1');
    expect(close).not.toHaveBeenCalled();
  });
});
