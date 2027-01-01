import type {
  CreatorServicesConfig,
  CreatorTtsPreviewRequest,
  CreatorTtsProvider,
  CreatorTtsVoice,
  CreatorTtsVoicesResponse,
  PublicErrorFacts,
  RuntimeErrorCode
} from '@opencreator/protocol';
import { gatewayDefaultVoiceId, volcengineTtsUsesApiKey } from '@opencreator/protocol';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type { CreatorServicesConfigStore } from '../../creator-services/config-store.js';
import { createKrillinConfigToml } from './config-bridge.js';
import {
  readKrillinRuntimeManifest,
  resolveInside,
  verifyKrillinRuntimeManifest
} from './manifest.js';
import { listBundledTtsVoices } from './tts-voice-catalog.js';
import {
  resolveVolcengineTtsRoute,
  volcengineSpeechRate
} from './volcengine-tts-catalog.js';
import { parseVolcengineV3Audio } from './volcengine-tts-v3.js';
import { creatorServiceErrorInfo } from '../../creator-services/upstream-fetch.js';
import { publicFactsFromFailure } from '../public-error-facts.js';
import { gatewayCreatorBinding } from '../../gateway/creator-service-source.js';

const MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
const MAX_PROCESS_OUTPUT_BYTES = 4 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;

type KrillinVoice = {
  code?: string;
  name?: string;
  language?: string;
  gender?: string;
  provider?: string;
  scenario?: string;
  kind?: string;
  supported_models?: string[];
  recommended?: boolean;
};

type KrillinUtilityResponse = {
  ok?: boolean;
  voices?: KrillinVoice[];
  outputs?: { tts_audio?: string };
  error?: {
    code?: string;
    message?: string;
  };
};

type ExecuteUtilityInput = {
  config: CreatorServicesConfig;
  args: string[];
  launcherRoot: string;
  signal?: AbortSignal;
};

type ExecuteSynthesisInput = {
  onGatewayRequest?(id: string): void;
  logicalId?: string;
  official?: boolean;
  config: CreatorServicesConfig;
  provider: Exclude<CreatorTtsProvider, 'edge-tts'>;
  model: string;
  voiceId: string;
  text: string;
  format: 'mp3' | 'wav';
  speed: number;
  instructions?: string;
  signal?: AbortSignal;
};

type ExecuteSynthesisResult = {
  content: Buffer;
  format: 'mp3' | 'wav';
};

export type KrillinTtsSynthesisRequest = {
  onGatewayRequest?(id: string): void;
  logicalId?: string;
  text: string;
  provider?: CreatorTtsProvider;
  model?: string;
  voiceId?: string;
  format?: 'mp3' | 'wav';
  speed?: number;
  instructions?: string;
  signal?: AbortSignal;
};

export type KrillinTtsSynthesisResult = {
  content: Buffer;
  mime: 'audio/mpeg' | 'audio/wav';
  provider: CreatorTtsProvider;
  model: string;
  voiceId: string;
  format: 'mp3' | 'wav';
  language?: string;
};

export type KrillinTtsService = ReturnType<typeof createKrillinTtsService>;

export class KrillinTtsServiceError extends Error {
  constructor(
    readonly code: Extract<RuntimeErrorCode,
      | 'VALIDATION_FAILED'
      | 'creator_tts_config_missing'
      | 'creator_tts_runtime_unavailable'
      | 'creator_tts_upstream_error'
      | 'unsupported_capability'>,
    message: string,
    readonly statusCode: number,
    readonly publicFacts?: PublicErrorFacts
  ) {
    super(message);
    this.name = 'KrillinTtsServiceError';
  }
}

