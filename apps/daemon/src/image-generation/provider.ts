import type {
  CreateImageGenerationRequest,
  CreatorServicesConfig,
  ImageGenerationAsset
} from '@opencreator/protocol';
import type { PublicErrorFacts } from '@opencreator/protocol';
import { imageModelOptions, imageModelPixelSize, imageSizeAspectRatio, migrateOpenAiImageModel, publicErrorKindForCode, sanitizePublicErrorFacts } from '@opencreator/protocol';
import {
  LocalCodexProviderError,
  type LocalCodexProvider
} from '../codex/local-provider.js';
import type { startCodexExec } from '../codex/runner.js';
import { setTimeout as delay } from 'node:timers/promises';
import { DIRECT_IMAGE_TIMEOUT_MS } from '../gateway/direct-transport.js';
import { generateCodexNativeImage, type NativeImageProgress } from './codex-native.js';
import { inspectCodexImageRuntime, readCodexImageConfiguration } from './codex-runtime.js';
import { createKlingAuthorization } from '../creator-services/kling-auth.js';
import {
  appendEndpointPath,
  creatorProviderEndpoint,
  creatorServiceErrorInfo,
  fetchCreatorService,
  isRecord,
  openAiCompatibleEndpoint
} from '../creator-services/upstream-fetch.js';
import { publicFactsFromFailure } from '../creator/public-error-facts.js';
import { gatewayCreatorBinding } from '../gateway/creator-service-source.js';

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 120 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 180_000;

export type GeneratedImageContent = {
  content: Buffer;
  mime: ImageGenerationAsset['mime'];
};

export type CodexNativeImageRuntime = {
  codexHome: string;
  codexBin?: string;
  readProvider?: () => Promise<LocalCodexProvider>;
  checkNativeCapability?: () => Promise<{ supported: boolean; version?: string }>;
  startExec?: typeof startCodexExec;
};

export type ImageGenerationCapabilities = {
  supportsReferenceImage: boolean;
  maxReferenceImages: number;
};

export function imageGenerationCapabilities(
  provider: CreateImageGenerationRequest['provider']
): ImageGenerationCapabilities {
  return {
    supportsReferenceImage: provider === 'openai' || provider === 'gemini' || provider === 'codex-native',
    maxReferenceImages: provider === 'openai' || provider === 'gemini' || provider === 'codex-native' ? 8 : 0
  };
}

export class ImageGenerationProviderError extends Error {
  readonly publicFacts: PublicErrorFacts;
  constructor(
    readonly code: 'config_missing' | 'upstream_error' | 'unsupported_capability',
    message: string,
    publicFacts?: PublicErrorFacts,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'ImageGenerationProviderError';
    this.publicFacts = sanitizePublicErrorFacts({
      ...(publicFacts ?? { kind: publicErrorKindForCode(code) ?? 'unknown' }),
      upstreamMessage: publicFacts?.upstreamMessage ?? message
    });
  }
}

