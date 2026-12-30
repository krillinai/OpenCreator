import {
  defaultVideoGenerationModels,
  gatewayVideoSizes,
  googleOmniVideoDurations,
  googleOmniVideoSizes,
  videoGenerationDurations,
  videoGenerationSizes,
  type CreateVideoGenerationRequest,
  type PublicErrorFacts,
  type RuntimeErrorCode,
  type VideoGenerationProvider,
  type VideoGenerationResult,
  type VideoGenerationStatus
} from '@opencreator/protocol';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { CreatorServicesConfig } from '@opencreator/protocol';
import type { CreatorServicesConfigStore } from '../creator-services/config-store.js';
import { createKlingAuthorization } from '../creator-services/kling-auth.js';
import {
  downloadLxmoneVideo,
  LxmoneUpstreamError,
  LxmoneValidationError,
  pollLxmoneVideoJob,
  submitLxmoneVideoJob,
  type LxmoneSleep
} from '../creator-services/lxmone.js';
import {
  appendEndpointPath,
  creatorProviderEndpoint,
  creatorServiceErrorInfo,
  creatorServiceFailureFacts,
  fetchCreatorService,
  isRecord
} from '../creator-services/upstream-fetch.js';
import { publicFactsFromFailure } from '../creator/public-error-facts.js';
import type { GatewayCreatorBinding } from '../gateway/creator-service-source.js';
import { writePrivateJsonFile } from '../config/private-json-file.js';

const MAX_PROMPT_LENGTH = 4_000;
const MAX_REFERENCE_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
const MAX_OMNI_VIDEO_BYTES = 40 * 1024 * 1024;
const MAX_OMNI_JSON_BYTES = 64 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 180_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const SAFE_RESULT_ID = /^[A-Za-z0-9_-]{12,64}$/;
const videoProviders = ['seedance', 'kling', 'veo', 'lxmone'] as const;

type StoredVideoGeneration = {
  result: VideoGenerationResult;
  upstreamId: string;
  generationMode?: 'text-to-video' | 'image-to-video';
  gateway?: { accountId: string; bindingVersion: string; logicalId: string; params: Record<string, unknown> };
};

export type VideoGenerationOperationOptions = {
  signal?: AbortSignal;
  onDownloadStart?(): void;
  logicalId?: string;
  onPending?(id: string): void;
  onGatewayBinding?(binding: { accountId: string; bindingVersion: string; logicalId: string }): void;
  onGatewayRequest?(id: string): void;
};

export type VideoGenerationService = {
  uploadReference?(content: Buffer, mime: string): Promise<{ assetId: string; expiresAt: string }>;
  create(
    request: CreateVideoGenerationRequest,
    options?: VideoGenerationOperationOptions
  ): Promise<VideoGenerationResult>;
  get(id: string): Promise<VideoGenerationResult>;
  getGatewayBinding?(id: string): Promise<{ accountId: string; bindingVersion: string; logicalId: string; requestId?: string } | undefined>;
  refresh(id: string, options?: VideoGenerationOperationOptions): Promise<VideoGenerationResult>;
  read(id: string): Promise<{ result: VideoGenerationResult; content: Buffer }>;
  copyTo(id: string, destination: string): Promise<VideoGenerationResult>;
};

export class VideoGenerationError extends Error {
  constructor(
    readonly code: Extract<RuntimeErrorCode,
      | 'VALIDATION_FAILED'
      | 'VIDEO_GENERATION_CONFIG_REQUIRED'
      | 'VIDEO_GENERATION_UPSTREAM_ERROR'
      | 'credits_insufficient'
      | 'VIDEO_GENERATION_RESULT_NOT_FOUND'
      | 'VIDEO_GENERATION_NOT_READY'
      | 'VIDEO_GENERATION_STORAGE_FAILED'>,
    message: string,
    readonly statusCode: number,
    readonly publicFacts?: PublicErrorFacts
  ) {
    super(message);
    this.name = 'VideoGenerationError';
  }
}