export function createKrillinTtsService(input: {
  resourceRoot: string;
  workRoot: string;
  configStore: Pick<CreatorServicesConfigStore, 'read'>;
  timeoutMs?: number;
  verificationCachePath?: string;
  ensureRuntimeReady?(): Promise<void>;
  executeUtility?: (input: ExecuteUtilityInput) => Promise<KrillinUtilityResponse>;
  executeSynthesis?: (input: ExecuteSynthesisInput) => Promise<ExecuteSynthesisResult>;
  officialPreview?: (request: CreatorTtsPreviewRequest) => Promise<KrillinTtsSynthesisResult | undefined>;
  officialPreviewLanguages?: (model: string) => Promise<Record<string, string[]>>;
}) {
  const runUtility = input.executeUtility ?? (async utility => {
    return await executePackagedKrillinUtility({
      ...utility,
      resourceRoot: input.resourceRoot,
      timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      verificationCachePath: input.verificationCachePath
    });
  });
  const executeUtility = async (utility: ExecuteUtilityInput) => {
    await input.ensureRuntimeReady?.();
    return await runUtility(utility);
  };
  const executeSynthesis = input.executeSynthesis ?? (request => executeProviderSynthesis({
    ...request,
    timeoutMs: input.timeoutMs ?? (request.official ? 600_000 : DEFAULT_TIMEOUT_MS)
  }));

  async function listVoices(
    provider: CreatorTtsProvider,
    model?: string
  ): Promise<CreatorTtsVoicesResponse> {
    const config = await input.configStore.read();
    const gateway = gatewayCreatorBinding(config);
    if (gateway) {
      const selected = gateway.catalog?.find(candidate => candidate.modality === 'speech' && candidate.id === (model || gateway.models.speech));
      if (model && model !== gateway.models.speech && !selected) throw new KrillinTtsServiceError('VALIDATION_FAILED', 'Select an official speech model', 400);
      const defaultVoice = selected?.capabilities.includes('default_voice') ?? gateway.capabilities?.speech?.includes('default_voice');
      const selectedModel = selected?.id ?? gateway.models.speech ?? '';
      // Sample discovery must not hide voices used for ordinary speech generation.
      let languages: Record<string, string[]> = {};
      let previewCatalogStatus: CreatorTtsVoicesResponse['previewCatalogStatus'] = 'empty';
      try {
        languages = await input.officialPreviewLanguages?.(selectedModel) ?? {};
        if (Object.values(languages).some(items => items.length > 0)) previewCatalogStatus = 'ready';
      } catch {
        previewCatalogStatus = 'error';
      }
      return { provider: 'openai', model: selectedModel, previewCatalogStatus, voices: (defaultVoice ? [gatewayDefaultVoiceId] : selected?.voices ?? gateway.speechVoices ?? []).map(id => ({ ...selected?.voiceProfiles?.[id], id, name: id === gatewayDefaultVoiceId ? 'Default voice' : id, provider: 'openai' as const, kind: 'builtin' as const,
        previewLanguages: languages[id] ?? [] })) };
    }
    if (provider === 'edge-tts') {
      return { provider, model: '', voices: [] };
    }
    const prepared = prepareConfig(config, provider, model);
    const bundledVoices = listBundledTtsVoices(provider, prepared.model);
    if (bundledVoices !== undefined) {
      return {
        provider,
        model: prepared.model,
        voices: bundledVoices
      };
    }
    const launcherRoot = await createLauncherRoot(input.workRoot);
    try {
      const response = await executeUtility({
        config: prepared.config,
        args: ['voices', '--provider', provider],
        launcherRoot
      });
      ensureSuccessfulResponse(response);
      return {
        provider,
        model: prepared.model,
        voices: (response.voices ?? [])
          .filter(voice => supportsModel(voice, prepared.model))
          .flatMap(voice => mapVoice(voice, provider))
      };
    } finally {
      await rm(launcherRoot, { recursive: true, force: true });
    }
  }

  async function synthesize(
    request: KrillinTtsSynthesisRequest
  ): Promise<KrillinTtsSynthesisResult> {
    const text = request.text?.trim();
    if (!text) {
      throw new KrillinTtsServiceError('VALIDATION_FAILED', 'Speech text is required', 400);
    }
    const configured = await input.configStore.read();
    const gateway = gatewayCreatorBinding(configured);
    const wantsEdgeTts = request.provider === 'edge-tts'
      || (request.provider === undefined && !gateway && configured.tts.provider === 'edge-tts');
    if (wantsEdgeTts) {
      const voiceId = request.voiceId?.trim() || 'zh-CN-XiaoxiaoNeural';
      const format = request.format ?? 'wav';
      const speed = request.speed ?? 1;
      if (!Number.isFinite(speed) || speed < 0.5 || speed > 2) {
        throw new KrillinTtsServiceError(
          'VALIDATION_FAILED',
          'Speech speed must be between 0.5 and 2',
          400
        );
      }
      const edgeConfig = structuredClone(configured);
      edgeConfig.tts.provider = 'edge-tts';
      const launcherRoot = await createLauncherRoot(input.workRoot);
      try {
        const textFile = join(launcherRoot, 'speech-input.txt');
        const outputFile = join(launcherRoot, `speech-output.${format}`);
        await writeFile(textFile, text, { mode: 0o600 });
        const response = await executeUtility({
          config: edgeConfig,
          args: [
            'speech',
            '--provider', 'edge-tts',
            '--voice', voiceId,
            '--text-file', textFile,
            '--output', outputFile,
            '--format', format,
            '--speed', String(speed)
          ],
          launcherRoot,
          ...(request.signal === undefined ? {} : { signal: request.signal })
        });
        ensureSuccessfulResponse(response);
        const resolvedOutput = response.outputs?.tts_audio?.trim()
          ? resolveInside(launcherRoot, response.outputs.tts_audio)
          : outputFile;
        const content = await readFile(resolvedOutput);
        if (content.length === 0 || content.length > MAX_OUTPUT_BYTES) {
          throw new KrillinTtsServiceError(
            'creator_tts_upstream_error',
            'KrillinAI returned an invalid audio file',
            502
          );
        }
        const actualFormat = detectAudioFormat(content, format);
        return {
          content,
          provider: 'edge-tts',
          model: '',
          voiceId,
          format: actualFormat,
          mime: actualFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav'
        };
      } catch (error) {
        if (error instanceof KrillinTtsServiceError) throw error;
        throw new KrillinTtsServiceError(
          'creator_tts_upstream_error',
          'KrillinAI speech synthesis failed',
          502,
          publicFactsFromFailure(error, 'edge-tts')
        );
      } finally {
        await rm(launcherRoot, { recursive: true, force: true });
      }
    }
    const selected = gateway?.catalog?.find(candidate => candidate.modality === 'speech' && candidate.id === (request.model || gateway.models.speech));
    if (gateway && request.model && request.model !== gateway.models.speech && (gateway.stageRunId || !selected)) throw new KrillinTtsServiceError('VALIDATION_FAILED', 'Select an official speech model for this task', 400);
    const provider: Exclude<CreatorTtsProvider, 'edge-tts'> = gateway ? 'openai' : (request.provider ?? configured.tts.provider) as Exclude<CreatorTtsProvider, 'edge-tts'>;
    const prepared = prepareConfig(configured, provider, request.model);
    ensureCredentials(prepared.config, provider);
    const defaultVoice = gateway && (selected?.capabilities.includes('default_voice') ?? gateway.capabilities?.speech?.includes('default_voice'));
    const voiceId = request.voiceId?.trim() || (defaultVoice ? gatewayDefaultVoiceId : selected?.voices?.[0] || prepared.providerConfig.defaultVoiceId);
    const allowedVoices = defaultVoice ? [gatewayDefaultVoiceId] : selected?.voices ?? gateway?.speechVoices;
    if (allowedVoices && !allowedVoices.includes(voiceId)) {
      throw new KrillinTtsServiceError('VALIDATION_FAILED', 'Select a voice supported by this model', 400);
    }
    if (!voiceId) {
      throw new KrillinTtsServiceError('VALIDATION_FAILED', 'A voice must be selected', 400);
    }
    const format = request.format ?? 'wav';
    const speed = request.speed ?? 1;
    const capabilities = selected?.capabilities ?? gateway?.capabilities?.speech ?? [];
    if (gateway && (speed !== 1 && !capabilities.includes('speech_speed') || request.instructions && !capabilities.includes('speech_instructions'))) throw new KrillinTtsServiceError('unsupported_capability', 'This speech model does not support the selected speed or style', 400);
    const minSpeed = gateway && capabilities.includes('speech_speed') ? 0.25 : 0.5;
    const maxSpeed = gateway && capabilities.includes('speech_speed') ? 4 : 2;
    if (!Number.isFinite(speed) || speed < minSpeed || speed > maxSpeed) {
      throw new KrillinTtsServiceError(
        'VALIDATION_FAILED',
        `Speech speed must be between ${minSpeed} and ${maxSpeed}`,
        400
      );
    }

    const logicalId = gateway && request.logicalId !== undefined && request.logicalId === gateway.stageRunId
      ? gateway.logicalId ?? request.logicalId
      : request.logicalId ?? gateway?.logicalId ?? crypto.randomUUID();
    try {
      const synthesis = await executeSynthesis({
        ...(gateway ? { official: true, logicalId, onGatewayRequest: request.onGatewayRequest } : {}),
        config: prepared.config,
        provider,
        model: prepared.model,
        voiceId,
        text,
        format,
        speed,
        ...(request.instructions?.trim()
          ? { instructions: request.instructions.trim() }
          : {}),
        ...(request.signal === undefined ? {} : { signal: request.signal })
      });
      const content = synthesis.content;
      if (content.length === 0 || content.length > MAX_OUTPUT_BYTES) {
        throw new KrillinTtsServiceError(
          'creator_tts_upstream_error',
          'KrillinAI returned an invalid audio file',
          502
        );
      }
      return {
        content,
        provider,
        model: prepared.model,
        voiceId,
        format: synthesis.format,
        mime: synthesis.format === 'mp3' ? 'audio/mpeg' : 'audio/wav'
      };
    } catch (error) {
      if (error instanceof KrillinTtsServiceError) throw error;
      throw new KrillinTtsServiceError(
        'creator_tts_upstream_error',
        'KrillinAI speech synthesis failed',
        502,
        publicFactsFromFailure(error, provider)
      );
    }
  }

  return {
    listVoices,
    async preview(request: CreatorTtsPreviewRequest) {
      const stored = await input.officialPreview?.(request);
      if (stored) return stored;
      if (request.provider !== 'edge-tts' && gatewayCreatorBinding(await input.configStore.read())) {
        throw new KrillinTtsServiceError('creator_tts_upstream_error', 'This voice sample is temporarily unavailable', 503);
      }
      return synthesize({
        text: request.text?.trim() || '你好，这是当前音色的试听效果。',
        provider: request.provider,
        model: request.model,
        voiceId: request.voiceId,
        format: 'mp3'
      });
    },
    synthesize
  };
}

