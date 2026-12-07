import { describe, expect, it } from 'vitest';
import { createDefaultCreatorServicesConfig, type GatewayModel } from '@opencreator/protocol';
import { assessKrillinTranscription, resolveKrillinTranscription } from '../../src/creator/krillin/transcription-language.js';
import { createGatewayCreatorSource } from '../../src/gateway/creator-service-source.js';

describe('actual transcription model and language capability', () => {
  it('keeps the real cpp model separate from its legacy file alias', () => {
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    config.transcription.whisperCpp.model = 'tiny';
    expect(assessKrillinTranscription(config, 'zh-TW')).toMatchObject({
      model: 'tiny', executionModel: 'large-v2', productLanguage: 'zh_tw', backendLanguage: 'zh', support: 'supported'
    });
    expect(assessKrillinTranscription(config, 'yue').support).toBe('unsupported');
    config.transcription.whisperCpp.model = 'large-v3-turbo';
    expect(assessKrillinTranscription(config, 'yue')).toMatchObject({
      model: 'large-v3-turbo', executionModel: 'large-v3-turbo', support: 'supported'
    });
  });

  it.each([
    ['timestamped', 'segment'], ['text-only', 'none'], ['not-in-catalog', 'unknown']
  ])('uses the task-selected official model capabilities: %s', async (selected, timestamps) => {
    const config = createDefaultCreatorServicesConfig();
    const models: GatewayModel[] = [
      { id: 'timestamped', modality: 'transcription', capabilities: ['subtitle_timestamps'] },
      { id: 'text-only', modality: 'transcription', capabilities: [] }
    ];
    const source = createGatewayCreatorSource({
      account: {
        peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models, activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'fixture-key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { transcription: 'timestamped' }, models })
      },
      manual: { read: async () => config, write: async c => c, reset: async () => config },
      getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const effective = await source.store.read();
    expect(resolveKrillinTranscription(effective, selected)).toMatchObject({
      model: selected, capability: { coverage: 'unknown', timestamps }
    });
    expect(assessKrillinTranscription(effective, 'hi', selected).support).toBe('unknown');
  });

  it.each(['transcription', 'video-translation'])('runs a signed-in %s task on the custom transcription provider it opted into', async templateId => {
    const manual = createDefaultCreatorServicesConfig();
    manual.transcription.provider = 'fonadalabs';
    manual.transcription.fonadalabs.apiKey = 'fonada-key';
    const models: GatewayModel[] = [
      { id: 'official-asr', modality: 'transcription', capabilities: ['subtitle_timestamps'] },
      { id: 'official-text', modality: 'text', capabilities: ['chat'] }
    ];
    let state: Record<string, unknown> = { transcriptionServiceSource: 'custom', officialModels: { transcription: 'official-asr' } };
    const source = createGatewayCreatorSource({
      account: {
        peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models, activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'fixture-key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { transcription: 'official-asr', text: 'official-text' }, models })
      },
      manual: { read: async () => manual, write: async c => c, reset: async () => manual },
      getLocalOrigin: () => 'http://127.0.0.1:39999',
      readJobState: () => state as never,
      readJobTemplateId: () => templateId
    });

    const custom = await source.runForJob('job_1', 'stage_1', () => source.store.read());
    expect(custom.transcription.provider).toBe('fonadalabs');
    expect(custom.transcription.fonadalabs.apiKey).toBe('fonada-key');
    expect(custom.llm).toMatchObject({ baseUrl: expect.stringContaining('http://127.0.0.1:39999'), model: 'official-text' });
    expect(assessKrillinTranscription(custom, 'hi', 'official-asr')).toMatchObject({
      provider: 'fonadalabs', model: 'Kapture V3', support: 'supported', capability: { timestamps: 'segment' }
    });

    state = { transcriptionServiceSource: 'custom', transcriptionProvider: 'funasr', transcriptionModel: 'paraformer' };
    const chosen = await source.runForJob('job_1', 'stage_3', () => source.store.read());
    expect(chosen.transcription).toMatchObject({ provider: 'funasr', funasr: { model: 'paraformer', baseUrl: manual.transcription.funasr.baseUrl }, fonadalabs: { apiKey: 'fonada-key' } });

    state = { officialModels: { transcription: 'official-asr' } };
    const official = await source.runForJob('job_1', 'stage_2', () => source.store.read());
    expect(official.transcription).toMatchObject({ provider: 'openai', openai: { model: 'official-asr' } });
  });
});