export function createVideoGenerationService(input: {
  dataDir: string;
  configStore: CreatorServicesConfigStore;
  fetchImpl?: typeof fetch;
  sleep?: LxmoneSleep;
  now?: () => Date;
  createId?: () => string;
  gatewaySource?: { binding(): Promise<GatewayCreatorBinding | undefined> };
}): VideoGenerationService {
  const rootDir = resolve(input.dataDir, 'video-generation');
  const now = input.now ?? (() => new Date());
  const createId = input.createId ?? (() => randomBytes(12).toString('base64url'));

  async function readStored(id: string): Promise<StoredVideoGeneration> {
    validateResultId(id);
    try {
      const value = JSON.parse(await readFile(metadataPath(id), 'utf8')) as unknown;
      if (!isStoredVideoGeneration(value) || value.result.id !== id) throw new Error('invalid metadata');
      return value;
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new VideoGenerationError('VIDEO_GENERATION_RESULT_NOT_FOUND', 'Video generation job was not found', 404);
      }
      if (error instanceof VideoGenerationError) throw error;
      throw new VideoGenerationError('VIDEO_GENERATION_STORAGE_FAILED', 'Video generation metadata is unavailable', 500);
    }
  }

  async function writeStored(value: StoredVideoGeneration) {
    try {
      await mkdir(resultDir(value.result.id), { recursive: true, mode: 0o700 });
      await writePrivateJsonFile(metadataPath(value.result.id), value);
    } catch {
      throw new VideoGenerationError('VIDEO_GENERATION_STORAGE_FAILED', 'Video generation metadata could not be stored', 500);
    }
  }

  async function gatewayCall(binding: GatewayCreatorBinding, resource: string, options: VideoGenerationOperationOptions, params?: Record<string, unknown>, logicalId?: string, timeoutMs = REQUEST_TIMEOUT_MS) {
    const response = await (input.fetchImpl ?? fetch)(`${binding.baseUrl}/${resource}`, {
      method: params ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(options.signal ? [options.signal] : [])]),
      headers: { Authorization: `Bearer ${binding.apiKey}`, 'Content-Type': 'application/json', ...(logicalId ? { 'Idempotency-Key': logicalId } : {}) },
      ...(params ? { body: JSON.stringify(params) } : {})
    });
    if (!response.ok) {
      const failure = await creatorServiceErrorInfo(response, 'Official video', 'opencreator-gateway-video');
      throw videoGenerationHttpError(response.status, failure.message, failure.publicFacts);
    }
    return response;
  }
  async function refreshGateway(stored: StoredVideoGeneration, options: VideoGenerationOperationOptions) {
    const source = await input.gatewaySource?.binding();
    if (!source || source.accountId !== stored.gateway?.accountId) throw new VideoGenerationError('VIDEO_GENERATION_CONFIG_REQUIRED', 'Sign in with the original task account to check the video', 403);
    if (stored.result.status === 'completed' || stored.result.status === 'failed') return stored.result;
    const response = stored.upstreamId
      ? await gatewayCall(source, `requests/${encodeURIComponent(stored.upstreamId)}`, options)
      : await gatewayCall(source, 'video/jobs', options, stored.gateway.params, stored.gateway.logicalId);
    const payload = await response.json() as { requestId?: string; state?: string; status?: string; phase?: string; progress?: number | null; errorCode?: string };
    if (!payload.requestId || !/^(?:ocdir|ocreq)_[a-f0-9]{48}$/.test(payload.requestId)
      || response.headers.get('X-Request-ID') !== payload.requestId || stored.upstreamId && stored.upstreamId !== payload.requestId
      || !['submitting', 'waiting_upstream', 'succeeded', 'failed', 'canceled', 'outcome_unknown'].includes(payload.state ?? '')) throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'Invalid official video receipt', 502);
    stored.upstreamId = payload.requestId;
    options.onGatewayRequest?.(payload.requestId);
    const completed = payload.state === 'succeeded';
    const failed = ['failed','canceled'].includes(payload.state ?? '');
    let failureFacts: PublicErrorFacts | undefined;
    if (payload.state === 'failed' && payload.errorCode === 'video_submit_rejected') {
      try {
        await gatewayCall(source, `requests/${encodeURIComponent(stored.upstreamId)}/result`, options);
      } catch (error) {
        if (!(error instanceof VideoGenerationError)) throw error;
        if (error.statusCode !== 409 && error.statusCode !== 410) {
          if (error.publicFacts?.requestId !== stored.upstreamId) throw error;
          failureFacts = error.publicFacts;
        }
      }
    }
    const progressKnown = typeof payload.progress === 'number' && Number.isFinite(payload.progress) && payload.progress >= 0 && payload.progress <= 100;
    const phase = completed || payload.phase === 'downloading' ? 'downloading' : payload.state === 'outcome_unknown' ? 'reconciling' : payload.status === 'queued' ? 'queued' : payload.phase === 'preparing' ? 'preparing' : 'generating';
    const failureMessage = payload.errorCode === 'video_preparation_failed'
      ? 'Could not prepare the video references. Reserved credits have been released.'
      : payload.errorCode === 'video_reconciliation_expired'
        ? 'The video task could not be confirmed; reserved credits have been released'
        : 'The official video service could not complete this task';
    stored.result = { ...stored.result, status: failed ? 'failed' : phase === 'queued' || phase === 'preparing' ? 'queued' : 'in_progress',
      phase, progress: completed ? 90 : progressKnown ? Math.min(payload.progress!, 90) : 0, progressKnown: completed || progressKnown,
      ...(failed ? { error: failureMessage,
        publicFacts: failureFacts ?? { kind: 'provider-failed', provider: 'opencreator-gateway-video',
          ...(payload.errorCode ? { upstreamCode: payload.errorCode } : {}), requestId: stored.upstreamId } } : {}), updatedAt: now().toISOString() };
    await writeStored(stored);
    if (completed) {
      options.onDownloadStart?.();
      const response = await gatewayCall(source, `requests/${encodeURIComponent(stored.upstreamId)}/result`, options, undefined, undefined, DOWNLOAD_TIMEOUT_MS);
      const reader = response.body?.getReader(); const chunks: Buffer[] = []; let size = 0;
      if (!reader) throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The official video result is empty', 502);
      for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.length; if (size > MAX_VIDEO_BYTES) { await reader.cancel(); throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video result is too large', 502); } chunks.push(Buffer.from(chunk.value)); }
      const content = Buffer.concat(chunks);
      if (!content.length) throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The official video result is empty', 502);
      await writeFile(videoPath(stored.result.id), content, { mode: 0o600 });
      stored.result = { ...stored.result, status: 'completed', phase: undefined, progress: 100, progressKnown: true, fileName: `OpenCreator-video-${stored.result.id}.mp4`, mime: 'video/mp4', size: content.length, updatedAt: now().toISOString() };
      await writeStored(stored);
    }
    return stored.result;
  }

  async function completeFromPayload(
    stored: StoredVideoGeneration,
    payload: Record<string, unknown>,
    config: CreatorServicesConfig,
    options: VideoGenerationOperationOptions = {}
  ): Promise<StoredVideoGeneration> {
    if (stored.result.provider === 'veo') {
      options.onDownloadStart?.();
      return storeCompletedVideo(stored, readOmniVideo(payload));
    }
    if (stored.result.provider === 'lxmone') {
      options.onDownloadStart?.();
      const operation = operationSignal(options.signal, DOWNLOAD_TIMEOUT_MS);
      let content: Buffer;
      try {
        content = await downloadLxmoneVideo({
          upstreamId: stored.upstreamId,
          baseUrl: config.video.lxmone.baseUrl,
          apiKey: config.video.lxmone.apiKey,
          payload,
          proxy: config.proxy.trim(),
          signal: operation.signal,
          maxBytes: MAX_VIDEO_BYTES,
          sleep: input.sleep,
          fetchImpl: input.fetchImpl
        });
      } catch (error) {
        throw mapLxmoneVideoError(error, operation.signal.aborted && options.signal?.aborted !== true);
      } finally {
        operation.cleanup();
      }
      return storeCompletedVideo(stored, content);
    }
    const download = resolveVideoDownload(stored, payload);
    options.onDownloadStart?.();
    const operation = operationSignal(options.signal, DOWNLOAD_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetchCreatorService({
        endpoint: download.endpoint,
        method: 'GET',
        headers: download.headers,
        proxy: config.proxy.trim(),
        signal: operation.signal,
        maxResponseBytes: MAX_VIDEO_BYTES,
        fetchImpl: input.fetchImpl
      });
    } catch (error) {
      throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The generated video could not be downloaded', 502,
        publicFactsFromFailure(error, stored.result.provider, { timedOut: operation.signal.aborted && options.signal?.aborted !== true }));
    } finally {
      operation.cleanup();
    }
    if (!response.ok) {
      const failure = await creatorServiceErrorInfo(response, 'Video download', stored.result.provider);
      throw new VideoGenerationError(
        'VIDEO_GENERATION_UPSTREAM_ERROR',
        failure.message,
        502,
        failure.publicFacts
      );
    }
    const content = Buffer.from(await response.arrayBuffer());
    return storeCompletedVideo(stored, content);
  }

  async function storeCompletedVideo(stored: StoredVideoGeneration, content: Buffer): Promise<StoredVideoGeneration> {
    if (content.length === 0 || content.length > MAX_VIDEO_BYTES) {
      throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video provider returned an invalid video file', 502);
    }
    const result: VideoGenerationResult = {
      ...stored.result,
      status: 'completed',
      progress: 100,
      fileName: `OpenCreator-video-${stored.result.id}.mp4`,
      mime: 'video/mp4',
      size: content.length,
      progressKnown: true,
      error: undefined,
      publicFacts: undefined,
      updatedAt: now().toISOString()
    };
    try {
      await writeFile(videoPath(result.id), content, { mode: 0o600, flag: 'wx' });
      await writeStored({ ...stored, result });
    } catch (error) {
      await rm(videoPath(result.id), { force: true }).catch(() => undefined);
      if (error instanceof VideoGenerationError) throw error;
      throw new VideoGenerationError('VIDEO_GENERATION_STORAGE_FAILED', 'The generated video could not be stored', 500);
    }
    return { ...stored, result };
  }

  return {
    async uploadReference(content, mime) {
      const gateway = await input.gatewaySource?.binding();
      if (!gateway || !gateway.models.video) throw new VideoGenerationError('VIDEO_GENERATION_CONFIG_REQUIRED', 'Sign in to upload official video references', 403);
      if (!content.length || content.length > 100_000_000 || !/^(image|audio|video)\/[a-z0-9.+-]+$/i.test(mime)) throw new VideoGenerationError('VALIDATION_FAILED', 'Invalid video reference upload', 400);
      const response = await (input.fetchImpl ?? fetch)(`${gateway.baseUrl}/video/assets`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { Authorization: `Bearer ${gateway.apiKey}`, 'Content-Type': mime }, body: new Uint8Array(content) });
      if (!response.ok) {
        const failure = await creatorServiceErrorInfo(response, 'Official video upload', 'opencreator-gateway-video');
        throw videoGenerationHttpError(response.status, failure.message, failure.publicFacts);
      }
      const result = await response.json() as { assetId?: string; expiresAt?: string };
      if (!result.assetId || !/^ocasset_[a-f0-9]{48}$/.test(result.assetId) || !result.expiresAt || !Number.isFinite(Date.parse(result.expiresAt))) throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'Invalid video upload receipt', 502);
      return { assetId: result.assetId, expiresAt: result.expiresAt };
    },
    async create(request, options = {}) {
      const gateway = await input.gatewaySource?.binding();
      validateRequest(request, gateway === undefined);
      if (gateway) {
        if (!gateway.models.video || (request.referenceImage && !gateway.capabilities?.video?.includes('image_to_video'))) throw new VideoGenerationError('VIDEO_GENERATION_CONFIG_REQUIRED', 'The official route does not provide this video capability', 400);
        if (request.model && request.model !== gateway.models.video) throw new VideoGenerationError('VALIDATION_FAILED', 'Select an official video model for this task', 400);
        const model = gateway.catalog?.find(candidate => candidate.modality === 'video' && candidate.id === gateway.models.video);
        if (!model || !gatewayVideoSizes(model).includes(request.size) || !model.durations?.includes(request.duration)) throw new VideoGenerationError('VALIDATION_FAILED', 'The official video model does not support this size or duration', 400);
        const id = createId(); validateResultId(id);
        const logicalId = gateway.logicalId ?? options.logicalId ?? id;
        options.onGatewayBinding?.({accountId:gateway.accountId,bindingVersion:gateway.bindingVersion,logicalId});
        const params: Record<string, unknown> = { model: gateway.models.video, prompt: request.prompt.trim(), duration: request.duration, size: request.size,
          ...(request.generateAudio === undefined ? {} : { generate_audio: request.generateAudio }) };
        const images = [...(request.referenceImage ? [referenceImageDataUrl(request.referenceImage)] : []), ...(request.references ?? []).filter(ref => ref.role === 'image').map(ref => ref.assetId)];
        if (images.length) params.images = images;
        for (const [role, key] of [['video', 'referenceVideos'], ['audio', 'referenceAudios']] as const) {
          const refs = (request.references ?? []).filter(ref => ref.role === role).map(ref => ref.assetId);
          if (refs.length) params[key] = refs;
        }
        for (const role of ['firstFrame', 'lastFrame'] as const) {
          const ref = request.references?.find(candidate => candidate.role === role);
          if (ref) params[role] = ref.assetId;
        }
        const stored: StoredVideoGeneration = { upstreamId: '', gateway: { accountId: gateway.accountId, bindingVersion: gateway.bindingVersion, logicalId, params }, result: { id, prompt: request.prompt.trim(), provider: request.provider, model: gateway.models.video, videoSize: request.size, duration: request.duration, status: 'queued', progress: 0, progressKnown: false, createdAt: now().toISOString(), updatedAt: now().toISOString() } };
        await writeStored(stored); options.onPending?.(id);
        return refreshGateway(stored, options);
      }
      const config = await input.configStore.read();
      const operation = operationSignal(options.signal, REQUEST_TIMEOUT_MS);
      let remote: RemoteVideoJob;
      try {
        remote = await createRemoteVideoJob(request, config, operation.signal, input.fetchImpl, options.logicalId);
      } catch (error) {
        if (error instanceof VideoGenerationError) throw error;
        if (error instanceof LxmoneValidationError || error instanceof LxmoneUpstreamError) {
          throw mapLxmoneVideoError(error, operation.signal.aborted && options.signal?.aborted !== true);
        }
        throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video generation provider could not be reached', 502,
          publicFactsFromFailure(error, request.provider, { timedOut: operation.signal.aborted && options.signal?.aborted !== true }));
      } finally {
        operation.cleanup();
      }

      const id = createId();
      validateResultId(id);
      const timestamp = now().toISOString();
      let stored: StoredVideoGeneration = {
        upstreamId: remote.upstreamId,
        generationMode: request.referenceImage ? 'image-to-video' : 'text-to-video',
        result: {
          id,
          prompt: request.prompt.trim(),
          provider: request.provider,
          model: remote.model,
          videoSize: request.size,
          duration: request.duration,
          status: remote.status,
          progress: remote.progress,
          progressKnown: remote.progressKnown,
          error: remote.error,
          publicFacts: remote.publicFacts,
          createdAt: timestamp,
          updatedAt: timestamp
        }
      };
      try {
        await mkdir(resultDir(id), { recursive: true, mode: 0o700 });
        if (remote.status === 'completed') {
          stored = await completeFromPayload(stored, remote.payload, config, options);
        } else {
          await writeStored(stored);
        }
      } catch (error) {
        await rm(resultDir(id), { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
      if (request.provider === 'veo') options.onPending?.(id);
      return stored.result;
    },
    async get(id) {
      return (await readStored(id)).result;
    },
    async getGatewayBinding(id) {
      const { gateway, upstreamId } = await readStored(id);
      return gateway ? { accountId: gateway.accountId, bindingVersion: gateway.bindingVersion, logicalId: gateway.logicalId, ...(upstreamId ? { requestId: upstreamId } : {}) } : undefined;
    },
    async refresh(id, options = {}) {
      let stored = await readStored(id);
      if (stored.gateway) return refreshGateway(stored, options);
      if (stored.result.status === 'completed' || stored.result.status === 'failed') return stored.result;
      if (stored.result.provider === 'veo' && stored.result.model !== defaultVideoGenerationModels.veo) {
        const publicFacts: PublicErrorFacts = { kind: 'provider-failed', provider: 'veo', upstreamCode: 'model_retired' };
        stored.result = { ...stored.result, status: 'failed', error: readJobError(publicFacts), publicFacts, updatedAt: now().toISOString() };
        await writeStored(stored);
        return stored.result;
      }
      const config = await input.configStore.read();
      const operation = operationSignal(options.signal, REQUEST_TIMEOUT_MS);
      let remote: RemoteVideoJob;
      try {
        remote = await refreshRemoteVideoJob(stored, config, operation.signal, input.fetchImpl, input.sleep);
      } catch (error) {
        if (error instanceof VideoGenerationError) throw error;
        if (error instanceof LxmoneValidationError || error instanceof LxmoneUpstreamError) {
          throw mapLxmoneVideoError(error, operation.signal.aborted && options.signal?.aborted !== true);
        }
        throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video generation status could not be refreshed', 502,
          publicFactsFromFailure(error, stored.result.provider, { timedOut: operation.signal.aborted && options.signal?.aborted !== true }));
      } finally {
        operation.cleanup();
      }

      stored = {
        ...stored,
        result: {
          ...stored.result,
          status: remote.status,
          progress: remote.progress,
          progressKnown: remote.progressKnown,
          error: remote.error,
          publicFacts: remote.publicFacts,
          updatedAt: now().toISOString()
        }
      };
      if (remote.status === 'completed') {
        stored = await completeFromPayload(stored, remote.payload, config, options);
      } else {
        await writeStored(stored);
      }
      return stored.result;
    },
    async read(id) {
      const stored = await readStored(id);
      if (stored.result.status !== 'completed' || !stored.result.fileName || !stored.result.mime) {
        throw new VideoGenerationError('VIDEO_GENERATION_NOT_READY', 'Generated video is not ready', 409);
      }
      try {
        return { result: stored.result, content: await readFile(videoPath(id)) };
      } catch (error) {
        if (isNotFoundError(error)) {
          throw new VideoGenerationError('VIDEO_GENERATION_RESULT_NOT_FOUND', 'Generated video file was not found', 404);
        }
        throw new VideoGenerationError('VIDEO_GENERATION_STORAGE_FAILED', 'Generated video is unavailable', 500);
      }
    },
    async copyTo(id, destination) {
      const stored = await readStored(id);
      if (stored.result.status !== 'completed' || !stored.result.fileName || !stored.result.mime) {
        throw new VideoGenerationError('VIDEO_GENERATION_NOT_READY', 'Generated video is not ready', 409);
      }
      try {
        await copyFile(videoPath(id), destination);
        return stored.result;
      } catch (error) {
        if (isNotFoundError(error)) {
          throw new VideoGenerationError('VIDEO_GENERATION_RESULT_NOT_FOUND', 'Generated video file was not found', 404);
        }
        throw new VideoGenerationError('VIDEO_GENERATION_STORAGE_FAILED', 'Generated video could not be copied', 500);
      }
    }
  };

  function resultDir(id: string) {
    return resolve(rootDir, id);
  }

  function metadataPath(id: string) {
    return resolve(resultDir(id), 'result.json');
  }

  function videoPath(id: string) {
    return resolve(resultDir(id), 'video.mp4');
  }
}