function prepareConfig(
  source: CreatorServicesConfig,
  provider: Exclude<CreatorTtsProvider, 'edge-tts'>,
  model?: string
) {
  const config = structuredClone(source);
  config.tts.provider = provider;
  const providerConfig = config.tts[provider];
  if (model?.trim()) providerConfig.model = model.trim();
  return { config, providerConfig, model: providerConfig.model };
}

function ensureCredentials(
  config: CreatorServicesConfig,
  provider: Exclude<CreatorTtsProvider, 'edge-tts'>
): void {
  if (provider === 'volcengine') {
    const value = config.tts.volcengine;
    if (value.accessToken.trim() && (
      volcengineTtsUsesApiKey(value.model) || value.appId.trim()
    )) return;
    throw new KrillinTtsServiceError(
      'creator_tts_config_missing',
      volcengineTtsUsesApiKey(value.model)
        ? 'Configure the Volcengine TTS API Key before generating speech'
        : 'Configure the Volcengine TTS App ID and Access Token before generating speech',
      409
    );
  }
  if (config.tts[provider].apiKey.trim()) return;
  throw new KrillinTtsServiceError(
    'creator_tts_config_missing',
    `Configure the ${provider} TTS API key before generating speech`,
    409
  );
}

function supportsModel(voice: KrillinVoice, model: string): boolean {
  if (!Array.isArray(voice.supported_models) || voice.supported_models.length === 0) {
    return true;
  }
  const normalizedModel = model.trim().toLowerCase();
  return voice.supported_models.some(candidate => (
    typeof candidate === 'string'
    && candidate.trim().toLowerCase() === normalizedModel
  ));
}

