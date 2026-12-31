import { createWebGatewayAccount } from './web-gateway-account.js';
import { createWebCreatorService } from './web-creator-service.js';
import { webProjectId, WebJobStore } from './web-job-store.js';
import { webTtsPreviewService } from './web-tts-preview-service.js';
import { createPaywallBridge } from './web-paywall-bridge.js';
import { fetchPricingReference } from './web-billing.js';
import * as telemetry from '../engine/ui/telemetry.js';

export type WebAdapters = ReturnType<typeof createWebAdapters>;

export function createWebAdapters() {
  const account = createWebGatewayAccount();
  const paywall = createPaywallBridge();
  const jobStore = new WebJobStore();
  const creator = createWebCreatorService(jobStore, account);
  return {
    account, creator, history: { projectId: webProjectId, service: jobStore, jobStore },
    ttsPreview: webTtsPreviewService, paywall, telemetry, fetchPricingReference,
    loadEngine: () => import('../engine/index.js'),
    dispose() { creator.dispose(); account.dispose(); paywall.dispose(); }
  };
}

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