type RemoteVideoJob = {
  upstreamId: string;
  model: string;
  payload: Record<string, unknown>;
  status: VideoGenerationStatus;
  progress: number;
  progressKnown: boolean;
  error?: string;
  publicFacts?: PublicErrorFacts;
};

async function createRemoteVideoJob(
  request: CreateVideoGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch,
  logicalId?: string
): Promise<RemoteVideoJob> {
  if (request.provider === 'kling') return await createKlingVideoJob(request, config, signal, fetchImpl);
  if (request.provider === 'veo') return await createOmniVideoJob(request, config, signal, fetchImpl);
  if (request.provider === 'lxmone') return await createLxmoneVideoJob(request, config, signal, fetchImpl, logicalId);
  return await createSeedanceVideoJob(request, config, signal, fetchImpl);
}

async function refreshRemoteVideoJob(
  stored: StoredVideoGeneration,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch,
  sleep?: LxmoneSleep
): Promise<RemoteVideoJob> {
  const provider = stored.result.provider;
  if (provider === 'lxmone') {
    const settings = config.video.lxmone;
    requireApiKey(settings.apiKey, 'lxmone');
    const polled = await pollLxmoneVideoJob({
      upstreamId: stored.upstreamId,
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      proxy: config.proxy.trim(),
      signal,
      maxResponseBytes: MAX_JSON_BYTES,
      sleep,
      fetchImpl
    });
    return {
      upstreamId: stored.upstreamId,
      model: stored.result.model,
      payload: polled.payload,
      status: polled.status,
      progress: polled.progress,
      progressKnown: polled.progressKnown,
      error: polled.error,
      publicFacts: polled.publicFacts
    };
  }
  let endpoint: URL;
  let headers: Record<string, string>;
  if (provider === 'kling') {
    const settings = config.video.kling;
    requireKlingConfig(settings.accessKey, settings.secretKey, 'kling');
    endpoint = appendEndpointPath(
      klingVideoEndpoint(settings.baseUrl, stored.generationMode === 'image-to-video'),
      stored.upstreamId
    );
    headers = { Authorization: createKlingAuthorization(settings.accessKey, settings.secretKey) };
  } else if (provider === 'veo') {
    const settings = config.video.veo;
    requireApiKey(settings.apiKey, 'veo');
    if (!isOmniInteractionId(stored.upstreamId)) invalidRemoteJob('Gemini Omni Flash');
    endpoint = appendEndpointPath(omniInteractionsEndpoint(settings.baseUrl), stored.upstreamId);
    headers = { 'x-goog-api-key': settings.apiKey };
  } else {
    const settings = config.video.seedance;
    requireApiKey(settings.apiKey, 'seedance');
    endpoint = appendEndpointPath(seedanceVideoEndpoint(settings.baseUrl), stored.upstreamId);
    headers = { Authorization: `Bearer ${settings.apiKey}` };
  }
  const payload = await requestVideoJson({ endpoint, method: 'GET', headers, config, signal, fetchImpl, provider });
  return normalizeRemoteVideoJob(provider, stored.upstreamId, stored.result.model, payload);
}