export async function generateImageContents(
  request: CreateImageGenerationRequest,
  config: CreatorServicesConfig,
  options: {
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    referenceImage?: GeneratedImageContent;
    referenceImages?: GeneratedImageContent[];
    codexNative?: CodexNativeImageRuntime;
    onProgress?(progress: NativeImageProgress): void;
    logicalId?: string;
    onGatewayRequest?(id: string): void;
  } = {}
): Promise<{ model: string; contents: GeneratedImageContent[] }> {
  if (gatewayCreatorBinding(config)) request = { ...request, provider: 'openai' };
  const referenceImages = options.referenceImages
    ?? (options.referenceImage === undefined ? [] : [options.referenceImage]);
  const gateway = gatewayCreatorBinding(config);
  const profile = gateway?.catalog?.find(model => model.modality === 'image' && model.id === gateway.models.image);
  const capabilities = gateway ? { supportsReferenceImage: gateway.capabilities?.image?.includes('edit') === true,
    maxReferenceImages: gateway.capabilities?.image?.includes('edit') ? profile?.imageOptions?.maxReferences ?? 1 : 0 } : imageGenerationCapabilities(request.provider);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException(gateway ? 'Image generation timed out. Check the request status before retrying to avoid duplicate charges.' : 'Image generation timed out. Try again.', 'TimeoutError')), gateway ? DIRECT_IMAGE_TIMEOUT_MS + 30_000 : REQUEST_TIMEOUT_MS);
  const abort = () => controller.abort(options.signal?.reason);
  timeout.unref();
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });
  let nativeExecution = false;
  try {
    controller.signal.throwIfAborted();
    if (
      referenceImages.length > capabilities.maxReferenceImages
    ) {
      throw new ImageGenerationProviderError(
        'unsupported_capability',
        capabilities.supportsReferenceImage
          ? `The ${request.provider} image provider supports at most ${capabilities.maxReferenceImages} reference images`
          : `The ${request.provider} image provider does not support reference images`
      );
    }
    if (request.provider === 'codex-native') {
      if (request.count !== 1) {
        throw new ImageGenerationProviderError(
          'unsupported_capability',
          'The codex-native image provider supports exactly one image per request'
        );
      }
      if (options.codexNative === undefined) {
        throw new ImageGenerationProviderError(
          'config_missing',
          'Configure the local Codex executable and CODEX_HOME before generating images'
        );
      }
      try {
        const configuration = await readCodexImageConfiguration(options.codexNative);
        if (configuration.authentication === 'chatgpt') {
          nativeExecution = true;
          options.onProgress?.({ phase: 'preparing_native_image', message: 'Checking ChatGPT sign-in and Codex native image capabilities...' });
          const status = await inspectCodexImageRuntime(options.codexNative);
          if (!status.ready) throw new ImageGenerationProviderError('config_missing', status.message);
          if (status.executionMode !== 'native') throw new ImageGenerationProviderError('config_missing', 'Codex authentication mode changed. Refresh status and try again.');
          const image = await generateCodexNativeImage({
            runtime: options.codexNative,
            request,
            referenceImages,
            signal: controller.signal,
            onProgress: options.onProgress
          });
          return { model: 'codex-native', contents: [image] };
        }
        return await generateOpenAiImages(
          request,
          config,
          controller.signal,
          referenceImages,
          options.fetchImpl,
          configuration.provider
        );
      } catch (error) {
        if (error instanceof LocalCodexProviderError) {
          throw new ImageGenerationProviderError('config_missing', error.message);
        }
        throw error;
      }
    }
    if (request.provider === 'gemini') {
      return await generateGeminiImages(
        request,
        config,
        controller.signal,
        referenceImages,
        options.fetchImpl
      );
    }
    if (request.provider === 'kling') {
      return await generateKlingImages(request, config, controller.signal, options.fetchImpl);
    }
    if (request.provider === 'imagineart') {
      return await generateImagineArtImages(request, config, controller.signal, options.fetchImpl);
    }
    return await generateOpenAiImages(
      request,
      config,
      controller.signal,
      referenceImages,
      options.fetchImpl,
      undefined,
      options.logicalId,
      options.onGatewayRequest,
      gateway !== undefined
    );
  } catch (error) {
    if (error instanceof ImageGenerationProviderError) throw error;
    if (options.signal?.aborted) throw error;
    if (controller.signal.reason instanceof DOMException && controller.signal.reason.name === 'TimeoutError') {
      const message = gateway ? 'Image generation timed out. Check the request status before retrying to avoid duplicate charges.' : 'Image generation timed out. Try again later.';
      throw new ImageGenerationProviderError('upstream_error', message,
        { kind: 'timeout', provider: request.provider, upstreamMessage: message }, { cause: error });
    }
    if (nativeExecution && error instanceof Error) {
      throw new ImageGenerationProviderError('upstream_error', error.message,
        publicFactsFromFailure(error, request.provider), { cause: error });
    }
    throw new ImageGenerationProviderError(
      'upstream_error',
      'The image generation provider could not be reached',
      publicFactsFromFailure(error, request.provider, {
        timedOut: controller.signal.aborted && options.signal?.aborted !== true
      }),
      { cause: error }
    );
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}

