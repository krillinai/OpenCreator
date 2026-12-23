import type { GatewayModel } from '@opencreator/protocol';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import {
  estimateOfficialTranslationUnits,
  estimateOfficialVideoUnits,
  useOfficialCreditGuard
} from './official-credit-guard.js';

const videoModel: GatewayModel = {
  id: 'grok-imagine-video-1.5',
  modality: 'video',
  capabilities: ['generate'],
  sizes: ['720p@16:9'],
  durations: [6],
  price: { version: 'v1', videoUnitsPerSecond: { '720p': 17_140_000 } }
};

function makeService(availableUnits: string): GatewayAccountSettingsService {
  return {
    getBalance: vi.fn(async () => ({
      status: 'ready' as const,
      value: { availableUnits, reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    })),
    getSummary: vi.fn(),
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
    portal: vi.fn()
  };
}

describe('official-credit-guard', () => {
  it('estimates video and translation credit units accurately', () => {
    expect(estimateOfficialVideoUnits(videoModel, '1280x720', 6)).toBe(102_840_000n);
    expect(estimateOfficialTranslationUnits({
      stageId: 'render-horizontal',
      usingOfficialText: true,
      usingOfficialTranscription: true,
      usingOfficialSpeech: true,
      preferPlatformCaptions: false,
      sourceType: 'url',
      hasImportedSubtitle: false
    })).toBe(0n);
    expect(estimateOfficialTranslationUnits({
      stageId: 'tts',
      usingOfficialText: true,
      usingOfficialTranscription: false,
      usingOfficialSpeech: false,
      preferPlatformCaptions: true,
      sourceType: 'url',
      hasImportedSubtitle: false
    })).toBe(0n);
    expect(estimateOfficialTranslationUnits({
      stageId: 'subtitle',
      usingOfficialText: true,
      textModel: { id: 't', modality: 'text', capabilities: [], price: { version: 'v1', estimates: { call: { creditUnits: '3000000' } } } },
      usingOfficialTranscription: true,
      transcriptionModel: { id: 'w', modality: 'transcription', capabilities: [], price: { version: 'v1', perMinute: 6 } },
      usingOfficialSpeech: false,
      preferPlatformCaptions: false,
      sourceType: 'url',
      hasImportedSubtitle: false,
      durationSeconds: 120
    })).toBe(15_000_000n);
  });

  it('blocks preflight when balance is insufficient and unlocks resume after focus refresh', async () => {
    const service = makeService('50000000');
    const { result } = renderHook(() => useOfficialCreditGuard({
      enabled: true,
      accountId: 'acc_1',
      gatewayAccountService: service,
      estimatedUnits: 102_840_000n,
      hasCreditsError: false
    }));

    let check: { allowed: boolean } | undefined;
    await act(async () => {
      check = await result.current.checkBeforeSubmit(102_840_000n);
    });
    expect(check?.allowed).toBe(false);
    expect(result.current.preflightBlocked?.availableUnits).toBe(50_000_000n);

    vi.mocked(service.getBalance).mockResolvedValueOnce({
      status: 'ready',
      value: { availableUnits: '2500000000', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.replenished).toBe(true);
    expect(result.current.preflightBlocked).toBeUndefined();
  });

  it('fails open when balance endpoint is unavailable', async () => {
    const service = makeService('0');
    vi.mocked(service.getBalance).mockRejectedValueOnce(new Error('network error'));
    const { result } = renderHook(() => useOfficialCreditGuard({
      enabled: true,
      accountId: 'acc_1',
      gatewayAccountService: service,
      estimatedUnits: 102_840_000n,
      hasCreditsError: false
    }));

    let check: { allowed: boolean } | undefined;
    await act(async () => {
      check = await result.current.checkBeforeSubmit(102_840_000n);
    });
    expect(check?.allowed).toBe(true);
  });
});