async function createLxmoneVideoJob(
  request: CreateVideoGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch,
  logicalId?: string
): Promise<RemoteVideoJob> {
  const settings = config.video.lxmone;
  requireApiKey(settings.apiKey, 'lxmone');
  const model = requestedModel(
    request.model,
    settings.model,
    defaultVideoGenerationModels.lxmone
  );
  const submitted = await submitLxmoneVideoJob({
    request,
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model,
    idempotencyKey: logicalId,
    proxy: config.proxy.trim(),
    signal,
    maxResponseBytes: MAX_JSON_BYTES,
    fetchImpl
  });
  return {
    upstreamId: submitted.upstreamId,
    model,
    payload: submitted.payload,
    status: submitted.status,
    progress: submitted.progress,
    progressKnown: submitted.progressKnown,
    error: submitted.error,
    publicFacts: submitted.publicFacts
  };
}

function mapLxmoneVideoError(error: unknown, timedOut: boolean): VideoGenerationError {
  if (error instanceof VideoGenerationError) return error;
  if (error instanceof LxmoneValidationError) {
    return new VideoGenerationError('VALIDATION_FAILED', error.message, 400);
  }
  if (error instanceof LxmoneUpstreamError) {
    return new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', error.message, 502, error.publicFacts);
  }
  return new VideoGenerationError(
    'VIDEO_GENERATION_UPSTREAM_ERROR',
    'The generated video could not be downloaded',
    502,
    publicFactsFromFailure(error, 'lxmone', { timedOut })
  );
}

