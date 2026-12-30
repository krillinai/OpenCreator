import type { GatewayModel } from '@opencreator/protocol';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import {
  estimateOfficialAutoClipUnits,
  estimateOfficialImageUnits,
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

  it('estimates image units with batch ceiling for 4-image models and safe fallbacks', () => {
    const singleImageModel: GatewayModel = {
      id: 'gpt-image-2',
      modality: 'image',
      capabilities: ['generate'],
      price: { version: 'v1', estimates: { image: { creditUnits: '4000000', images: 1 } } }
    };
    expect(estimateOfficialImageUnits(singleImageModel, 1)).toBe(4_000_000n);
    expect(estimateOfficialImageUnits(singleImageModel, 3)).toBe(12_000_000n);

    const fourImageBatchModel: GatewayModel = {
      id: 'midjourney-v8.2',
      modality: 'image',
      capabilities: ['generate'],
      imageOptions: { maxImages: 1, maxReferences: 0, imagesPerRequest: 4 },
      price: { version: 'v1', estimates: { image: { creditUnits: '10000000', images: 4 } } }
    };
    expect(estimateOfficialImageUnits(fourImageBatchModel, 1)).toBe(10_000_000n);
    expect(estimateOfficialImageUnits(fourImageBatchModel, 4)).toBe(10_000_000n);
    expect(estimateOfficialImageUnits(fourImageBatchModel, 5)).toBe(20_000_000n);

    const perRequestBatchModel: GatewayModel = {
      id: 'batch-per-req',
      modality: 'image',
      capabilities: ['generate'],
      imageOptions: { maxImages: 1, maxReferences: 0, imagesPerRequest: 4 },
      price: { version: 'v1', perRequest: 8 }
    };
    expect(estimateOfficialImageUnits(perRequestBatchModel, 4)).toBe(8_000_000n);
    expect(estimateOfficialImageUnits(undefined, 2)).toBe(1_000_000n);
  });

  it('estimates auto-clip units for url and file sources with safe fallbacks', () => {
    const textModel: GatewayModel = {
      id: 't',
      modality: 'text',
      capabilities: ['responses'],
      price: { version: 'v1', estimates: { call: { creditUnits: '3000000' } } }
    };
    const transcriptionModel: GatewayModel = {
      id: 'w',
      modality: 'transcription',
      capabilities: ['subtitle_timestamps'],
      price: { version: 'v1', perMinute: 6 }
    };
    expect(estimateOfficialAutoClipUnits(textModel, transcriptionModel, {
      sourceType: 'url',
      usingOfficialTranscription: true
    })).toBe(3_000_000n);
    expect(estimateOfficialAutoClipUnits(textModel, transcriptionModel, {
      sourceType: 'file',
      durationSeconds: 120,
      usingOfficialTranscription: true
    })).toBe(15_000_000n);
    expect(estimateOfficialAutoClipUnits(undefined, undefined, {
      sourceType: 'url',
      usingOfficialTranscription: false
    })).toBe(1_000_000n);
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

  it('never blocks at zero balance for settings saves, BYOK subtitle, imported SRT + Edge-TTS, or BYOK + platform captions', async () => {
    const cases = [
      {
        name: 'saving settings (stageId undefined)',
        stage: {
          stageId: undefined,
          usingOfficialText: true,
          usingOfficialTranscription: true,
          usingOfficialSpeech: true,
          preferPlatformCaptions: false,
          sourceType: 'url' as const,
          hasImportedSubtitle: false
        }
      },
      {
        name: 'BYOK text + local Whisper subtitle',
        stage: {
          stageId: 'subtitle',
          usingOfficialText: false,
          usingOfficialTranscription: false,
          usingOfficialSpeech: false,
          preferPlatformCaptions: false,
          sourceType: 'file' as const,
          hasImportedSubtitle: false
        }
      },
      {
        name: 'imported translated SRT + Edge-TTS (subtitle + tts)',
        stage: {
          stageId: 'subtitle',
          usingOfficialText: false,
          usingOfficialTranscription: true,
          usingOfficialSpeech: false,
          preferPlatformCaptions: false,
          sourceType: 'subtitle' as const,
          hasImportedSubtitle: true
        }
      },
      {
        name: 'BYOK text + preferPlatformCaptions on URL source',
        stage: {
          stageId: 'subtitle',
          usingOfficialText: false,
          usingOfficialTranscription: true,
          usingOfficialSpeech: false,
          preferPlatformCaptions: true,
          sourceType: 'url' as const,
          hasImportedSubtitle: false
        }
      }
    ];
    for (const item of cases) {
      const estimate = estimateOfficialTranslationUnits(item.stage);
      expect(estimate, item.name).toBe(0n);
      const service = makeService('0');
      const { result } = renderHook(() => useOfficialCreditGuard({
        enabled: true,
        accountId: 'acc_zero',
        gatewayAccountService: service,
        estimatedUnits: 100_000_000n,
        hasCreditsError: false
      }));
      let check: { allowed: boolean } | undefined;
      await act(async () => {
        check = await result.current.checkBeforeSubmit(estimate);
      });
      expect(check?.allowed, item.name).toBe(true);
    }
    const ttsEdge = estimateOfficialTranslationUnits({
      stageId: 'tts',
      usingOfficialText: true,
      usingOfficialTranscription: true,
      usingOfficialSpeech: false,
      preferPlatformCaptions: false,
      sourceType: 'subtitle',
      hasImportedSubtitle: true
    });
    expect(ttsEdge).toBe(0n);

    // When official transcription IS required and pricing metadata is missing, fall back to 1n and block at 0n.
    const requiredMissingPrice = estimateOfficialTranslationUnits({
      stageId: 'subtitle',
      usingOfficialText: false,
      usingOfficialTranscription: true,
      usingOfficialSpeech: false,
      preferPlatformCaptions: false,
      sourceType: 'file',
      hasImportedSubtitle: false
    });
    expect(requiredMissingPrice).toBe(1n);
    const zeroService = makeService('0');
    const { result } = renderHook(() => useOfficialCreditGuard({
      enabled: true,
      accountId: 'acc_req',
      gatewayAccountService: zeroService,
      estimatedUnits: requiredMissingPrice,
      hasCreditsError: false
    }));
    let blockedCheck: { allowed: boolean } | undefined;
    await act(async () => {
      blockedCheck = await result.current.checkBeforeSubmit(requiredMissingPrice);
    });
    expect(blockedCheck?.allowed).toBe(false);
  });

  it('refreshes the real post-402 balance baseline instead of reusing a stale pre-run balance', async () => {
    const service = makeService('100000000');
    const { result, rerender } = renderHook(
      ({ hasCreditsError }) => useOfficialCreditGuard({
        enabled: true,
        accountId: 'acc_stale',
        gatewayAccountService: service,
        estimatedUnits: 80_000_000n,
        hasCreditsError
      }),
      { initialProps: { hasCreditsError: false } }
    );

    // Pre-run balance check caches 100 credits.
    await act(async () => {
      await result.current.checkBeforeSubmit(80_000_000n);
    });
    expect(result.current.availableUnits).toBe(100_000_000n);

    // Server returns 402 and real post-402 balance is 20 credits.
    vi.mocked(service.getBalance).mockResolvedValueOnce({
      status: 'ready',
      value: { availableUnits: '20000000', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    });
    rerender({ hasCreditsError: true });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.availableUnits).toBe(20_000_000n);

    // Small top-up raises balance to 70 credits (< 100 stale pre-run, > 20 post-402 baseline).
    vi.mocked(service.getBalance).mockResolvedValueOnce({
      status: 'ready',
      value: { availableUnits: '70000000', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.replenished).toBe(true);
  });
});