async function generateOpenAiImages(
  request: CreateImageGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  referenceImages: GeneratedImageContent[],
  fetchImpl?: typeof fetch,
  providerOverride?: LocalCodexProvider,
  logicalId?: string,
  onGatewayRequest?: (id: string) => void,
  official = false
) {
  const provider = providerOverride
    ?? (request.provider === 'jimeng' ? config.image.jimeng : config.image.openai);
  if (!provider.apiKey.trim()) missingConfig(request.provider);
  const configuredModel = provider.model.trim()
    || (request.provider === 'jimeng' ? 'doubao-seedream-4-0-250828' : 'gpt-image-2');
  const model = !official && request.provider !== 'jimeng' ? migrateOpenAiImageModel(configuredModel) : configuredModel;
  const binding = gatewayCreatorBinding(config);
  const canonical = official && binding?.catalog?.some(item => item.id === model && item.catalogSchema === 2);
  const parameters = official ? undefined : manualImageParameters(request, request.provider === 'codex-native' ? 'openai' : request.provider, model);
  const size = canonical ? undefined : parameters?.size ?? request.size;
  const endpoint = openAiImageEndpoint(
    provider.baseUrl,
    referenceImages.length === 0 ? 'generations' : 'edits'
  );
  const multipart = referenceImages.length === 0
    ? undefined
    : createImageEditBody({
        model,
        prompt: request.prompt.trim(),
        size,
        quality: parameters?.quality,
        count: request.count,
        images: referenceImages,
        ...(official ? { official: true, aspectRatio: request.aspectRatio, resolution: request.resolution, officialQuality: request.officialQuality } : {})
      });
  let response = await fetchCreatorService({
    endpoint,
    method: 'POST',
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
      'Content-Type': multipart?.contentType ?? 'application/json'
      ,...(logicalId ? { 'Idempotency-Key': logicalId } : {})
      ,...(official ? { Prefer: 'respond-async' } : {})
    },
    body: multipart?.body ?? JSON.stringify({
        model,
        prompt: request.prompt.trim(),
        size,
        ...(official ? {
          ...(request.aspectRatio ? { aspect_ratio: request.aspectRatio } : {}),
          ...(request.resolution ? { resolution: request.resolution } : {}),
          ...(request.officialQuality ? { quality: request.officialQuality } : {})
        } : { quality: parameters?.quality }),
        n: request.count
      }),
    proxy: config.proxy.trim(),
    signal,
    maxResponseBytes: MAX_RESPONSE_BYTES,
    fetchImpl
  });
  const gatewayRequest = response.headers.get('x-request-id');
  if (gatewayRequest && /^[A-Za-z0-9_-]{12,128}$/.test(gatewayRequest)) onGatewayRequest?.(gatewayRequest);
  if (official && response.status === 202) {
    const accepted = await response.json() as { requestId?: string };
    if (!accepted.requestId || accepted.requestId !== gatewayRequest || !/^(?:ocdir|ocreq)_[a-f0-9]{48}$/.test(accepted.requestId)) {
      throw new ImageGenerationProviderError('upstream_error', 'Invalid image generation receipt');
    }
    const statusUrl = openAiCompatibleEndpoint(provider.baseUrl, `requests/${accepted.requestId}`);
    for (;;) {
      signal.throwIfAborted();
      const status = await fetchCreatorService({ endpoint: statusUrl, method: 'GET', headers: { Authorization: `Bearer ${provider.apiKey}` }, proxy: config.proxy.trim(), signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), maxResponseBytes: 16_384, fetchImpl });
      if (!status.ok) {
        void status.body?.cancel().catch(() => undefined);
        throw new ImageGenerationProviderError('upstream_error', 'Could not query the image result. Keep the task to avoid duplicate charges.', { kind: 'provider-failed', upstreamCode: 'request_outcome_unknown', requestId: accepted.requestId });
      }
      const receipt = await status.json() as { state?: string; errorCode?: string };
      if (receipt.state === 'succeeded') {
        response = await fetchCreatorService({ endpoint: appendEndpointPath(statusUrl, 'result'), method: 'GET', headers: { Authorization: `Bearer ${provider.apiKey}` }, proxy: config.proxy.trim(), signal, maxResponseBytes: MAX_RESPONSE_BYTES, fetchImpl });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw new ImageGenerationProviderError('upstream_error', 'The image result cannot be downloaded yet. Keep the task to avoid duplicate charges.', { kind: 'provider-failed', upstreamCode: 'request_outcome_unknown', requestId: accepted.requestId });
        }
        break;
      }
      if (receipt.state === 'failed') {
        response = await fetchCreatorService({ endpoint: appendEndpointPath(statusUrl, 'result'), method: 'GET',
          headers: { Authorization: `Bearer ${provider.apiKey}` }, proxy: config.proxy.trim(), signal,
          maxResponseBytes: 16_384, fetchImpl });
        if (response.status === 409 || response.status === 410) {
          void response.body?.cancel().catch(() => undefined);
          response = Response.json({ error: { code: receipt.errorCode ?? 'official_service_unavailable',
            message: 'The image generation request failed without a stored reason' } }, { status: 503 });
        }
        break;
      }
      if (receipt.state === 'outcome_unknown') throw new ImageGenerationProviderError('upstream_error', 'The image result is unconfirmed. Check request status first to avoid duplicate charges.', { kind: 'provider-failed', upstreamCode: 'request_outcome_unknown', requestId: accepted.requestId });
      if (!['submitting', 'waiting_upstream'].includes(receipt.state ?? '')) throw new ImageGenerationProviderError('upstream_error', 'Invalid image generation request status');
      await delay(1_000, undefined, { signal });
    }
  }
  if (!response.ok) {
    const failure = await creatorServiceErrorInfo(response, 'Image generation', request.provider);
    throw new ImageGenerationProviderError(
      'upstream_error',
      failure.message,
      failure.publicFacts
    );
  }
  const contents = await readGeneratedImages(await response.json() as unknown, {
    apiKey: provider.apiKey,
    authOrigin: endpoint.origin,
    proxy: config.proxy.trim(),
    signal,
    fetchImpl
  });
  return { model, contents };
}