async function createSeedanceVideoJob(
  request: CreateVideoGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch
) {
  const settings = config.video.seedance;
  requireApiKey(settings.apiKey, 'seedance');
  const model = requestedModel(
    request.model,
    settings.model,
    defaultVideoGenerationModels.seedance
  );
  const content: Array<Record<string, unknown>> = [
    { type: 'text', text: request.prompt.trim() }
  ];
  if (request.referenceImage) {
    content.push({
      type: 'image_url',
      image_url: {
        url: referenceImageDataUrl(request.referenceImage)
      }
    });
  }
  const payload = await requestVideoJson({
    provider: 'seedance',
    endpoint: seedanceVideoEndpoint(settings.baseUrl),
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      content,
      ...(request.referenceImage
        ? {}
        : { ratio: videoAspectRatio(request.size) }),
      duration: request.duration,
      watermark: false
    }),
    config,
    signal,
    fetchImpl
  });
  const upstreamId = readString(payload, ['id']);
  if (!upstreamId) invalidRemoteJob('Seedance');
  return normalizeRemoteVideoJob('seedance', upstreamId, model, payload);
}

async function createKlingVideoJob(
  request: CreateVideoGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch
) {
  const settings = config.video.kling;
  requireKlingConfig(settings.accessKey, settings.secretKey, 'kling');
  const model = requestedModel(
    request.model,
    settings.model,
    defaultVideoGenerationModels.kling
  );
  const payload = await requestVideoJson({
    provider: 'kling',
    endpoint: klingVideoEndpoint(settings.baseUrl, request.referenceImage !== undefined),
    method: 'POST',
    headers: {
      Authorization: createKlingAuthorization(settings.accessKey, settings.secretKey),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model_name: model,
      prompt: request.prompt.trim(),
      ...(request.referenceImage ? { image: request.referenceImage.data } : {}),
      mode: 'std',
      duration: String(request.duration),
      aspect_ratio: videoAspectRatio(request.size)
    }),
    config,
    signal,
    fetchImpl
  });
  const upstreamId = readString(payload, ['data', 'task_id']);
  if (!upstreamId) invalidRemoteJob('Kling');
  return normalizeRemoteVideoJob('kling', upstreamId, model, payload);
}