function mapVoice(
  voice: KrillinVoice,
  provider: Exclude<CreatorTtsProvider, 'edge-tts'>
): CreatorTtsVoice[] {
  const id = voice.code?.trim();
  if (!id) return [];
  const kind = voice.kind === 'custom' || voice.kind === 'designed'
    ? voice.kind
    : 'builtin';
  return [{
    id,
    name: voice.name?.trim() || id,
    provider,
    ...(voice.language ? { language: voice.language } : {}),
    ...(voice.gender ? { gender: voice.gender } : {}),
    ...(voice.scenario ? { scenario: voice.scenario } : {}),
    kind,
    ...(Array.isArray(voice.supported_models)
      ? { supportedModels: voice.supported_models.filter(value => typeof value === 'string') }
      : {}),
    ...(voice.recommended === true ? { recommended: true } : {})
  }];
}

function ensureSuccessfulResponse(response: KrillinUtilityResponse): void {
  if (response.ok === true) return;
  throw new KrillinTtsServiceError(
    'creator_tts_upstream_error',
    response.error?.message || 'KrillinAI TTS command failed',
    502
  );
}

async function executeProviderSynthesis(
  input: ExecuteSynthesisInput & { timeoutMs: number }
): Promise<ExecuteSynthesisResult> {
  if (input.provider === 'aliyun') return synthesizeAliyun(input);
  if (input.provider === 'minimax') return synthesizeMinimax(input);
  if (input.provider === 'volcengine') return synthesizeVolcengine(input);
  return synthesizeOpenAi(input);
}