async function generateGeminiImages(
  request: CreateImageGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  referenceImages: GeneratedImageContent[],
  fetchImpl?: typeof fetch
) {
  const provider = config.image.gemini;
  if (!provider.apiKey.trim()) missingConfig('gemini');
  const model = provider.model.trim() || 'gemini-2.5-flash-image';
  const parameters = manualImageParameters(request, 'gemini', model);
  const endpoint = creatorProviderEndpoint(
    provider.baseUrl,
    'https://generativelanguage.googleapis.com/v1beta',
    `models/${encodeURIComponent(model)}:generateContent`
  );
  const generated = await Promise.all(Array.from({ length: request.count }, async () => {
    const response = await fetchCreatorService({
      endpoint,
      method: 'POST',
      headers: { 'x-goog-api-key': provider.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            ...referenceImages.map(referenceImage => ({
              inlineData: {
                mimeType: referenceImage.mime,
                data: referenceImage.content.toString('base64')
              }
            })),
            { text: request.prompt.trim() }
          ]
        }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          ...(parameters.aspectRatio || parameters.resolution ? { imageConfig: {
            ...(parameters.aspectRatio ? { aspectRatio: parameters.aspectRatio } : {}),
            ...(parameters.resolution ? { imageSize: parameters.resolution } : {})
          } } : {})
        }
      }),
      proxy: config.proxy.trim(),
      signal,
      maxResponseBytes: MAX_RESPONSE_BYTES,
      fetchImpl
    });
    if (!response.ok) {
      const failure = await creatorServiceErrorInfo(response, 'Gemini image', request.provider);
      throw new ImageGenerationProviderError(
        'upstream_error',
        failure.message,
        failure.publicFacts
      );
    }
    const part = findGeminiImagePart(await response.json() as unknown);
    if (!part) {
      throw new ImageGenerationProviderError('upstream_error', 'Gemini returned no image data');
    }
    const content = Buffer.from(part.data, 'base64');
    validateImageContent(content);
    return { content, mime: mimeFromHeader(part.mime) ?? detectImageMime(content) };
  }));
  return { model, contents: generated };
}

