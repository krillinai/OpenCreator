import type { GatewayAccountState } from '@opencreator/protocol';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import DashboardGenerationAccess, { useGenerationAccess } from './DashboardGenerationAccess.js';

const signedOut: GatewayAccountState = {
  source: 'manual',
  authState: 'signed_out',
  activationState: 'inactive',
  account: null,
  bindingVersion: null,
  models: [],
  activationError: null
};

function Trigger() {
  const requireAccess = useGenerationAccess();
  return <button type="button" onClick={() => requireAccess(false)}>Start</button>;
}

describe('DashboardGenerationAccess', () => {
  afterEach(() => cleanup());

  it.each([
    ['en-US', 'Sign in to get 100 free credits (no API key needed)'],
    ['zh-CN', '登录即领 100 免费积分（免配 API Key）']
  ] as const)('surfaces 100 free trial credits in %s', async (language, expectedCopy) => {
    render(
      <LanguageProvider initialPreference={language}>
        <DashboardGenerationAccess gatewayState={signedOut} gatewayAccountService={null}>
          <Trigger />
        </DashboardGenerationAccess>
      </LanguageProvider>
    );

    await userEvent.setup().click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByText(expectedCopy)).toBeInTheDocument();
  });
});