async function createOmniVideoJob(
  request: CreateVideoGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch
) {
  const settings = config.video.veo;
  requireApiKey(settings.apiKey, 'veo');
  const model = defaultVideoGenerationModels.veo;
  const prompt = request.prompt.trim();
  const payload = await requestVideoJson({
    provider: 'veo',
    endpoint: omniInteractionsEndpoint(settings.baseUrl),
    method: 'POST',
    headers: { 'x-goog-api-key': settings.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      input: request.referenceImage ? [
        { type: 'image', data: request.referenceImage.data, mime_type: request.referenceImage.mime },
        { type: 'text', text: prompt }
      ] : prompt,
      background: true,
      response_format: {
        type: 'video',
        aspect_ratio: videoAspectRatio(request.size),
        resolution: '720p',
        duration: `${request.duration}s`
      }
    }),
    config,
    signal,
    fetchImpl
  });
  const upstreamId = payload.id;
  if (!isOmniInteractionId(upstreamId)) invalidRemoteJob('Gemini Omni Flash');
  return normalizeRemoteVideoJob('veo', upstreamId, model, payload);
}

function omniInteractionsEndpoint(baseUrl: string): URL {
  return creatorProviderEndpoint(baseUrl, 'https://generativelanguage.googleapis.com/v1beta', 'interactions');
}

function isOmniInteractionId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,512}$/.test(value);
}

async function requestVideoJson(input: {
  provider: VideoGenerationProvider;
  endpoint: URL;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  config: CreatorServicesConfig;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, unknown>> {
  const response = await fetchCreatorService({
    endpoint: input.endpoint,
    method: input.method,
    headers: input.headers,
    body: input.body,
    proxy: input.config.proxy.trim(),
    signal: input.signal,
    ...(input.provider === 'veo' ? { redirect: 'manual' as const } : {}),
    maxResponseBytes: input.provider === 'veo' ? MAX_OMNI_JSON_BYTES : MAX_JSON_BYTES,
    fetchImpl: input.fetchImpl
  });
  if (!response.ok) {
    const failure = await creatorServiceErrorInfo(response, 'Video generation', input.provider);
    throw new VideoGenerationError(
      'VIDEO_GENERATION_UPSTREAM_ERROR',
      failure.message,
      502,
      failure.publicFacts
    );
  }
  const payload: unknown = input.provider === 'veo' ? await readOmniJson(response) : await response.json();
  if (!isRecord(payload)) invalidRemoteJob('Video provider');
  return payload;
}

async function readOmniJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (reader === undefined) invalidRemoteJob('Gemini Omni Flash');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_OMNI_JSON_BYTES) {
        await reader.cancel().catch(() => undefined);
        invalidRemoteJob('Gemini Omni Flash');
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as unknown;
  } catch {
    return invalidRemoteJob('Gemini Omni Flash');
  }
}

function readOmniVideo(payload: Record<string, unknown>): Buffer {
  const outputs = Array.isArray(payload.steps) ? payload.steps.flatMap(step => (
    isRecord(step) && step.type === 'model_output' && Array.isArray(step.content) ? step.content : []
  )) : [];
  const video = outputs.find(part => isRecord(part) && part.type === 'video' && part.mime_type === 'video/mp4');
  const data = isRecord(video) ? video.data : undefined;
  if (typeof data !== 'string' || !data.length || data.length > Math.ceil(MAX_OMNI_VIDEO_BYTES / 3) * 4
    || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) invalidRemoteJob('Gemini Omni Flash');
  const content = Buffer.from(data, 'base64');
  if (content.length === 0 || content.length > MAX_OMNI_VIDEO_BYTES) invalidRemoteJob('Gemini Omni Flash');
  return content;
}