function openAiImageEndpoint(
  baseUrl: string,
  operation: 'generations' | 'edits'
): URL {
  const endpoint = openAiCompatibleEndpoint(
    versionedOpenAiImageBaseUrl(baseUrl),
    'images/generations'
  );
  endpoint.pathname = endpoint.pathname.replace(
    /\/images\/generations$/i,
    `/images/${operation}`
  );
  return endpoint;
}

function versionedOpenAiImageBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return trimmed;
  const url = new URL(trimmed);
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.some(segment => /^v\d+(?:[a-z][a-z0-9-]*)?$/i.test(segment))) {
    return url.toString();
  }
  const imagesIndex = segments.findIndex(segment => segment.toLowerCase() === 'images');
  if (imagesIndex >= 0) segments.splice(imagesIndex, 0, 'v1');
  else segments.push('v1');
  url.pathname = `/${segments.join('/')}`;
  return url.toString();
}

function createImageEditBody(input: {
  model: string;
  prompt: string;
  size?: string;
  quality?: string;
  count: number;
  images: GeneratedImageContent[];
  aspectRatio?: string;
  resolution?: string;
  officialQuality?: string;
  official?: boolean;
}): { contentType: string; body: Buffer } {
  const boundary = `opencreator-${crypto.randomUUID()}`;
  const parts: Buffer[] = [];
  const addField = (name: string, value: string) => {
    parts.push(Buffer.from([
      `--${boundary}`,
      `Content-Disposition: form-data; name="${name}"`,
      '',
      value,
      ''
    ].join('\r\n')));
  };
  addField('model', input.model);
  addField('prompt', input.prompt);
  if (input.size) addField('size', input.size);
  if (!input.official && input.quality) addField('quality', input.quality);
  if (input.aspectRatio) addField('aspect_ratio', input.aspectRatio);
  if (input.resolution) addField('resolution', input.resolution);
  if (input.officialQuality) addField('quality', input.officialQuality);
  addField('n', String(input.count));
  for (const [index, image] of input.images.entries()) {
    const fieldName = input.images.length === 1 ? 'image' : 'image[]';
    parts.push(Buffer.from([
      `--${boundary}`,
      `Content-Disposition: form-data; name="${fieldName}"; filename="reference-image-${index + 1}"`,
      `Content-Type: ${image.mime}`,
      '',
      ''
    ].join('\r\n')));
    parts.push(image.content);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(parts)
  };
}