async function synthesizeVolcengine(
  input: ExecuteSynthesisInput & { timeoutMs: number }
): Promise<ExecuteSynthesisResult> {
  const provider = input.config.tts.volcengine;
  const route = resolveVolcengineTtsRoute(input.model || provider.model, input.voiceId);
  if (route.api === 'v3') {
    return synthesizeVolcengineV3(input, route.resourceId);
  }
  const endpoint = appendPath(provider.baseUrl || 'https://openspeech.bytedance.com', '/api/v1/tts');
  const response = await timedFetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer;${provider.accessToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      app: {
        appid: provider.appId,
        token: provider.accessToken,
        cluster: route.cluster
      },
      user: { uid: 'opencreator' },
      audio: {
        voice_type: input.voiceId,
        encoding: input.format === 'wav' ? 'wav' : 'mp3',
        speed_ratio: input.speed
      },
      request: {
        reqid: crypto.randomUUID(),
        text: input.text,
        text_type: 'plain',
        operation: 'query'
      }
    })
  }, input);
  if (!response.ok) await throwProviderHttpError(response, input.provider);
  const payload = await readJsonResponse(response) as {
    code?: number;
    message?: string;
    data?: string;
  };
  if (payload.code !== 3000) {
    throw new Error(`Volcengine TTS failed: ${payload.message || payload.code}`);
  }
  if (!payload.data) throw new Error('Volcengine TTS response did not contain audio');
  const content = Buffer.from(payload.data, 'base64');
  if (content.length === 0) throw new Error('Volcengine TTS returned invalid audio');
  return { content, format: detectAudioFormat(content, input.format) };
}

async function synthesizeVolcengineV3(
  input: ExecuteSynthesisInput & { timeoutMs: number },
  resourceId: string
): Promise<ExecuteSynthesisResult> {
  const provider = input.config.tts.volcengine;
  const endpoint = appendPath(
    provider.baseUrl || 'https://openspeech.bytedance.com',
    '/api/v3/tts/unidirectional'
  );
  const response = await timedFetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(provider.appId.trim()
        ? {
            'X-Api-App-Id': provider.appId,
            'X-Api-Access-Key': provider.accessToken
          }
        : { 'X-Api-Key': provider.accessToken }),
      'X-Api-Resource-Id': resourceId,
      'X-Api-Request-Id': crypto.randomUUID()
    },
    body: JSON.stringify({
      user: { uid: 'opencreator' },
      req_params: {
        text: input.text,
        speaker: input.voiceId,
        audio_params: {
          format: input.format === 'wav' ? 'wav' : 'mp3',
          sample_rate: 24000,
          speech_rate: volcengineSpeechRate(input.speed)
        }
      }
    })
  }, input);
  if (!response.ok) await throwProviderHttpError(response, input.provider);
  const content = parseVolcengineV3Audio(await response.text());
  return { content, format: detectAudioFormat(content, input.format) };
}

