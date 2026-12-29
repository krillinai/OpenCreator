import type { ComponentProps } from 'react';
import type DashboardGenerationHistory from '../../features/dashboard/DashboardGenerationHistory.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';

export type WebJobStore = ComponentProps<typeof DashboardGenerationHistory>['service'];

export type WebAdapters = {
  account?: GatewayAccountSettingsService;
  history?: { projectId: string; service: WebJobStore };
};

export function finishAuthPopup(): boolean {
  if (new URLSearchParams(window.location.search).get('auth_popup') !== '1') return false;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('opencreator-auth');
      try {
        channel.postMessage({ type: 'auth-complete' });
      } finally {
        channel.close();
      }
    }
  } finally {
    window.close();
  }
  return true;
}