async function generateKlingImages(
  request: CreateImageGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch
) {
  const provider = config.image.kling;
  if (!provider.accessKey.trim() || !provider.secretKey.trim()) missingConfig('kling');
  const model = provider.model.trim() || 'kling-v2-1';
  const parameters = manualImageParameters(request, 'kling', model);
  const endpoint = creatorProviderEndpoint(
    provider.baseUrl,
    'https://api-beijing.klingai.com',
    'v1/images/generations'
  );
  const response = await fetchCreatorService({
    endpoint,
    method: 'POST',
    headers: {
      Authorization: createKlingAuthorization(provider.accessKey, provider.secretKey),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model_name: model,
      prompt: request.prompt.trim(),
      aspect_ratio: parameters.aspectRatio,
      n: request.count
    }),
    proxy: config.proxy.trim(),
    signal,
    maxResponseBytes: MAX_RESPONSE_BYTES,
    fetchImpl
  });
  if (!response.ok) {
    const failure = await creatorServiceErrorInfo(response, 'Kling image', request.provider);
    throw new ImageGenerationProviderError(
      'upstream_error',
      failure.message,
      failure.publicFacts
    );
  }
  let payload = await response.json() as unknown;
  const taskId = readNestedString(payload, ['data', 'task_id']);
  if (!taskId) {
    throw new ImageGenerationProviderError('upstream_error', 'Kling returned an invalid image task');
  }
  for (;;) {
    const status = readNestedString(payload, ['data', 'task_status']);
    if (status === 'succeed' || status === 'succeeded' || status === 'completed') break;
    if (status === 'failed') {
      throw new ImageGenerationProviderError('upstream_error', 'Kling image generation failed');
    }
    await waitForRetry(signal);
    const statusResponse = await fetchCreatorService({
      endpoint: appendEndpointPath(endpoint, taskId),
      method: 'GET',
      headers: { Authorization: createKlingAuthorization(provider.accessKey, provider.secretKey) },
      proxy: config.proxy.trim(),
      signal,
      maxResponseBytes: MAX_RESPONSE_BYTES,
      fetchImpl
    });
    if (!statusResponse.ok) {
      const failure = await creatorServiceErrorInfo(statusResponse, 'Kling image', request.provider);
      throw new ImageGenerationProviderError(
        'upstream_error',
        failure.message,
        failure.publicFacts
      );
    }
    payload = await statusResponse.json() as unknown;
  }
  const items = readNestedArray(payload, ['data', 'task_result', 'images']);
  if (!items?.length) {
    throw new ImageGenerationProviderError('upstream_error', 'Kling returned no generated images');
  }
  const contents = await readGeneratedImages({ data: items }, {
    apiKey: '',
    authOrigin: endpoint.origin,
    proxy: config.proxy.trim(),
    signal,
    fetchImpl
  });
  return { model, contents };
}