async function synthesizeOpenAi(
  input: ExecuteSynthesisInput & { timeoutMs: number }
): Promise<ExecuteSynthesisResult> {
  const provider = input.config.tts.openai;
  const response = await providerFetch(
    appendPath(provider.baseUrl || 'https://api.openai.com/v1', '/audio/speech'),
    provider.apiKey,
    {
      model: input.model,
      input: input.text,
      ...(input.official && input.voiceId === gatewayDefaultVoiceId ? {} : { voice: input.voiceId }),
      response_format: input.format,
      ...(input.official && input.speed === 1 ? {} : { speed: input.speed }),
      ...(input.instructions === undefined ? {} : { instructions: input.instructions })
    },
    input
  );
  return {
    content: await readAudioResponse(response),
    format: audioFormat(response.headers.get('content-type'), undefined, input.format)
  };
}

async function synthesizeAliyun(
  input: ExecuteSynthesisInput & { timeoutMs: number }
): Promise<ExecuteSynthesisResult> {
  const provider = input.config.tts.aliyun;
  const endpoint = aliyunTtsEndpoint(provider.baseUrl);
  const response = await providerFetch(endpoint, provider.apiKey, {
    model: input.model,
    input: {
      text: input.text,
      voice: input.voiceId,
      language_type: containsCjk(input.text) ? 'Chinese' : 'English'
    }
  }, input);
  const payload = await readJsonResponse(response) as {
    output?: { audio?: { data?: string; url?: string } };
    request_id?: string;
  };
  const audio = payload.output?.audio;
  const encoded = audio?.data?.trim();
  if (encoded) {
    const content = decodeBase64Audio(encoded);
    return { content, format: detectAudioFormat(content, input.format) };
  }
  if (!audio?.url) throw new Error('Aliyun TTS response did not contain audio');
  const audioUrl = new URL(audio.url);
  if (audioUrl.protocol === 'http:') audioUrl.protocol = 'https:';
  if (audioUrl.protocol !== 'https:') throw new Error('Aliyun TTS returned an invalid audio URL');
  const audioResponse = await timedFetch(audioUrl, { method: 'GET' }, input);
  if (!audioResponse.ok) await throwProviderHttpError(audioResponse, input.provider);
  const content = await readAudioResponse(audioResponse);
  return {
    content,
    format: audioFormat(
      audioResponse.headers.get('content-type'),
      audioUrl.pathname,
      detectAudioFormat(content, input.format)
    )
  };
}

async function synthesizeMinimax(
  input: ExecuteSynthesisInput & { timeoutMs: number }
): Promise<ExecuteSynthesisResult> {
  const provider = input.config.tts.minimax;
  const response = await providerFetch(
    minimaxTtsEndpoint(provider.baseUrl || 'https://api.minimax.io'),
    provider.apiKey,
    {
      model: input.model,
      text: input.text,
      stream: false,
      voice_setting: {
        voice_id: input.voiceId,
        speed: input.speed,
        vol: 1,
        pitch: 0
      },
      audio_setting: {
        sample_rate: 44_100,
        format: input.format,
        channel: 1
      }
    },
    input
  );
  const payload = await readJsonResponse(response) as {
    data?: { audio?: string; status?: number };
    base_resp?: { status_code?: number; status_msg?: string };
  };
  if (payload.base_resp?.status_code !== undefined && payload.base_resp.status_code !== 0) {
    throw new Error(
      `MiniMax TTS failed: ${payload.base_resp.status_msg || payload.base_resp.status_code}`
    );
  }
  const encoded = payload.data?.audio;
  if (!encoded) throw new Error('MiniMax TTS response did not contain audio');
  const content = Buffer.from(encoded, 'hex');
  if (content.length === 0) throw new Error('MiniMax TTS returned invalid audio');
  return { content, format: detectAudioFormat(content, input.format) };
}

async function providerFetch(
  url: string,
  apiKey: string,
  body: unknown,
  input: ExecuteSynthesisInput & { timeoutMs: number }
): Promise<Response> {
  const response = await timedFetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      ...(input.logicalId ? { 'Idempotency-Key': input.logicalId } : {})
    },
    body: JSON.stringify(body)
  }, input);
  const requestId = response.headers.get('x-request-id');
  if (input.official && requestId && /^[A-Za-z0-9_-]{12,128}$/.test(requestId)) input.onGatewayRequest?.(requestId);
  if (!response.ok) await throwProviderHttpError(response, input.provider);
  return response;
}

