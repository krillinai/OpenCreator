import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultCreatorServicesConfig, type CreatorJob, type CreatorJson } from '@opencreator/protocol';
import { createCreatorPreflight, CreatorPreflightError } from '../../src/creator/preflight.js';
import { openRuntimeDatabase } from '../../src/storage/database.js';
import { createCreatorRepository } from '../../src/creator/repository.js';
import { createCreatorService } from '../../src/creator/service.js';
import { createCreatorStageRunner } from '../../src/creator/stage-runner.js';
import { createDefaultCreatorTemplateRegistry } from '../../src/creator/templates/registry.js';
import { createImageGenerationTemplate } from '../../src/creator/templates/image-generation.js';
import { createVideoDownloadTemplate } from '../../src/creator/templates/video-download.js';
import { createCoverTemplate } from '../../src/creator/templates/cover.js';
import { createSmartDubbingTemplate } from '../../src/creator/templates/smart-dubbing.js';
import { createAutoClipTemplate } from '../../src/creator/templates/auto-clip.js';
import { createVideoTranslationTemplate } from '../../src/creator/templates/video-translation.js';
import { createKrillinCreatorServicesCapabilities } from '../../src/creator/krillin/capabilities.js';
import { createGatewayCreatorSource } from '../../src/gateway/creator-service-source.js';

let root = '';

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = '';
});