async function generateImagineArtImages(
  request: CreateImageGenerationRequest,
  config: CreatorServicesConfig,
  signal: AbortSignal,
  fetchImpl?: typeof fetch
) {
  const provider = config.image.imagineart;
  if (!provider.apiKey.trim()) missingConfig('imagineart');
  const prompt = request.prompt.trim();
  if (prompt.length > 2_000) {
    throw new ImageGenerationProviderError(
      'unsupported_capability',
      'The imagineart image provider supports prompts of at most 2000 characters'
    );
  }
  const model = provider.model.trim() || 'imagineart-2.0';
  const parameters = manualImageParameters(request, 'imagineart', model);
  const headers = { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json' };
  const generateOne = async (batchSignal: AbortSignal): Promise<GeneratedImageContent> => {
    const endpoint = creatorProviderEndpoint(
      provider.baseUrl,
      'https://api.imagine.art/v1',
      'image/generate'
    );
    const response = await fetchCreatorService({
      endpoint,
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        input: {
          prompt,
          ...(parameters.aspectRatio ? { aspect_ratio: parameters.aspectRatio } : {})
        }
      }),
      proxy: config.proxy.trim(),
      signal: batchSignal,
      maxResponseBytes: MAX_RESPONSE_BYTES,
      fetchImpl
    });
    if (!response.ok) {
      const failure = await creatorServiceErrorInfo(response, 'ImagineArt image', request.provider);
      throw new ImageGenerationProviderError('upstream_error', failure.message, failure.publicFacts);
    }
    let payload = await response.json() as unknown;
    const generationId = readNestedString(payload, ['data', 'id']);
    if (!generationId) {
      throw new ImageGenerationProviderError('upstream_error', 'ImagineArt returned an invalid image generation');
    }
    for (;;) {
      const status = readNestedString(payload, ['data', 'status']);
      if (status === 'completed') break;
      if (status === 'failed') {
        throw new ImageGenerationProviderError('upstream_error', 'ImagineArt image generation failed');
      }
      await waitForRetry(batchSignal);
      batchSignal.throwIfAborted();
      const statusResponse = await fetchCreatorService({
        endpoint: creatorProviderEndpoint(
          provider.baseUrl,
          'https://api.imagine.art/v1',
          `generations/${encodeURIComponent(generationId)}/status`
        ),
        method: 'GET',
        headers: { Authorization: `Bearer ${provider.apiKey}` },
        proxy: config.proxy.trim(),
        signal: batchSignal,
        maxResponseBytes: MAX_RESPONSE_BYTES,
        fetchImpl
      });
      if (!statusResponse.ok) {
        const failure = await creatorServiceErrorInfo(statusResponse, 'ImagineArt image', request.provider);
        throw new ImageGenerationProviderError('upstream_error', failure.message, failure.publicFacts);
      }
      payload = await statusResponse.json() as unknown;
    }
    const items = readNestedArray(payload, ['data', 'images']);
    if (!items?.length) {
      throw new ImageGenerationProviderError('upstream_error', 'ImagineArt returned no generated images');
    }
    const contents = await readGeneratedImages({ data: items }, {
      apiKey: provider.apiKey,
      authOrigin: endpoint.origin,
      proxy: config.proxy.trim(),
      signal: batchSignal,
      fetchImpl
    });
    return contents[0]!;
  };
  const batch = new AbortController();
  const abortBatch = () => batch.abort(signal.reason);
  if (signal.aborted) abortBatch();
  else signal.addEventListener('abort', abortBatch, { once: true });
  let firstError: unknown;
  let hasFirstError = false;
  try {
    const contents = await Promise.all(
      Array.from({ length: request.count }, async () => {
        try {
          return await generateOne(batch.signal);
        } catch (error) {
          if (!hasFirstError) {
            hasFirstError = true;
            firstError = error;
            batch.abort(error);
          }
          throw error;
        }
      })
    );
    return { model, contents };
  } catch (error) {
    throw hasFirstError ? firstError : error;
  } finally {
    signal.removeEventListener('abort', abortBatch);
  }
}

function missingConfig(provider: CreateImageGenerationRequest['provider']): never {
  throw new ImageGenerationProviderError(
    'config_missing',
    `Configure ${provider} image generation credentials before generating images`
  );
}

function manualImageParameters(request: CreateImageGenerationRequest, provider: CreateImageGenerationRequest['provider'], model: string) {
  const options = imageModelOptions(provider, model);
  const select = (value: string | undefined, allowed: string[] | undefined, fallback?: string) => {
    if (value && !allowed?.includes(value)) {
      throw new ImageGenerationProviderError('unsupported_capability', `The ${model} image model does not support the selected image parameter`);
    }
    return value || (fallback && allowed?.includes(fallback) ? fallback : allowed?.[0]);
  };
  const aspectRatio = select(request.aspectRatio, options.aspectRatios, imageSizeAspectRatio(request.size));
  const resolution = select(request.resolution, options.resolutions);
  const quality = select(request.modelQuality, options.qualities, request.quality);
  return {
    aspectRatio, resolution, quality,
    size: aspectRatio && provider !== 'gemini' && provider !== 'kling' && provider !== 'imagineart'
      && (provider !== 'openai' || request.aspectRatio || request.resolution)
      ? imageModelPixelSize(provider, aspectRatio, resolution) : request.size
  };
}