async function timedFetch(
  url: string | URL,
  init: RequestInit,
  input: Pick<ExecuteSynthesisInput, 'signal'> & { timeoutMs: number }
): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, input.timeoutMs);
  timeout.unref();
  if (input.signal?.aborted) abort();
  else input.signal?.addEventListener('abort', abort, { once: true });
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    input.signal?.removeEventListener('abort', abort);
  }
}

async function readJsonResponse(response: Response): Promise<unknown> {
  try {
    return await response.json() as unknown;
  } catch {
    throw new Error('TTS provider returned invalid JSON');
  }
}

async function readAudioResponse(response: Response): Promise<Buffer> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_OUTPUT_BYTES) {
    throw new Error('TTS provider audio exceeds the size limit');
  }
  const content = Buffer.from(await response.arrayBuffer());
  if (content.length === 0 || content.length > MAX_OUTPUT_BYTES) {
    throw new Error('TTS provider returned invalid audio bytes');
  }
  return content;
}

async function throwProviderHttpError(response: Response, provider: string): Promise<never> {
  const failure = await creatorServiceErrorInfo(response, 'TTS', provider);
  throw new KrillinTtsServiceError('creator_tts_upstream_error', failure.message, 502, failure.publicFacts);
}

function appendPath(baseUrl: string, suffix: string): string {
  const base = baseUrl.replace(/\/$/, '');
  return base.toLowerCase().endsWith(suffix.toLowerCase()) ? base : `${base}${suffix}`;
}

function aliyunTtsEndpoint(baseUrl: string): string {
  const base = (baseUrl || 'https://dashscope.aliyuncs.com/api/v1').replace(/\/$/, '');
  const suffix = '/services/aigc/multimodal-generation/generation';
  if (base.toLowerCase().endsWith(suffix)) return base;
  return /\/api\/v1$/i.test(base)
    ? `${base}${suffix}`
    : `${base}/api/v1${suffix}`;
}

function minimaxTtsEndpoint(baseUrl: string): string {
  const base = baseUrl.replace(/\/$/, '');
  if (/\/v1\/t2a_v2$/i.test(base)) return base;
  return /\/v1$/i.test(base) ? `${base}/t2a_v2` : `${base}/v1/t2a_v2`;
}

function decodeBase64Audio(value: string): Buffer {
  const encoded = value.includes(',') ? value.slice(value.indexOf(',') + 1) : value;
  const content = Buffer.from(encoded, 'base64');
  if (content.length === 0) throw new Error('TTS provider returned invalid base64 audio');
  return content;
}

function audioFormat(
  contentType: string | null,
  path: string | undefined,
  fallback: 'mp3' | 'wav'
): 'mp3' | 'wav' {
  if (contentType?.toLowerCase().includes('mpeg')) return 'mp3';
  if (contentType?.toLowerCase().includes('wav')) return 'wav';
  if (/\.mp3$/i.test(path ?? '')) return 'mp3';
  if (/\.wav$/i.test(path ?? '')) return 'wav';
  return fallback;
}

function detectAudioFormat(content: Buffer, fallback: 'mp3' | 'wav'): 'mp3' | 'wav' {
  if (content.subarray(0, 4).toString('ascii') === 'RIFF') return 'wav';
  if (content.subarray(0, 3).toString('ascii') === 'ID3') return 'mp3';
  if (content.length >= 2 && content[0] === 0xff && (content[1]! & 0xe0) === 0xe0) return 'mp3';
  return fallback;
}

function containsCjk(value: string): boolean {
  return /[\u3400-\u9fff]/u.test(value);
}

async function createLauncherRoot(workRoot: string): Promise<string> {
  await mkdir(workRoot, { recursive: true, mode: 0o700 });
  return mkdtemp(join(resolve(workRoot), 'tts-'));
}