describe('creator preflight', () => {
  it.each(['timestamped', 'text-only'])('checks subtitle timestamps for the task-selected official ASR: %s', async selected => {
    root = await mkdtemp(join(tmpdir(), 'creator-asr-model-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    const models = [
      { id: 'timestamped', modality: 'transcription' as const, capabilities: ['subtitle_timestamps'] },
      { id: 'text-only', modality: 'transcription' as const, capabilities: [] }
    ];
    const source = createGatewayCreatorSource({
      account: {
        peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models, activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'fixture-key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { transcription: 'timestamped', text: 'text' }, models })
      },
      manual: { read: async () => config, write: async c => c, reset: async () => config },
      getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const result = await createCreatorPreflight({ configStore: source.store,
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root,
      jobsRoot: join(root, 'jobs'), executorIds: ['krillinai'], validateRuntimeAssets: false
    }).check(fakeJob('video-translation', { sourceType: 'file', sourceLanguage: 'hi', officialModels: { transcription: selected } }), createVideoTranslationTemplate().stages.find(stage => stage.id === 'subtitle')!);
    expect(result.blocked.some(item => item.id === 'transcription-timestamps')).toBe(selected === 'text-only');
    expect(result.warning).toContainEqual(expect.objectContaining({ id: 'transcription-language-unknown', executionMode: 'remote' }));
  });
  it('does not ask users to confirm support for auto as a specific spoken language', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-auto-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisperkit';
    const result = await createCreatorPreflight({
      configStore: { read: async () => config }, readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root, jobsRoot: join(root, 'jobs'), executorIds: ['krillinai'], validateRuntimeAssets: false
    }).check(fakeJob('video-translation', { sourceType: 'file', sourceLanguage: 'auto' }), createVideoTranslationTemplate().stages.find(stage => stage.id === 'subtitle')!);
    expect([...result.warning, ...result.blocked].map(item => item.id)).not.toContain('transcription-language-unknown');
  });
  it.each(['file', 'platform', 'srt', 'import'])('scopes language restrictions to required transcription: %s', async route => {
    root = await mkdtemp(join(tmpdir(), 'creator-language-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisperkit';
    const job = fakeJob('video-translation', { sourceType: route === 'file' ? 'file' : route === 'srt' ? 'subtitle' : 'url', sourceUrl: 'https://www.youtube.com/watch?v=demo', sourceLanguage: 'yue', sourceArtifactId: 'video', preferPlatformCaptions: route === 'platform' });
    if (route === 'srt' || route === 'import') {
      const path = join(root, 'source.srt'); await writeFile(path, '1\n00:00:00,000 --> 00:00:01,000\nHello\n');
      job.state.importedSourceSubtitleId = 'source-srt';
      job.artifacts = [{ id: 'source-srt', jobId: job.id, kind: 'source_subtitle', version: 1, status: 'completed', path, scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], metadata: {}, createdAt: job.createdAt }];
    }
    const result = await createCreatorPreflight({ configStore: { read: async () => config }, readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root, jobsRoot: join(root, 'jobs'), executorIds: ['krillinai'], validateRuntimeAssets: false }).check(job, createVideoTranslationTemplate().stages.find(stage => stage.id === 'subtitle')!);
    expect(result.blocked.some(item => item.id === 'transcription-language')).toBe(route === 'file');
    expect(result.warning.some(item => item.id === 'transcription-language')).toBe(route === 'platform');
    if (route === 'srt' || route === 'import') expect([...result.ready, ...result.warning, ...result.blocked].some(item => item.id.startsWith('transcription-'))).toBe(false);
  });
  it('requires an SRT input but no transcription credentials for subtitle-only tasks', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-srt-preflight-'));
    const path = join(root, 'source.srt');
    await writeFile(path, '1\n00:00:02,250 --> 00:00:04,750\nHello\n');
    const config = createDefaultCreatorServicesConfig();
    config.llm.source = 'custom';
    config.llm.baseUrl = 'https://example.test/v1';
    config.llm.apiKey = 'test-translation-key';
    config.llm.model = 'test-translation-model';
    config.transcription.provider = 'openai';
    config.transcription.openai.apiKey = '';
    const job = fakeJob('video-translation', { sourceType: 'subtitle', sourceUrl: 'https://www.bilibili.com/video/BV18E421w7bf', preferPlatformCaptions: false });
    const get = vi.fn();
    const preflight = createCreatorPreflight({ configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root, jobsRoot: join(root, 'jobs'), executorIds: ['krillinai'],
      validateRuntimeAssets: false, videoMetadataService: { get }
    });
    const stage = createVideoTranslationTemplate().stages.find(stage => stage.id === 'subtitle')!;
    expect((await preflight.check(job, stage)).blocked).toContainEqual(expect.objectContaining({ id: 'input-subtitle' }));
    job.state.importedSourceSubtitleId = 'source-srt';
    job.artifacts = [{ id: 'source-srt', jobId: job.id, kind: 'source_subtitle', version: 1, status: 'completed', path,
      scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], metadata: {}, createdAt: job.createdAt }];
    const result = await preflight.check(job, stage);
    expect(result.blocked).toEqual([]);
    expect(result.canStart).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect([...result.ready, ...result.blocked].map(item => item.id)).not.toContain('transcription-config');
  });
  it('validates only the official text model for subtitle-only translation', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-srt-official-preflight-'));
    const path = join(root, 'source.srt');
    await writeFile(path, '1\n00:00:02,250 --> 00:00:04,750\nHello\n');
    const config = createDefaultCreatorServicesConfig();
    const source = createGatewayCreatorSource({
      account: { peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models: [], activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'customer-key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { text: 'official-text' }, models: [] }) },
      manual: { read: async () => config, write: async c => c, reset: async () => config }, getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const job = fakeJob('video-translation', { sourceType: 'subtitle', importedSourceSubtitleId: 'source-srt', preferPlatformCaptions: false });
    job.artifacts = [{ id: 'source-srt', jobId: job.id, kind: 'source_subtitle', version: 1, status: 'completed', path,
      scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], metadata: {}, createdAt: job.createdAt }];
    const validateOfficialModel = vi.fn(async () => {});
    const result = await createCreatorPreflight({ configStore: source.store, validateOfficialModel,
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root,
      jobsRoot: join(root, 'jobs'), executorIds: ['krillinai'], validateRuntimeAssets: false
    }).check(job, createVideoTranslationTemplate().stages.find(stage => stage.id === 'subtitle')!);
    expect(result.blocked).toEqual([]);
    expect(validateOfficialModel).toHaveBeenCalledExactlyOnceWith('text', 'official-text');
  });

  it('bypasses official speech model validation when video-translation selects edge-tts', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-edge-tts-official-preflight-'));
    const path = join(root, 'source.srt');
    await writeFile(path, '1\n00:00:01,000 --> 00:00:03,000\nXin chao\n');
    const config = createDefaultCreatorServicesConfig();
    const source = createGatewayCreatorSource({
      account: {
        peekState: () => ({
          source: 'gateway', authState: 'signed_in', activationState: 'ready',
          account: { id: 'a', email: 'a@example.test', verified: true },
          bindingVersion: 'a:1', models: [], activationError: null
        }),
        modelCredentials: async () => ({
          accountId: 'a', modelKey: 'customer-key', keyVersion: '1', bindingVersion: 'a:1',
          baseUrl: 'https://gateway.example/v1', defaults: { text: 'official-text' }, models: []
        })
      },
      manual: { read: async () => config, write: async c => c, reset: async () => config },
      getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const job = fakeJob('video-translation', {
      sourceType: 'subtitle',
      importedSourceSubtitleId: 'source-srt',
      preferPlatformCaptions: false,
      dubbing: true,
      ttsProvider: 'edge-tts',
      voiceCode: 'vi-VN-HoaiMyNeural',
      resultVersion: 1,
      resultSnapshots: [{
        version: 1,
        createdAt: '2026-09-07T00:00:00.000Z',
        action: 'run-stage',
        stageId: 'subtitle',
        description: 'Translated subtitles',
        artifactRefs: { target_subtitle: ['target-srt'] },
        changedArtifactIds: ['target-srt'],
        staleArtifactIds: [],
        state: { sourceType: 'subtitle', dubbing: true, ttsProvider: 'edge-tts', voiceCode: 'vi-VN-HoaiMyNeural' }
      }]
    });
    job.artifacts = [
      {
        id: 'source-srt', jobId: job.id, kind: 'source_subtitle', version: 1, status: 'completed', path,
        scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], metadata: {}, createdAt: job.createdAt
      },
      {
        id: 'target-srt', jobId: job.id, kind: 'target_subtitle', version: 1, status: 'completed', path,
        scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], metadata: { resultVersion: 1 }, createdAt: job.createdAt
      }
    ];
    const validateOfficialModel = vi.fn(async (modality: string) => {
      if (modality === 'speech') throw Object.assign(new Error('speech unavailable'), { code: 'invalid_model' });
    });
    const preflight = createCreatorPreflight({
      configStore: source.store,
      validateOfficialModel,
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root,
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    });
    const template = createVideoTranslationTemplate();
    const ttsResult = await preflight.check(job, template.stages.find(stage => stage.id === 'tts')!, { inputResultVersion: 1 });
    expect(ttsResult.blocked).toEqual([]);
    expect(ttsResult.canStart).toBe(true);
    expect(validateOfficialModel).not.toHaveBeenCalledWith('speech', expect.anything());

    const subtitleResult = await preflight.check(job, template.stages.find(stage => stage.id === 'subtitle')!);
    expect(subtitleResult.blocked).toEqual([]);
    expect(validateOfficialModel).not.toHaveBeenCalledWith('speech', expect.anything());
  });
  it.each([false, true])('checks the task-selected model catalog without inference and blocks invalid choices (%s)', async denied => {
    root = await mkdtemp(join(tmpdir(), 'creator-model-probe-'));
    const config = createDefaultCreatorServicesConfig();
    const source = createGatewayCreatorSource({
      account: { peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models: [], activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'customer-key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { image: 'default-image' }, models: [] }) },
      manual: { read: async () => config, write: async c => c, reset: async () => config }, getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const validateOfficialModel = vi.fn(async () => {
      if (denied) throw Object.assign(new Error('unavailable'), { code: 'invalid_model' });
    });
    const result = await createCreatorPreflight({ configStore: source.store, validateOfficialModel,
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root,
      jobsRoot: join(root, 'jobs'), executorIds: ['image'], validateRuntimeAssets: false
    }).check(fakeJob('image-generation', { provider: 'openai', prompt: 'Draw a circle', officialModels: { image: 'task-image' } }), createImageGenerationTemplate().stages[0]!);
    expect(validateOfficialModel).toHaveBeenCalledWith('image', 'task-image');
    expect(result.canStart).toBe(!denied);
    if (denied) expect(result.blocked).toContainEqual(expect.objectContaining({ id: 'official-model-catalog:image',
      message: expect.stringContaining('Choose another model.') }));
    else expect(result.ready).toContainEqual(expect.objectContaining({ id: 'official-model-catalog:image',
      message: expect.stringContaining('compatible model catalog') }));
  });
  it('preflights a task image selection before a global image default exists', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-task-model-'));
    const config = createDefaultCreatorServicesConfig();
    const job = fakeJob('image-generation', { provider: 'openai', prompt: 'Draw a circle', officialModels: { image: 'new-image' } });
    const models = [{ id: 'new-image', modality: 'image' as const, capabilities: ['generate'], status: 'ready' as const }];
    const source = createGatewayCreatorSource({
      account: { peekState: () => ({ source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models, activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', transport: 'gateway', defaults: {}, models }) },
      manual: { read: async () => config, write: async c => c, reset: async () => config }, getLocalOrigin: () => 'http://127.0.0.1:39999',
      readJobState: () => job.state
    });
    const result = await createCreatorPreflight({ configStore: source.store,
      readConfigForJob: id => source.runForJob(id, `preflight:${id}`, () => source.store.read()),
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root,
      jobsRoot: join(root, 'jobs'), executorIds: ['image'], validateRuntimeAssets: false
    }).check(job, createImageGenerationTemplate().stages[0]!);
    expect(result.canStart).toBe(true);
    expect(result.ready).toContainEqual(expect.objectContaining({ id: 'image-provider', message: expect.stringContaining('new-image') }));
  });
  it.each([undefined, 'natural'])('allows basic official speech without style support (%s)', async style => {
    root = await mkdtemp(join(tmpdir(), 'creator-basic-speech-'));
    const config = createDefaultCreatorServicesConfig();
    const source = createGatewayCreatorSource({
      account: { peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models: [], activationError: null }),
        modelCredentials: async () => ({ accountId: 'a', modelKey: 'key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { speech: 'basic-tts' }, models: [] }) },
      manual: { read: async () => config, write: async c => c, reset: async () => config }, getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const job = fakeJob('smart-dubbing', { text: 'hello', speed: 1, ...(style ? { style } : {}) });
    const result = await createCreatorPreflight({ configStore: source.store,
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root,
      jobsRoot: join(root, 'jobs'), executorIds: ['smart-dubbing'], validateRuntimeAssets: false
    }).check(job, createSmartDubbingTemplate().stages[0]!);
    expect(result.blocked.map(item => item.id)).not.toContain('tts-style-capability');
    expect(result.canStart).toBe(true);
  });
  it.each(['reference', 'speech-style'])('blocks unverified official %s before executing', async feature => {
    root = await mkdtemp(join(tmpdir(), 'creator-official-capability-'));
    const config = createDefaultCreatorServicesConfig();
    const source = createGatewayCreatorSource({
      account: { peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models: [], activationError: null }), modelCredentials: async () => ({ accountId: 'a', modelKey: 'secret', keyVersion: '1', bindingVersion: 'a:1', baseUrl: 'https://gateway.example/v1', defaults: { image: 'image', speech: 'speech' }, models: [] }) },
      manual: { read: async () => config, write: async c => c, reset: async () => config }, getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const job = feature === 'reference'
      ? fakeJob('image-generation', { provider: 'openai', prompt: 'draw', referenceImageArtifactId: 'reference' })
      : fakeJob('smart-dubbing', { text: 'hello', style: 'professional', speed: 1 });
    const template = feature === 'reference' ? createImageGenerationTemplate() : createSmartDubbingTemplate();
    const result = await createCreatorPreflight({ configStore: source.store, readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'), resourceRoot: root, jobsRoot: join(root, 'jobs'), validateRuntimeAssets: false }).check(job, template.stages[0]!);
    expect(result.blocked.map(item => item.id)).toContain(feature === 'reference' ? 'reference-image-capability' : 'tts-style-capability');
  });
  it.each(['openai', 'codex-native'])('blocks missing reference input for %s before starting a task', async provider => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-reference-'));
    const check = createCreatorPreflight({
      configStore: { read: async () => createDefaultCreatorServicesConfig() },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root, jobsRoot: join(root, 'jobs'), executorIds: ['image'], validateRuntimeAssets: false
    });
    const job = fakeJob('image-generation', { provider, prompt: '以上传的人物照片为唯一主体，生成复古海报', referenceImageArtifactId: 'missing-artifact' });
    const result = await check.check(job, createImageGenerationTemplate().stages[0]!);
    expect(result.canStart).toBe(false);
    expect(result.blocked).toContainEqual(expect.objectContaining({ id: 'reference-image-required', message: expect.stringContaining('Upload a reference image') }));
    expect(new CreatorPreflightError(result)).toMatchObject({ code: 'creator_stage_input_missing', publicFacts: { kind: 'validation', upstreamCode: 'IMAGE_REFERENCE_MISSING' } });
  });

  it('prepares preview from the saved Bilibili source without translation or Whisper credentials', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    const job = fakeJob('video-translation', {
      sourceType: 'url', sourceUrl: 'https://www.bilibili.com/video/BV18E421w7bf?p=99',
      resultSnapshots: [{ version: 1, createdAt: '2026-10-02T00:00:00.000Z', action: 'stage-succeeded',
        stageId: 'subtitle', description: 'Subtitles', artifactRefs: {}, changedArtifactIds: [], staleArtifactIds: [],
        state: { sourceType: 'url', sourceUrl: 'https://www.bilibili.com/video/BV18E421w7bf?p=3' }
      }]
    });
    const get = vi.fn(async () => ({ platform: 'bilibili' as const, title: 'Course',
      parts: [1, 2, 3].map(index => ({ index, title: `Lesson ${index}` })) }));
    const preflight = createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: join(root, 'runtime'), jobsRoot: join(root, 'jobs'),
      executorIds: ['download'], validateRuntimeAssets: false, videoMetadataService: { get }
    });
    const stage = createVideoTranslationTemplate().stages.find(candidate => candidate.id === 'prepare-source-video')!;
    expect((await preflight.check(job, stage, { inputResultVersion: 1 })).canStart).toBe(true);
    expect(get).toHaveBeenCalledWith('https://www.bilibili.com/video/BV18E421w7bf?p=3');
    expect((await preflight.check(job, stage)).blocked).toContainEqual(expect.objectContaining({ id: 'input-result-version' }));
  });

  it.each([undefined, 3])('checks Bilibili selection for Agent stage requests: %s', async part => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.llm.source = 'codex';
    const job = fakeJob('video-translation', { sourceType: 'url',
      sourceUrl: `https://www.bilibili.com/video/BV18E421w7bf${part === undefined ? '' : `?p=${part}`}` });
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: join(root, 'runtime'), jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'], validateRuntimeAssets: false,
      videoMetadataService: { get: async () => ({ platform: 'bilibili', title: 'Course',
        parts: [1, 2, 3].map(index => ({ index, title: `Lesson ${index}` })) }) }
    }).check(job, createVideoTranslationTemplate().stages.find(stage => stage.id === 'subtitle')!);
    if (part === undefined) {
      expect(result.canStart).toBe(false);
      expect(result.blocked).toContainEqual(expect.objectContaining({ id: 'bilibili-part', message: expect.stringContaining('Select the part to translate') }));
    } else {
      expect(result.blocked.map(item => item.id)).not.toContain('bilibili-part');
    }
  });

  it('blocks a stage with missing provider credentials and provides a settings repair', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    const job = fakeJob('image-generation', { provider: 'openai', prompt: 'test' });
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['image']
    }).check(job, createImageGenerationTemplate().stages[0]!);

    expect(result.canStart).toBe(false);
    expect(result.blocked).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'image-provider',
        repair: expect.objectContaining({ deepLink: '#/settings?tab=ai-services&section=image' })
      })
    ]));
  });

  it('reports local dependency failures before creating a download stage', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const job = fakeJob('video-download', { sourceUrl: 'https://youtu.be/example' });
    const result = await createCreatorPreflight({
      configStore: { read: async () => createDefaultCreatorServicesConfig() },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['download'],
      validateRuntimeAssets: true
    }).check(job, createVideoDownloadTemplate().stages[0]!);

    expect(result.canStart).toBe(false);
    expect(result.blocked.map(item => item.id)).toEqual(expect.arrayContaining(['ffmpeg', 'ffprobe', 'yt-dlp']));
    expect(result.blocked.every(item => item.repair.label.length > 0)).toBe(true);
  });

  it('waits for Runtime verification before checking Runtime-backed stages', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const stage = createVideoDownloadTemplate().stages[0]!;
    let releaseVerification!: () => void;
    const ensureRuntimeReady = vi.fn(() => new Promise<void>(resolve => {
      releaseVerification = resolve;
    }));
    let settled = false;
    const checking = createCreatorPreflight({
      configStore: { read: async () => createDefaultCreatorServicesConfig() },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['download'],
      validateRuntimeAssets: true,
      ensureRuntimeReady
    }).check(fakeJob('video-download', { sourceUrl: 'https://youtu.be/example' }), stage)
      .then(result => {
        settled = true;
        return result;
      });

    await vi.waitFor(() => expect(ensureRuntimeReady).toHaveBeenCalledOnce());
    expect(settled).toBe(false);
    releaseVerification();
    const result = await checking;

    expect(result.blocked.map(item => item.id)).toEqual(expect.arrayContaining(['ffmpeg', 'ffprobe', 'yt-dlp']));
  });

  it('blocks a reference image when the configured provider cannot edit images', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const referencePath = join(root, 'reference.png');
    await writeFile(referencePath, 'image');
    const config = createDefaultCreatorServicesConfig();
    config.image.jimeng.apiKey = 'test-key';
    const job = fakeJob('image-generation', {
      provider: 'jimeng',
      prompt: 'test',
      referenceImageArtifactId: 'reference-image'
    });
    job.artifacts.push({
      id: 'reference-image',
      jobId: job.id,
      kind: 'reference_image',
      status: 'completed',
      version: 1,
      path: referencePath,
      scopeKey: null,
      inputFingerprint: null,
      sha256: null,
      sourceArtifactIds: [],
      metadata: {},
      createdAt: new Date(0).toISOString()
    });

    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['image']
    }).check(job, createImageGenerationTemplate().stages[0]!);

    expect(result.blocked).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'reference-image-capability' })
    ]));
  });

  it('accepts Codex subscription image generation only with checked native capability', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'codex-native';
    const stage = createImageGenerationTemplate().stages[0]!;
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['image'],
      validateRuntimeAssets: false,
      readCodexImageStatus: async () => ({ authentication: 'chatgpt', ready: true, executionMode: 'native', message: '原生工具已就绪' })
    }).check(fakeJob('image-generation', { provider: 'codex-native', prompt: 'test' }), stage);

    expect(result.blocked.map(item => item.id)).not.toContain('image-provider');
    expect(result.ready).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'image-provider', executionMode: 'local' })
    ]));
  });

  it.each([undefined, false])('blocks unchecked or unsupported Codex image capability (%s)', async available => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'codex-native';
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root, jobsRoot: join(root, 'jobs'), validateRuntimeAssets: false,
      ...(available === undefined ? {} : { readCodexImageStatus: async () => ({ authentication: 'chatgpt' as const, ready: false, executionMode: null, message: 'Runtime 不支持原生生图' }) })
    }).check(fakeJob('image-generation', { provider: 'codex-native', prompt: 'test' }), createImageGenerationTemplate().stages[0]!);
    expect(result.canStart).toBe(false);
    expect(result.blocked).toContainEqual(expect.objectContaining({ id: 'image-provider' }));
  });

  it('reports Codex API mode separately from local native generation', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root, jobsRoot: join(root, 'jobs'), validateRuntimeAssets: false,
      readCodexImageStatus: async () => ({ authentication: 'api_key', ready: true, executionMode: 'api', message: '接口需支持图片生成' })
    }).check(fakeJob('image-generation', { provider: 'codex-native', prompt: 'test' }), createImageGenerationTemplate().stages[0]!);
    expect(result.ready).toContainEqual(expect.objectContaining({ id: 'image-provider', executionMode: 'remote', message: '接口需支持图片生成' }));
  });

  it('checks the Cover source analysis executor instead of the image executor', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const stage = createCoverTemplate().stages.find(candidate => candidate.id === 'analyze-source')!;
    const result = await createCreatorPreflight({
      configStore: { read: async () => createDefaultCreatorServicesConfig() },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['cover-analysis']
    }).check(fakeJob('cover', { sourceType: 'youtube', sourceUrl: 'https://youtu.be/example' }), stage);

    expect(result.blocked.map(item => item.id)).toEqual(expect.arrayContaining(['llm', 'yt-dlp']));
  });

  it('validates Volcengine TTS with App ID and Access Token credentials', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.tts.provider = 'volcengine';
    const stage = createSmartDubbingTemplate().stages.find(candidate => candidate.id === 'tts')!;
    const preflight = createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['smart-dubbing'],
      validateRuntimeAssets: false
    });

    const blocked = await preflight.check(fakeJob('smart-dubbing', { ttsProvider: 'volcengine' }), stage);
    expect(blocked.blocked.map(item => item.id)).toContain('tts');

    config.tts.volcengine.appId = 'app-id';
    config.tts.volcengine.accessToken = 'access-token';
    const ready = await preflight.check(fakeJob('smart-dubbing', { ttsProvider: 'volcengine' }), stage);
    expect(ready.blocked.map(item => item.id)).not.toContain('tts');
  });

  it('accepts an API key without an App ID for Doubao TTS 2.0', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.tts.provider = 'volcengine';
    // The default cluster is the 2.0 one, which only needs the API key.
    config.tts.volcengine.accessToken = 'api-key';
    const stage = createSmartDubbingTemplate().stages.find(candidate => candidate.id === 'tts')!;
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['smart-dubbing'],
      validateRuntimeAssets: false
    }).check(fakeJob('smart-dubbing', { ttsProvider: 'volcengine' }), stage);

    expect(result.blocked.map(item => item.id)).not.toContain('tts');
  });

  it('blocks Volcengine transcription when its shared credentials are missing', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'volcengine';
    const stage = createVideoTranslationTemplate().stages.find(candidate => candidate.id === 'subtitle')!;
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    }).check(fakeJob('video-translation', {
      sourceType: 'file',
      sourceArtifactId: 'missing-source'
    }), stage);

    expect(result.blocked.map(item => item.id)).toContain('transcription-config');
  });

  it('rejects a non-HTTP custom translation endpoint before execution', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    Object.assign(config.llm, { source: 'custom', baseUrl: 'file:///invalid', model: 'text', apiKey: 'configured' });
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root, jobsRoot: join(root, 'jobs'), executorIds: ['krillinai'], validateRuntimeAssets: false
    }).check(fakeJob('video-translation', { sourceType: 'url', sourceUrl: 'https://youtu.be/example' }),
      createVideoTranslationTemplate().stages.find(candidate => candidate.id === 'subtitle')!);
    expect(result.blocked.map(item => item.id)).toContain('llm');
  });

  it('accepts automatically resolved Codex credentials for subtitle translation', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.llm.source = 'codex';
    config.llm.apiKey = 'internal-bridge-key';
    config.llm.model = 'gpt-5.6-sol';
    const stage = createVideoTranslationTemplate().stages.find(candidate => candidate.id === 'subtitle')!;
    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    }).check(fakeJob('video-translation', {
      sourceType: 'url',
      sourceUrl: 'https://youtu.be/example'
    }), stage);

    expect(result.blocked.map(item => item.id)).not.toContain('llm');
    expect(result.ready).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'llm', executionMode: 'local' })
    ]));
  });

  it('blocks auto-clip v3 preflight on missing ASR and LLM for local/non-YouTube inputs, defaults sourceLanguage to auto, and preserves YouTube platform caption exemption', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-autoclip-'));
    const config = createDefaultCreatorServicesConfig();
    const stage = createAutoClipTemplate().stages.find(candidate => candidate.id === 'clip')!;
    const preflight = createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    });

    // Local video missing both LLM and ASR -> blocked on llm & transcription-config, no transcription-language-unknown warning
    const localBlocked = await preflight.check(fakeJob('auto-clip', {
      sourceType: 'file',
      sourceArtifactId: null
    }), stage);
    expect(localBlocked.blocked.map(item => item.id)).toEqual(expect.arrayContaining(['llm', 'transcription-config']));
    expect(localBlocked.warning.map(item => item.id)).not.toContain('transcription-language-unknown');
    expect(new CreatorPreflightError({
      ...localBlocked,
      blocked: localBlocked.blocked.filter(item => item.id === 'transcription-config')
    }).code).toBe('creator_transcription_config_missing');

    // Non-YouTube URL missing ASR -> blocked on transcription-config
    const bilibiliBlocked = await preflight.check(fakeJob('auto-clip', {
      sourceType: 'url',
      sourceUrl: 'https://www.bilibili.com/video/BV18E421w7bf'
    }), stage);
    expect(bilibiliBlocked.blocked.map(item => item.id)).toContain('transcription-config');
    expect(new CreatorPreflightError({
      ...bilibiliBlocked,
      blocked: bilibiliBlocked.blocked.filter(item => item.id === 'transcription-config')
    }).code).toBe('creator_transcription_config_missing');

    // OpenAI ASR with apiKey set but missing baseUrl or model must still be blocked on transcription-config
    const partialConfig = createDefaultCreatorServicesConfig();
    partialConfig.transcription.provider = 'openai';
    partialConfig.transcription.openai = { baseUrl: '', model: 'whisper-1', apiKey: 'test-key' };
    const partialPreflight = createCreatorPreflight({
      configStore: { read: async () => partialConfig },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: root,
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    });
    const missingBaseUrl = await partialPreflight.check(fakeJob('auto-clip', {
      sourceType: 'file',
      sourceArtifactId: null
    }), stage);
    expect(missingBaseUrl.blocked.map(item => item.id)).toContain('transcription-config');

    partialConfig.transcription.openai = { baseUrl: 'https://api.openai.com/v1', model: 'whisper-1', apiKey: 'test-key' };
    const readyOpenAi = await partialPreflight.check(fakeJob('auto-clip', {
      sourceType: 'file',
      sourceArtifactId: null
    }), stage);
    expect(readyOpenAi.ready.map(item => item.id)).toContain('transcription-config');
    expect(readyOpenAi.blocked.map(item => item.id)).not.toContain('transcription-config');

    // Public YouTube URL preserves canTryPlatformCaptions exemption (not blocked on transcription, still checks llm)
    const youtubeExempt = await preflight.check(fakeJob('auto-clip', {
      sourceType: 'url',
      sourceUrl: 'https://www.youtube.com/watch?v=demo123'
    }), stage);
    expect(youtubeExempt.blocked.map(item => item.id)).toContain('llm');
    expect(youtubeExempt.blocked.map(item => item.id)).not.toContain('transcription');
    expect(youtubeExempt.blocked.map(item => item.id)).not.toContain('transcription-config');
  });

  it('resolves historical stale inputs the same way as StageRunner', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-preflight-'));
    const referencePath = join(root, 'reference.png');
    await writeFile(referencePath, 'image');
    const config = createDefaultCreatorServicesConfig();
    config.image.openai.apiKey = 'test-key';
    config.image.openai.baseUrl = 'https://example.test/v1';
    config.image.openai.model = 'image-model';
    const job = fakeJob('image-generation', {
      provider: 'openai',
      prompt: 'test',
      referenceImageArtifactId: 'reference-image',
      resultSnapshots: [{
        version: 1,
        createdAt: new Date(0).toISOString(),
        action: 'generate',
        stageId: 'generate',
        description: 'historical',
        artifactRefs: { reference_image: ['reference-image'] },
        changedArtifactIds: ['reference-image'],
        staleArtifactIds: [],
        state: { referenceImageArtifactId: 'reference-image', provider: 'openai' }
      }]
    });
    job.artifacts.push({
      id: 'reference-image',
      jobId: job.id,
      kind: 'reference_image',
      status: 'stale',
      version: 1,
      path: referencePath,
      scopeKey: null,
      inputFingerprint: null,
      sha256: null,
      sourceArtifactIds: [],
      metadata: {},
      createdAt: new Date(0).toISOString()
    });

    const result = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(root, 'runtime'),
      jobsRoot: join(root, 'jobs'),
      executorIds: ['image']
    }).check(job, createImageGenerationTemplate().stages[0]!, { inputResultVersion: 1 });

    expect(result.blocked.map(item => item.id)).not.toContain('input-artifact:reference_image');
    expect(result.ready.map(item => item.id)).toContain('input-file:reference-image');
  });

  it('requires no LLM key or official text model for same-language translation preflight', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-same-lang-preflight-'));
    const config = createDefaultCreatorServicesConfig();
    config.llm.source = 'custom';
    config.llm.baseUrl = '';
    config.llm.apiKey = '';
    config.llm.model = '';
    const stage = createVideoTranslationTemplate().stages.find(candidate => candidate.id === 'subtitle')!;
    const preflight = createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root,
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    });

    const sameLangResult = await preflight.check(fakeJob('video-translation', {
      sourceType: 'url',
      sourceUrl: 'https://www.youtube.com/watch?v=demo',
      sourceLanguage: 'zh_cn',
      targetLanguage: 'zh-CN',
      preferPlatformCaptions: true
    }), stage);
    expect(sameLangResult.canStart).toBe(true);
    expect(sameLangResult.blocked).toEqual([]);
    expect([...sameLangResult.ready, ...sameLangResult.blocked].map(item => item.id)).not.toContain('llm');

    for (const pair of [
      { sourceLanguage: 'auto', targetLanguage: 'zh_cn' },
      { sourceLanguage: 'zh_cn', targetLanguage: 'zh_tw' }
    ]) {
      const diffLangResult = await preflight.check(fakeJob('video-translation', {
        sourceType: 'url',
        sourceUrl: 'https://www.youtube.com/watch?v=demo',
        ...pair,
        preferPlatformCaptions: true
      }), stage);
      expect(diffLangResult.canStart).toBe(false);
      expect(diffLangResult.blocked.map(item => item.id)).toContain('llm');
    }

    const officialSource = createGatewayCreatorSource({
      account: {
        peekState: () => ({
          source: 'gateway', authState: 'signed_in', activationState: 'ready',
          account: { id: 'a', email: 'a@example.test', verified: true },
          bindingVersion: 'a:1', models: [], activationError: null
        }),
        modelCredentials: async () => ({
          accountId: 'a', modelKey: 'customer-key', keyVersion: '1', bindingVersion: 'a:1',
          baseUrl: 'https://gateway.example/v1', defaults: {}, models: []
        })
      },
      manual: { read: async () => config, write: async c => c, reset: async () => config },
      getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const validateOfficialModel = vi.fn(async () => {});
    const officialResult = await createCreatorPreflight({
      configStore: officialSource.store,
      validateOfficialModel,
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root,
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    }).check(fakeJob('video-translation', {
      sourceType: 'url',
      sourceUrl: 'https://www.youtube.com/watch?v=demo',
      sourceLanguage: 'en',
      targetLanguage: 'en-US',
      preferPlatformCaptions: true
    }), stage);
    expect(officialResult.canStart).toBe(true);
    expect(validateOfficialModel).not.toHaveBeenCalledWith('text', expect.anything());
  });

  it('allows legacy jobs with a target_subtitle artifact and empty resultSnapshots when inputResultVersion is undefined', async () => {
    root = await mkdtemp(join(tmpdir(), 'creator-legacy-empty-snapshots-'));
    const subtitlePath = join(root, 'target.srt');
    await writeFile(subtitlePath, '1\n00:00:00,000 --> 00:00:02,000\nHello legacy\n');
    const outputVideoPath = join(root, 'horizontal.mp4');
    await writeFile(outputVideoPath, 'fake-mp4-content');
    const config = createDefaultCreatorServicesConfig();
    const template = createVideoTranslationTemplate();
    const renderStage = template.stages.find(candidate => candidate.id === 'render-horizontal')!;
    const legacyJob = fakeJob('video-translation', {
      sourceType: 'url',
      sourceUrl: 'https://youtu.be/demo',
      sourceLanguage: 'en',
      targetLanguage: 'zh_cn',
      resultSnapshots: []
    });
    legacyJob.artifacts = [{
      id: 'legacy-target-srt',
      jobId: legacyJob.id,
      kind: 'target_subtitle',
      version: 1,
      status: 'completed',
      path: subtitlePath,
      scopeKey: null,
      inputFingerprint: null,
      sha256: null,
      sourceArtifactIds: [],
      metadata: {},
      createdAt: legacyJob.createdAt
    }];

    const preflightResult = await createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('darwin', 'arm64'),
      resourceRoot: root,
      jobsRoot: join(root, 'jobs'),
      executorIds: ['krillinai'],
      validateRuntimeAssets: false
    }).check(legacyJob, renderStage, { inputResultVersion: undefined });
    expect(preflightResult.canStart).toBe(true);
    expect(preflightResult.blocked).toEqual([]);
    expect(preflightResult.ready.map(item => item.id)).toContain('input-file:legacy-target-srt');

    const db = openRuntimeDatabase(join(root, 'app.sqlite'));
    try {
      const repository = createCreatorRepository(db);
      const templates = createDefaultCreatorTemplateRegistry();
      const service = createCreatorService({ repository, templates });
      const created = service.createJob({
        projectId: 'project-legacy',
        templateId: 'video-translation',
        state: {
          sourceType: 'url',
          sourceUrl: 'https://youtu.be/demo',
          sourceLanguage: 'en',
          targetLanguage: 'zh_cn',
          resultSnapshots: []
        }
      });
      const insertedTarget = repository.insertArtifact({
        jobId: created.id,
        kind: 'target_subtitle',
        status: 'completed',
        path: subtitlePath,
        scopeKey: null,
        inputFingerprint: null,
        sha256: null,
        sourceArtifactIds: [],
        metadata: {}
      });
      const receivedInputs: string[][] = [];
      const runner = createCreatorStageRunner({
        repository,
        templates,
        workRoot: join(root, 'jobs'),
        executors: [{
          id: 'krillinai',
          async run(stageInput) {
            receivedInputs.push(stageInput.inputArtifacts.map(artifact => artifact.id));
            return {
              outputs: [{ kind: 'horizontal_video', status: 'completed', path: outputVideoPath, metadata: {} }]
            };
          }
        }]
      });
      try {
        const stageRun = await runner.run(created.id, 'render-horizontal');
        expect(stageRun.status).toBe('succeeded');
        expect(receivedInputs).toEqual([[insertedTarget.id]]);
      } finally {
        await runner.close();
      }
    } finally {
      db.close();
    }
  });
});

function fakeJob(templateId: string, state: Record<string, CreatorJson>): CreatorJob {
  return {
    id: 'job-preflight',
    projectId: 'project-preflight',
    templateId,
    templateVersion: templateId === 'image-generation' ? 2 : 2,
    status: 'draft',
    revision: 0,
    state,
    agentThreadId: null,
    stages: [],
    artifacts: [],
    providerRequests: [],
    activities: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString()
  };
}