function findGeminiImagePart(payload: unknown): { data: string; mime: string | null } | undefined {
  if (!isRecord(payload) || !Array.isArray(payload.candidates)) return undefined;
  for (const candidate of payload.candidates) {
    if (!isRecord(candidate) || !isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) continue;
    for (const part of candidate.content.parts) {
      if (!isRecord(part)) continue;
      const inline = isRecord(part.inlineData)
        ? part.inlineData
        : isRecord(part.inline_data)
          ? part.inline_data
          : undefined;
      if (inline && typeof inline.data === 'string') {
        const mime = typeof inline.mimeType === 'string'
          ? inline.mimeType
          : typeof inline.mime_type === 'string'
            ? inline.mime_type
            : null;
        return { data: inline.data, mime };
      }
    }
  }
  return undefined;
}

function readNestedString(value: unknown, path: string[]): string | undefined {
  let current: unknown = value;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return typeof current === 'string' ? current : undefined;
}

function readNestedArray(value: unknown, path: string[]): unknown[] | undefined {
  let current: unknown = value;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return Array.isArray(current) ? current : undefined;
}

async function waitForRetry(signal: AbortSignal) {
  await new Promise<void>((resolveWait, reject) => {
    const finish = () => {
      signal.removeEventListener('abort', abort);
      resolveWait();
    };
    const timer = setTimeout(finish, 1_500);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

async function readGeneratedImages(
  payload: unknown,
  input: {
    apiKey: string;
    authOrigin: string;
    proxy: string;
    signal: AbortSignal;
    fetchImpl?: typeof fetch;
  }
): Promise<GeneratedImageContent[]> {
  if (!isRecord(payload) || !Array.isArray(payload.data) || payload.data.length === 0) {
    throw new ImageGenerationProviderError('upstream_error', 'The image provider returned no images');
  }
  return await Promise.all(payload.data.slice(0, 4).map(async item => {
    if (!isRecord(item)) {
      throw new ImageGenerationProviderError('upstream_error', 'The image provider returned invalid image data');
    }
    if (typeof item.b64_json === 'string') {
      const content = Buffer.from(item.b64_json, 'base64');
      validateImageContent(content);
      return { content, mime: detectImageMime(content) };
    }
    if (typeof item.url === 'string') {
      let endpoint: URL;
      try {
        endpoint = new URL(item.url);
      } catch {
        throw new ImageGenerationProviderError('upstream_error', 'The image provider returned an invalid image URL');
      }
      if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
        throw new ImageGenerationProviderError('upstream_error', 'The image provider returned an unsupported image URL');
      }
      const response = await fetchCreatorService({
        endpoint,
        method: 'GET',
        headers: endpoint.origin === input.authOrigin
          ? { Authorization: `Bearer ${input.apiKey}` }
          : {},
        proxy: input.proxy,
        signal: input.signal,
        maxResponseBytes: MAX_IMAGE_BYTES,
        fetchImpl: input.fetchImpl
      });
      if (!response.ok) {
        throw new ImageGenerationProviderError('upstream_error', 'The generated image could not be downloaded');
      }
      const content = Buffer.from(await response.arrayBuffer());
      validateImageContent(content);
      return {
        content,
        mime: mimeFromHeader(response.headers.get('content-type')) ?? detectImageMime(content)
      };
    }
    throw new ImageGenerationProviderError('upstream_error', 'The image provider returned invalid image data');
  }));
}

function validateImageContent(content: Buffer) {
  if (content.length === 0 || content.length > MAX_IMAGE_BYTES) {
    throw new ImageGenerationProviderError('upstream_error', 'The image provider returned an invalid image file');
  }
}

function detectImageMime(content: Buffer): ImageGenerationAsset['mime'] {
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (content[0] === 0xff && content[1] === 0xd8) return 'image/jpeg';
  if (content.subarray(0, 4).toString('ascii') === 'RIFF'
    && content.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return 'image/png';
}

function mimeFromHeader(value: string | null): ImageGenerationAsset['mime'] | undefined {
  const mime = value?.split(';')[0]?.trim().toLowerCase();
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') return mime;
  return undefined;
}