async function executePackagedKrillinUtility(input: ExecuteUtilityInput & {
  resourceRoot: string;
  timeoutMs: number;
  verificationCachePath?: string;
}): Promise<KrillinUtilityResponse> {
  if (input.signal?.aborted) {
    throw new KrillinTtsServiceError(
      'creator_tts_upstream_error',
      'Speech synthesis was canceled',
      499
    );
  }
  let manifest;
  try {
    manifest = readKrillinRuntimeManifest(input.resourceRoot);
    verifyKrillinRuntimeManifest(input.resourceRoot, manifest, {
      cachePath: input.verificationCachePath
    });
  } catch (error) {
    throw new KrillinTtsServiceError(
      'creator_tts_runtime_unavailable',
      error instanceof Error ? error.message : 'KrillinAI runtime is unavailable',
      503
    );
  }
  const cli = manifest.resources.find(resource => (
    resource.kind === 'executable'
    && /(?:^|\/)krillinai-cli(?:\.exe)?$/i.test(resource.path)
  ));
  if (cli === undefined) {
    throw new KrillinTtsServiceError(
      'creator_tts_runtime_unavailable',
      'KrillinAI CLI is not packaged',
      503
    );
  }
  const configDir = join(input.launcherRoot, 'config');
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  await writeFile(
    join(configDir, 'config.toml'),
    createKrillinConfigToml(input.config),
    { mode: 0o600 }
  );

  return await new Promise<KrillinUtilityResponse>((resolvePromise, reject) => {
    const child = spawn(
      resolveInside(input.resourceRoot, cli.path),
      input.args,
      {
        cwd: input.launcherRoot,
        env: {
          ...process.env,
          OPENCREATOR_KRILLINAI_CLI: '1',
          KRILLINAI_RESOURCE_ROOT: resolve(input.resourceRoot),
          KRILLINAI_OFFLINE_DEPENDENCIES: '1'
        },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );
    let stdout = '';
    let stderr = '';
    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    let settled = false;
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      fail(new KrillinTtsServiceError(
        'creator_tts_upstream_error',
        'KrillinAI TTS command timed out',
        504
      ));
    }, input.timeoutMs);
    timeout.unref();
    const abort = () => {
      child.kill('SIGTERM');
      fail(new KrillinTtsServiceError(
        'creator_tts_upstream_error',
        'Speech synthesis was canceled',
        499
      ));
    };
    input.signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', chunk => {
      const value = Buffer.isBuffer(chunk) ? stdoutDecoder.write(chunk) : String(chunk);
      stdout = appendBounded(stdout, value);
    });
    child.stderr.on('data', chunk => {
      const value = Buffer.isBuffer(chunk) ? stderrDecoder.write(chunk) : String(chunk);
      stderr = appendBounded(stderr, value);
    });
    child.once('error', error => fail(new KrillinTtsServiceError(
      'creator_tts_runtime_unavailable',
      error.message,
      503
    )));
    child.once('close', code => {
      if (settled) return;
      stdout = appendBounded(stdout, stdoutDecoder.end());
      stderr = appendBounded(stderr, stderrDecoder.end());
      const response = parseLastJsonLine(stdout);
      if (response !== undefined) {
        succeed(response);
        return;
      }
      fail(new KrillinTtsServiceError(
        'creator_tts_upstream_error',
        `KrillinAI TTS command exited with ${code ?? 'unknown'}: ${stderr.trim().slice(-500)}`,
        502
      ));
    });

    function succeed(response: KrillinUtilityResponse) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      input.signal?.removeEventListener('abort', abort);
      resolvePromise(response);
    }

    function fail(error: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      input.signal?.removeEventListener('abort', abort);
      reject(error);
    }
  });
}

function appendBounded(previous: string, chunk: string): string {
  const next = previous + chunk;
  if (Buffer.byteLength(next) <= MAX_PROCESS_OUTPUT_BYTES) return next;
  return next.slice(-MAX_PROCESS_OUTPUT_BYTES);
}

export function parseLastJsonLine(stdout: string): KrillinUtilityResponse | undefined {
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      if (record.type === 'progress' || typeof record.ok !== 'boolean') continue;
      return record as KrillinUtilityResponse;
    } catch {
      // Progress and log lines are ignored until the final JSON response.
    }
  }
  return undefined;
}