function normalizeRemoteVideoJob(
  provider: VideoGenerationProvider,
  upstreamId: string,
  model: string,
  payload: Record<string, unknown>
): RemoteVideoJob {
  let rawStatus: unknown;
  let progress: unknown;
  if (provider === 'kling') {
    rawStatus = readValue(payload, ['data', 'task_status']);
    progress = readValue(payload, ['data', 'task_progress']);
  } else if (provider === 'veo') {
    if (payload.id !== upstreamId || typeof payload.status !== 'string'
      || !['queued', 'in_progress', 'completed', 'failed', 'cancelled', 'requires_action', 'incomplete'].includes(payload.status)) {
      invalidRemoteJob('Gemini Omni Flash');
    }
    rawStatus = payload.status === 'requires_action' || payload.status === 'incomplete' ? 'failed' : payload.status;
  } else {
    rawStatus = payload.status;
    progress = payload.progress;
  }
  const status = normalizeStatus(rawStatus);
  const normalizedProgress = readProgress(progress, status);
  const publicFacts = status === 'failed' ? creatorServiceFailureFacts(payload, provider) : undefined;
  return {
    upstreamId,
    model,
    payload,
    status,
    progress: normalizedProgress.value,
    progressKnown: normalizedProgress.known,
    error: publicFacts === undefined ? undefined : readJobError(publicFacts),
    publicFacts
  };
}

function resolveVideoDownload(
  stored: StoredVideoGeneration,
  payload: Record<string, unknown>
): { endpoint: URL; headers: Record<string, string> } {
  const urlValue = stored.result.provider === 'kling'
    ? readString(payload, ['data', 'task_result', 'videos', '0', 'url'])
    : readString(payload, ['content', 'video_url'])
        ?? readString(payload, ['content', 'videoUrl'])
        ?? readString(payload, ['output_url']);
  if (!urlValue) {
    throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video provider returned no downloadable video', 502);
  }
  let endpoint: URL;
  try {
    endpoint = new URL(urlValue);
  } catch {
    throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video provider returned an invalid download URL', 502);
  }
  if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
    throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', 'The video provider returned an unsupported download URL', 502);
  }
  return { endpoint, headers: {} };
}

function seedanceVideoEndpoint(baseUrl: string) {
  return creatorProviderEndpoint(
    baseUrl,
    'https://ark.cn-beijing.volces.com/api/v3',
    'contents/generations/tasks'
  );
}

function klingVideoEndpoint(baseUrl: string, imageToVideo = false) {
  return creatorProviderEndpoint(
    baseUrl,
    'https://api-beijing.klingai.com',
    imageToVideo ? 'v1/videos/image2video' : 'v1/videos/text2video'
  );
}

function referenceImageDataUrl(referenceImage: NonNullable<CreateVideoGenerationRequest['referenceImage']>) {
  return `data:${referenceImage.mime};base64,${referenceImage.data}`;
}

function videoAspectRatio(size: CreateVideoGenerationRequest['size']) {
  if (size === '720x1280') return '9:16';
  if (size === '1024x1024') return '1:1';
  return '16:9';
}

function requireApiKey(apiKey: string, provider: string): asserts apiKey is string {
  if (!apiKey.trim()) missingVideoConfig(provider);
}

function requireKlingConfig(accessKey: string, secretKey: string, provider: string) {
  if (!accessKey.trim() || !secretKey.trim()) missingVideoConfig(provider);
}

function requestedModel(
  requested: string | undefined,
  configured: string,
  fallback: string
): string {
  return requested?.trim() || configured.trim() || fallback;
}

function missingVideoConfig(provider: string): never {
  throw new VideoGenerationError(
    'VIDEO_GENERATION_CONFIG_REQUIRED',
    `Configure ${provider} video generation credentials before generating video`,
    409
  );
}

function invalidRemoteJob(provider: string): never {
  throw new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', `${provider} returned an invalid video job`, 502);
}

function readString(value: unknown, path: string[]): string | undefined {
  const result = readValue(value, path);
  return typeof result === 'string' ? result : undefined;
}

function readValue(value: unknown, path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (Array.isArray(current)) {
      const index = Number(key);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (isRecord(current)) {
      current = current[key];
    } else {
      return undefined;
    }
  }
  return current;
}

function normalizeStatus(value: unknown): VideoGenerationStatus {
  if (value === 'completed' || value === 'succeeded' || value === 'succeed' || value === 'success') return 'completed';
  if (value === 'failed' || value === 'cancelled' || value === 'canceled') return 'failed';
  if (value === 'in_progress' || value === 'processing' || value === 'running') return 'in_progress';
  return 'queued';
}

function readProgress(
  value: unknown,
  status: VideoGenerationStatus
): { value: number; known: boolean } {
  if (status === 'completed') return { value: 100, known: true };
  const numeric = typeof value === 'string' && value.trim()
    ? Number(value)
    : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) {
    return { value: 0, known: false };
  }
  return {
    value: Math.max(0, Math.min(99, Math.round(numeric))),
    known: true
  };
}

function readJobError(facts: PublicErrorFacts): string {
  return 'Video generation failed'
    + (facts.upstreamCode === undefined ? '' : ` (upstream code: ${facts.upstreamCode})`)
    + (facts.upstreamMessage === undefined ? '' : `: ${facts.upstreamMessage}`);
}

