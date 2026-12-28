import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultCreatorServicesConfig } from '@opencreator/protocol';
import { createVideoGenerationService, VideoGenerationError } from '../../scripts/openrouter-video-verification-service.js';

let tempDir: string | undefined;

afterEach(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

function gatewaySource() {
  return {
    binding: async () => ({
      accountId: 'account_1',
      bindingVersion: 'account_1:1',
      baseUrl: 'https://gateway.example.test/api/v1',
      apiKey: 'oclocal_test',
      models: { video: 'grok-imagine-video-1.5' },
      capabilities: { video: ['generate', 'image_to_video'] },
      catalog: [{
        id: 'grok-imagine-video-1.5',
        modality: 'video' as const,
        capabilities: ['generate', 'image_to_video'],
        sizes: ['1280x720'],
        durations: [6]
      }]
    })
  };
}

describe('VideoGenerationService HTTP 402 mapping', () => {
  it('maps HTTP 402 from /video/jobs to credits_insufficient', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'video-gen-402-'));
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: { code: 'credits_insufficient', message: 'Not enough credits' }
    }), { status: 402, headers: { 'Content-Type': 'application/json' } }));
    const service = createVideoGenerationService({
      dataDir: tempDir,
      configStore: {
        read: async () => createDefaultCreatorServicesConfig(),
        write: async config => config,
        reset: async () => createDefaultCreatorServicesConfig()
      },
      fetchImpl: fetchImpl as typeof fetch,
      gatewaySource: gatewaySource()
    });

    await expect(service.create({
      prompt: 'A coastal drive',
      provider: 'seedance',
      model: 'grok-imagine-video-1.5',
      size: '1280x720',
      duration: 6
    })).rejects.toMatchObject({
      name: 'VideoGenerationError',
      code: 'credits_insufficient',
      statusCode: 402,
      publicFacts: expect.objectContaining({
        httpStatus: 402,
        upstreamCode: 'credits_insufficient'
      })
    });
  });

  it('maps HTTP 402 from /video/assets to credits_insufficient', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'video-upload-402-'));
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: { message: 'Balance exhausted' }
    }), { status: 402, headers: { 'Content-Type': 'application/json' } }));
    const service = createVideoGenerationService({
      dataDir: tempDir,
      configStore: {
        read: async () => createDefaultCreatorServicesConfig(),
        write: async config => config,
        reset: async () => createDefaultCreatorServicesConfig()
      },
      fetchImpl: fetchImpl as typeof fetch,
      gatewaySource: gatewaySource()
    });

    try {
      await service.uploadReference!(Buffer.from('fake-png'), 'image/png');
      expect.unreachable('Expected VideoGenerationError');
    } catch (error) {
      expect(error).toBeInstanceOf(VideoGenerationError);
      expect(error).toMatchObject({
        code: 'credits_insufficient',
        statusCode: 402,
        publicFacts: expect.objectContaining({
          httpStatus: 402,
          upstreamCode: 'credits_insufficient'
        })
      });
    }
  });
});