function validateRequest(request: CreateVideoGenerationRequest, validateProvider = true) {
  if (!isRecord(request)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'request body must be an object', 400);
  }
  const prompt = request.prompt?.trim();
  if (!prompt || [...prompt].length > MAX_PROMPT_LENGTH) {
    throw new VideoGenerationError('VALIDATION_FAILED', `prompt must contain between 1 and ${MAX_PROMPT_LENGTH} characters`, 400);
  }
  if (!(videoProviders as readonly unknown[]).includes(request.provider)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'video provider is invalid', 400);
  }
  if (
    request.model !== undefined
    && (
      typeof request.model !== 'string'
      || !request.model.trim()
      || [...request.model.trim()].length > 200
    )
  ) {
    throw new VideoGenerationError(
      'VALIDATION_FAILED',
      'video model must contain between 1 and 200 characters',
      400
    );
  }
  if (validateProvider && !(videoGenerationSizes as readonly unknown[]).includes(request.size)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'video size is invalid', 400);
  }
  if (validateProvider && !(videoGenerationDurations as readonly unknown[]).includes(request.duration)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'video duration is invalid', 400);
  }
  if (validateProvider && request.provider === 'veo' && !(googleOmniVideoSizes as readonly unknown[]).includes(request.size)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'video size is not supported by Gemini Omni Flash', 400);
  }
  const validDurations: readonly number[] = request.provider === 'veo'
    ? googleOmniVideoDurations
    : request.provider === 'lxmone'
      ? videoGenerationDurations
      : [5, 10];
  if (validateProvider && !validDurations.includes(request.duration)) {
    throw new VideoGenerationError('VALIDATION_FAILED', `video duration is not supported by ${request.provider}`, 400);
  }
  validateReferenceImage(request.referenceImage);
  if (request.references !== undefined && (!Array.isArray(request.references) || request.references.length > 50 || request.references.some(ref => !isRecord(ref) || !['image','video','audio','firstFrame','lastFrame'].includes(ref.role) || typeof ref.assetId !== 'string' || !/^ocasset_[a-f0-9]{48}$/.test(ref.assetId)))) throw new VideoGenerationError('VALIDATION_FAILED', 'Invalid video references', 400);
  if (['firstFrame', 'lastFrame'].some(role => (request.references ?? []).filter(ref => ref.role === role).length > 1)) throw new VideoGenerationError('VALIDATION_FAILED', 'Duplicate video frame references', 400);
  if (validateProvider && (request.references?.length || request.generateAudio !== undefined)) throw new VideoGenerationError('VALIDATION_FAILED', 'These video options require official services', 400);
}

function validateReferenceImage(referenceImage: CreateVideoGenerationRequest['referenceImage']) {
  if (referenceImage === undefined) return;
  if (!isRecord(referenceImage)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'reference image must be an object', 400);
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(referenceImage.mime)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'reference image type is invalid', 400);
  }
  if (
    typeof referenceImage.data !== 'string'
    || referenceImage.data.length === 0
    || referenceImage.data.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(referenceImage.data)
  ) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'reference image data is invalid', 400);
  }
  const content = Buffer.from(referenceImage.data, 'base64');
  if (content.length === 0 || content.length > MAX_REFERENCE_IMAGE_BYTES) {
    throw new VideoGenerationError(
      'VALIDATION_FAILED',
      `reference image must be no larger than ${MAX_REFERENCE_IMAGE_BYTES} bytes`,
      400
    );
  }
}

function validateResultId(id: string) {
  if (!SAFE_RESULT_ID.test(id)) {
    throw new VideoGenerationError('VALIDATION_FAILED', 'result id is invalid', 400);
  }
}

function isStoredVideoGeneration(value: unknown): value is StoredVideoGeneration {
  return isRecord(value)
    && typeof value.upstreamId === 'string'
    && (
      value.generationMode === undefined
      || value.generationMode === 'text-to-video'
      || value.generationMode === 'image-to-video'
    )
    && isVideoGenerationResult(value.result, isRecord(value.gateway));
}

function isVideoGenerationResult(value: unknown, official = false): value is VideoGenerationResult {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.prompt === 'string'
    && (videoProviders as readonly unknown[]).includes(value.provider)
    && typeof value.model === 'string'
    && (official ? typeof value.videoSize === 'string' && /^(?:\d+x\d+|[A-Za-z0-9._-]+@\d+:\d+)$/.test(value.videoSize) : (videoGenerationSizes as readonly unknown[]).includes(value.videoSize))
    && (official ? typeof value.duration === 'number' && Number.isInteger(value.duration) && value.duration > 0 && value.duration <= 600 : (videoGenerationDurations as readonly unknown[]).includes(value.duration))
    && (value.status === 'queued' || value.status === 'in_progress' || value.status === 'completed' || value.status === 'failed')
    && typeof value.progress === 'number'
    && (value.progressKnown === undefined || typeof value.progressKnown === 'boolean')
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string';
}

function isCreditsInsufficientFailure(status: number, facts?: PublicErrorFacts): boolean {
  return status === 402 || facts?.httpStatus === 402 || facts?.upstreamCode === 'credits_insufficient';
}

function videoGenerationHttpError(status: number, message: string, publicFacts: PublicErrorFacts): VideoGenerationError {
  if (isCreditsInsufficientFailure(status, publicFacts)) {
    return new VideoGenerationError('credits_insufficient', message, 402, {
      ...publicFacts,
      httpStatus: publicFacts.httpStatus ?? 402,
      upstreamCode: publicFacts.upstreamCode ?? 'credits_insufficient'
    });
  }
  return new VideoGenerationError('VIDEO_GENERATION_UPSTREAM_ERROR', message, status, publicFacts);
}

function isNotFoundError(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT';
}

function operationSignal(
  parent: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup(): void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (parent?.aborted === true) controller.abort();
  else parent?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  timeout.unref();
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timeout);
      parent?.removeEventListener('abort', abort);
    }
  };
}
