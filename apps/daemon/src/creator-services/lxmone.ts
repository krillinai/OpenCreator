import type {
  CreateVideoGenerationRequest,
  PublicErrorFacts,
  VideoGenerationStatus
} from '@opencreator/protocol';
import { sanitizePublicErrorFacts } from '@opencreator/protocol';
import { randomUUID } from 'node:crypto';
import { redactText } from '../security/redaction.js';
import {
  creatorServiceErrorInfo,
  creatorServiceFailureFacts,
  fetchCreatorService,
  isRecord
} from './upstream-fetch.js';

export const LXMONE_BASE_URL = 'https://lxmone.xyz/v1';
export const LXMONE_ORIGIN = 'https://lxmone.xyz';
export const LXMONE_DOCS_URL = 'https://lxmone.xyz/docs/';

export const LXMONE_TERMINAL_FAILURE_STATUSES = new Set([
  'failed',
  'unverified',
  'cancelled',
  'canceled',
  'expired',
  'rejected'
]);

const MAX_REDIRECT_HOPS = 5;
const MAX_RETRY_AFTER_MS = 60_000;
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 1_000;
const DEFAULT_CONFLICT_BACKOFF_BASE_MS = 500;
const MAX_CONFLICT_BACKOFF_MS = 4_000;
const DEFAULT_MAX_POLL_TRANSIENT_RETRIES = 3;
const SAFE_UPSTREAM_ID = /^[A-Za-z0-9._:-]{1,256}$/;
const SIGNED_URL_QUERY_PATTERN = /(https?:\/\/[^\s"'<>?#]+)\?([^\s"'<>#]+)/gi;
const BEARER_TOKEN_PATTERN = /\bBearer\s+([^\s"',}\]]+)/gi;

export class LxmoneValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LxmoneValidationError';
  }
}

export class LxmoneUpstreamError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly publicFacts?: PublicErrorFacts
  ) {
    super(message);
    this.name = 'LxmoneUpstreamError';
  }
}

export type LxmoneAuthProbeResult = {
  connected: boolean;
  status: number;
  models: string[];
  error?: string;
};

export type LxmonePollResult = {
  payload: Record<string, unknown>;
  status: VideoGenerationStatus;
  rawStatus?: string;
  terminalReason?: string;
  progress: number;
  progressKnown: boolean;
  error?: string;
  publicFacts?: PublicErrorFacts;
};

export type LxmoneSleep = (ms: number, signal: AbortSignal) => Promise<void>;

export function isValidLxmoneBaseUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const url = new URL(trimmed);
    const normalizedPath = url.pathname.replace(/\/+$/, '');
    return url.protocol === 'https:'
      && url.hostname.toLowerCase() === 'lxmone.xyz'
      && url.port === ''
      && !url.username
      && !url.password
      && !url.search
      && !url.hash
      && (normalizedPath === '' || normalizedPath === '/v1');
  } catch {
    return false;
  }
}

export function resolveLxmoneEndpoint(configuredBaseUrl: string, resourcePath: string): URL {
  if (!isValidLxmoneBaseUrl(configuredBaseUrl)) {
    throw new LxmoneValidationError(`lxmone.xyz base URL must be ${LXMONE_BASE_URL}`);
  }
  const normalized = resourcePath.replace(/^\/+/, '');
  return new URL(`${LXMONE_BASE_URL}/${normalized}`);
}

export function redactLxmoneSensitiveText(text: string, apiKey?: string): string {
  let result = text;
  const trimmedKey = apiKey?.trim();
  if (trimmedKey && trimmedKey.length >= 4) {
    result = result.split(trimmedKey).join('[REDACTED]');
  }
  result = result
    .replace(SIGNED_URL_QUERY_PATTERN, '$1?[REDACTED]')
    .replace(BEARER_TOKEN_PATTERN, 'Bearer [REDACTED]');
  return redactText(result);
}

export function sanitizeLxmoneErrorFacts(
  facts: PublicErrorFacts | undefined,
  apiKey?: string
): PublicErrorFacts | undefined {
  if (facts === undefined) return undefined;
  return sanitizePublicErrorFacts({
    ...facts,
    provider: facts.provider ?? 'lxmone',
    ...(facts.upstreamMessage === undefined
      ? {}
      : { upstreamMessage: redactLxmoneSensitiveText(facts.upstreamMessage, apiKey) })
  });
}

export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs = Date.now()
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return undefined;
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1_000));
  }
  const targetMs = Date.parse(trimmed);
  if (!Number.isFinite(targetMs)) return undefined;
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, targetMs - nowMs));
}

export function normalizeLxmoneVideoStatus(rawStatus: unknown): {
  status: VideoGenerationStatus;
  rawStatus?: string;
  terminalReason?: string;
} {
  if (typeof rawStatus !== 'string') return { status: 'queued' };
  const normalized = rawStatus.trim().toLowerCase();
  if (!normalized) return { status: 'queued' };
  if (
    normalized === 'completed'
    || normalized === 'succeeded'
    || normalized === 'succeed'
    || normalized === 'success'
  ) {
    return { status: 'completed', rawStatus: normalized };
  }
  if (LXMONE_TERMINAL_FAILURE_STATUSES.has(normalized)) {
    return { status: 'failed', rawStatus: normalized, terminalReason: normalized };
  }
  if (
    normalized === 'in_progress'
    || normalized === 'processing'
    || normalized === 'running'
    || normalized === 'generating'
  ) {
    return { status: 'in_progress', rawStatus: normalized };
  }
  return { status: 'queued', rawStatus: normalized };
}

export async function probeLxmoneAuth(input: {
  apiKey: string;
  baseUrl?: string;
  proxy?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LxmoneAuthProbeResult> {
  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    return { connected: false, status: 401, models: [], error: 'API key is required' };
  }
  const endpoint = resolveLxmoneEndpoint(input.baseUrl ?? LXMONE_BASE_URL, 'models');
  const signal = input.signal ?? AbortSignal.timeout(15_000);
  let response: Response;
  try {
    response = await fetchCreatorService({
      endpoint,
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      proxy: input.proxy?.trim() ?? '',
      signal,
      redirect: 'error',
      maxResponseBytes: 2 * 1024 * 1024,
      fetchImpl: input.fetchImpl
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'lxmone.xyz connection failed';
    return {
      connected: false,
      status: 0,
      models: [],
      error: redactLxmoneSensitiveText(raw, apiKey)
    };
  }
  if (response.status === 401) {
    void response.body?.cancel().catch(() => undefined);
    return {
      connected: false,
      status: 401,
      models: [],
      error: 'lxmone.xyz rejected the API key (HTTP 401)'
    };
  }
  if (!response.ok) {
    const failure = await creatorServiceErrorInfo(response, 'lxmone.xyz', 'lxmone');
    return {
      connected: false,
      status: response.status,
      models: [],
      error: redactLxmoneSensitiveText(failure.message, apiKey)
    };
  }
  const payload = await response.json().catch(() => undefined) as { data?: Array<{ id?: string }> } | undefined;
  const models = Array.isArray(payload?.data)
    ? payload.data
        .map(item => (typeof item?.id === 'string' ? item.id.trim() : ''))
        .filter(id => id.length > 0)
    : [];
  return { connected: true, status: response.status, models };
}

export function buildLxmoneVideoPayload(
  request: CreateVideoGenerationRequest,
  model: string
): Record<string, unknown> {
  const normalizedModel = model.trim().toLowerCase();
  if (normalizedModel === 'kling-4.5-preview') {
    if (request.duration < 10) {
      throw new LxmoneValidationError('kling-4.5-preview requires a duration of at least 10 seconds');
    }
    if (request.referenceImage !== undefined) {
      throw new LxmoneValidationError('kling-4.5-preview does not support Base64 reference images');
    }
  }
  const durationKey = normalizedModel === 'happywan' ? 'seconds' : 'duration';
  const resolution = normalizedModel === 'kling-4.5-preview' ? '480p' : '720p';
  const payload: Record<string, unknown> = {
    model: model.trim(),
    prompt: request.prompt.trim(),
    [durationKey]: request.duration,
    resolution,
    aspect_ratio: lxmoneAspectRatio(request.size)
  };
  if (request.referenceImage !== undefined) {
    payload.reference_images = [
      `data:${request.referenceImage.mime};base64,${request.referenceImage.data}`
    ];
  }
  return payload;
}

export async function submitLxmoneVideoJob(input: {
  request: CreateVideoGenerationRequest;
  baseUrl: string;
  apiKey: string;
  model: string;
  idempotencyKey?: string;
  proxy?: string;
  signal: AbortSignal;
  maxResponseBytes: number;
  fetchImpl?: typeof fetch;
}): Promise<LxmonePollResult & { upstreamId: string; idempotencyKey: string }> {
  const apiKey = input.apiKey.trim();
  const endpoint = resolveLxmoneEndpoint(input.baseUrl, 'videos');
  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const body = buildLxmoneVideoPayload(input.request, input.model);

  // Single-attempt billable POST: never auto-retry video submission.
  let response: Response;
  try {
    response = await fetchCreatorService({
      endpoint,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey
      },
      body: JSON.stringify(body),
      proxy: input.proxy?.trim() ?? '',
      signal: input.signal,
      redirect: 'error',
      maxResponseBytes: input.maxResponseBytes,
      fetchImpl: input.fetchImpl
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'lxmone.xyz video request failed';
    throw new LxmoneUpstreamError(
      redactLxmoneSensitiveText(raw, apiKey),
      502,
      sanitizeLxmoneErrorFacts({ kind: 'unavailable', provider: 'lxmone' }, apiKey)
    );
  }
  if (!response.ok) {
    const failure = await creatorServiceErrorInfo(response, 'lxmone.xyz video', 'lxmone');
    throw new LxmoneUpstreamError(
      redactLxmoneSensitiveText(failure.message, apiKey),
      response.status === 402 ? 402 : 502,
      sanitizeLxmoneErrorFacts(failure.publicFacts, apiKey)
    );
  }
  const payload = await response.json().catch(() => undefined);
  if (!isRecord(payload)) {
    throw new LxmoneUpstreamError('lxmone.xyz returned an invalid video job', 502);
  }
  const upstreamId = readUpstreamId(payload);
  if (!upstreamId || !SAFE_UPSTREAM_ID.test(upstreamId)) {
    throw new LxmoneUpstreamError('lxmone.xyz returned an invalid video job id', 502);
  }
  return {
    upstreamId,
    idempotencyKey,
    ...normalizeLxmoneVideoPayload(payload, apiKey)
  };
}

export async function pollLxmoneVideoJob(input: {
  upstreamId: string;
  baseUrl: string;
  apiKey: string;
  proxy?: string;
  signal: AbortSignal;
  maxResponseBytes: number;
  maxTransientRetries?: number;
  sleep?: LxmoneSleep;
  nowMs?: () => number;
  fetchImpl?: typeof fetch;
}): Promise<LxmonePollResult> {
  if (!SAFE_UPSTREAM_ID.test(input.upstreamId)) {
    throw new LxmoneValidationError('Invalid lxmone.xyz video job id');
  }
  const apiKey = input.apiKey.trim();
  const endpoint = resolveLxmoneEndpoint(
    input.baseUrl,
    `videos/${encodeURIComponent(input.upstreamId)}`
  );
  const maxRetries = Math.max(0, input.maxTransientRetries ?? DEFAULT_MAX_POLL_TRANSIENT_RETRIES);
  const sleep = input.sleep ?? abortableSleep;
  const nowMs = input.nowMs ?? (() => Date.now());

  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      response = await fetchCreatorService({
        endpoint,
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        proxy: input.proxy?.trim() ?? '',
        signal: input.signal,
        redirect: 'error',
        maxResponseBytes: input.maxResponseBytes,
        fetchImpl: input.fetchImpl
      });
    } catch (error) {
      const raw = error instanceof Error ? error.message : 'lxmone.xyz video status check failed';
      throw new LxmoneUpstreamError(
        redactLxmoneSensitiveText(raw, apiKey),
        502,
        sanitizeLxmoneErrorFacts({ kind: 'unavailable', provider: 'lxmone' }, apiKey)
      );
    }

    if (response.status === 429 && attempt < maxRetries) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), nowMs())
        ?? Math.min(MAX_RETRY_AFTER_MS, DEFAULT_RATE_LIMIT_BACKOFF_MS * (2 ** attempt));
      void response.body?.cancel().catch(() => undefined);
      await sleep(retryAfterMs, input.signal);
      continue;
    }

    if (response.status === 409 && attempt < maxRetries) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), nowMs())
        ?? Math.min(MAX_CONFLICT_BACKOFF_MS, DEFAULT_CONFLICT_BACKOFF_BASE_MS * (2 ** attempt));
      void response.body?.cancel().catch(() => undefined);
      await sleep(retryAfterMs, input.signal);
      continue;
    }

    if (!response.ok) {
      const failure = await creatorServiceErrorInfo(response, 'lxmone.xyz video', 'lxmone');
      const baseFacts: PublicErrorFacts = response.status === 409
        ? { ...failure.publicFacts, kind: 'conflict' }
        : failure.publicFacts;
      throw new LxmoneUpstreamError(
        redactLxmoneSensitiveText(failure.message, apiKey),
        502,
        sanitizeLxmoneErrorFacts(baseFacts, apiKey)
      );
    }

    const payload = await response.json().catch(() => undefined);
    if (!isRecord(payload)) {
      throw new LxmoneUpstreamError('lxmone.xyz returned an invalid video status payload', 502);
    }
    return normalizeLxmoneVideoPayload(payload, apiKey);
  }
}

export function extractLxmoneVideoUrl(payload: Record<string, unknown>): string | undefined {
  const candidates = [
    readString(payload, ['video_url']),
    readString(payload, ['url']),
    readString(payload, ['output_url']),
    readString(payload, ['metadata', 'direct_url']),
    readString(payload, ['content', 'video_url']),
    readString(payload, ['content', 'videoUrl']),
    readString(payload, ['output', 'video_url']),
    readString(payload, ['result', 'video_url']),
    readString(payload, ['data', 'video_url']),
    readString(payload, ['data', 'url'])
  ];
  return candidates.find(candidate => typeof candidate === 'string' && candidate.trim().length > 0)?.trim();
}

function resolveRelativeLxmoneContentUrl(rawUrl: string): URL | undefined {
  if (!rawUrl.startsWith('/')) return undefined;
  let resolved: URL;
  try {
    resolved = new URL(rawUrl, LXMONE_ORIGIN);
  } catch {
    return undefined;
  }
  if (
    resolved.origin !== LXMONE_ORIGIN
    || resolved.search !== ''
    || resolved.hash !== ''
    || !/^\/v1\/videos\/[A-Za-z0-9._:%-]+\/content$/.test(resolved.pathname)
  ) {
    return undefined;
  }
  return resolved;
}

export async function downloadLxmoneVideo(input: {
  upstreamId: string;
  baseUrl: string;
  apiKey: string;
  payload: Record<string, unknown>;
  proxy?: string;
  signal: AbortSignal;
  maxBytes: number;
  sleep?: LxmoneSleep;
  nowMs?: () => number;
  fetchImpl?: typeof fetch;
}): Promise<Buffer> {
  if (!SAFE_UPSTREAM_ID.test(input.upstreamId)) {
    throw new LxmoneValidationError('Invalid lxmone.xyz video job id');
  }
  const apiKey = input.apiKey.trim();
  const directUrlValue = extractLxmoneVideoUrl(input.payload);
  const contentEndpoint = resolveLxmoneEndpoint(
    input.baseUrl,
    `videos/${encodeURIComponent(input.upstreamId)}/content`
  );

  if (directUrlValue !== undefined) {
    const relativeContentUrl = resolveRelativeLxmoneContentUrl(directUrlValue);
    if (relativeContentUrl !== undefined) {
      const downloaded = await downloadLxmoneHttpsUrl({
        url: relativeContentUrl,
        apiKey,
        sendAuthOnInitialHop: true,
        proxy: input.proxy,
        signal: input.signal,
        maxBytes: input.maxBytes,
        mediaLabel: 'video',
        sleep: input.sleep,
        nowMs: input.nowMs,
        fetchImpl: input.fetchImpl
      });
      return downloaded.content;
    }
    const directUrl = parseHttpsMediaUrl(directUrlValue, 'video', apiKey);
    try {
      const downloaded = await downloadLxmoneHttpsUrl({
        url: directUrl,
        apiKey,
        sendAuthOnInitialHop: directUrl.origin === LXMONE_ORIGIN,
        proxy: input.proxy,
        signal: input.signal,
        maxBytes: input.maxBytes,
        mediaLabel: 'video',
        sleep: input.sleep,
        nowMs: input.nowMs,
        fetchImpl: input.fetchImpl
      });
      return downloaded.content;
    } catch (error) {
      if (
        error instanceof LxmoneUpstreamError
        && (error.publicFacts?.httpStatus === 403 || error.publicFacts?.httpStatus === 404 || error.publicFacts?.httpStatus === 410)
      ) {
        const fallback = await downloadLxmoneHttpsUrl({
          url: contentEndpoint,
          apiKey,
          sendAuthOnInitialHop: true,
          proxy: input.proxy,
          signal: input.signal,
          maxBytes: input.maxBytes,
          mediaLabel: 'video',
          sleep: input.sleep,
          nowMs: input.nowMs,
          fetchImpl: input.fetchImpl
        });
        return fallback.content;
      }
      throw error;
    }
  }

  const fallback = await downloadLxmoneHttpsUrl({
    url: contentEndpoint,
    apiKey,
    sendAuthOnInitialHop: true,
    proxy: input.proxy,
    signal: input.signal,
    maxBytes: input.maxBytes,
    mediaLabel: 'video',
    sleep: input.sleep,
    nowMs: input.nowMs,
    fetchImpl: input.fetchImpl
  });
  return fallback.content;
}

export async function downloadLxmoneHttpsUrl(input: {
  url: URL;
  apiKey: string;
  sendAuthOnInitialHop: boolean;
  proxy?: string;
  signal: AbortSignal;
  maxBytes: number;
  mediaLabel: 'video' | 'image';
  maxTransientRetries?: number;
  sleep?: LxmoneSleep;
  nowMs?: () => number;
  fetchImpl?: typeof fetch;
}): Promise<{ content: Buffer; contentType: string | null }> {
  const apiKey = input.apiKey.trim();
  const maxRetries = Math.max(0, input.maxTransientRetries ?? DEFAULT_MAX_POLL_TRANSIENT_RETRIES);
  const sleep = input.sleep ?? abortableSleep;
  const nowMs = input.nowMs ?? (() => Date.now());
  let currentUrl = assertHttpsMediaUrl(input.url, input.mediaLabel);
  let transientAttempt = 0;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; ) {
    // Strip Authorization on every redirect/CDN hop; only send on hop 0 to lxmone.xyz origin.
    const headers: Record<string, string> = hop === 0
      && input.sendAuthOnInitialHop
      && currentUrl.origin === LXMONE_ORIGIN
      && apiKey.length > 0
      ? { Authorization: `Bearer ${apiKey}` }
      : {};

    let response: Response;
    try {
      response = await fetchCreatorService({
        endpoint: currentUrl,
        method: 'GET',
        headers,
        proxy: input.proxy?.trim() ?? '',
        signal: input.signal,
        redirect: 'manual',
        maxResponseBytes: input.maxBytes,
        fetchImpl: input.fetchImpl
      });
    } catch (error) {
      const raw = error instanceof Error
        ? error.message
        : `lxmone.xyz ${input.mediaLabel} download failed`;
      throw new LxmoneUpstreamError(
        redactLxmoneSensitiveText(raw, apiKey),
        502,
        sanitizeLxmoneErrorFacts({ kind: 'unavailable', provider: 'lxmone' }, apiKey)
      );
    }

    if ((response.status === 429 || response.status === 409) && hop === 0 && currentUrl.origin === LXMONE_ORIGIN && transientAttempt < maxRetries) {
      const fallbackDelay = response.status === 429
        ? Math.min(MAX_RETRY_AFTER_MS, DEFAULT_RATE_LIMIT_BACKOFF_MS * (2 ** transientAttempt))
        : Math.min(MAX_CONFLICT_BACKOFF_MS, DEFAULT_CONFLICT_BACKOFF_BASE_MS * (2 ** transientAttempt));
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), nowMs()) ?? fallbackDelay;
      void response.body?.cancel().catch(() => undefined);
      transientAttempt += 1;
      await sleep(retryAfterMs, input.signal);
      continue;
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      void response.body?.cancel().catch(() => undefined);
      if (!location) {
        throw new LxmoneUpstreamError(
          `lxmone.xyz ${input.mediaLabel} redirect response is missing a Location header`,
          502,
          sanitizeLxmoneErrorFacts({ kind: 'invalid-response', provider: 'lxmone' }, apiKey)
        );
      }
      if (hop === MAX_REDIRECT_HOPS) {
        throw new LxmoneUpstreamError(
          `lxmone.xyz ${input.mediaLabel} download exceeded redirect limit`,
          502,
          sanitizeLxmoneErrorFacts({ kind: 'invalid-response', provider: 'lxmone' }, apiKey)
        );
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, currentUrl);
      } catch {
        throw new LxmoneUpstreamError(
          `lxmone.xyz returned an invalid ${input.mediaLabel} redirect URL`,
          502,
          sanitizeLxmoneErrorFacts({ kind: 'invalid-response', provider: 'lxmone' }, apiKey)
        );
      }
      currentUrl = assertHttpsMediaUrl(nextUrl, input.mediaLabel);
      hop += 1;
      continue;
    }

    if (!response.ok) {
      const failure = await creatorServiceErrorInfo(
        response,
        `lxmone.xyz ${input.mediaLabel} download`,
        'lxmone'
      );
      throw new LxmoneUpstreamError(
        redactLxmoneSensitiveText(failure.message, apiKey),
        502,
        sanitizeLxmoneErrorFacts(failure.publicFacts, apiKey)
      );
    }

    const content = Buffer.from(await response.arrayBuffer());
    if (content.length === 0 || content.length > input.maxBytes) {
      throw new LxmoneUpstreamError(
        `lxmone.xyz returned an invalid ${input.mediaLabel} file`,
        502,
        sanitizeLxmoneErrorFacts({ kind: 'invalid-response', provider: 'lxmone' }, apiKey)
      );
    }
    return { content, contentType: response.headers.get('content-type') };
  }

  throw new LxmoneUpstreamError(
    `lxmone.xyz ${input.mediaLabel} download exceeded redirect limit`,
    502
  );
}

export function parseHttpsMediaUrl(
  rawUrl: string,
  mediaLabel: 'video' | 'image',
  apiKey?: string
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new LxmoneUpstreamError(
      redactLxmoneSensitiveText(`lxmone.xyz returned an invalid ${mediaLabel} download URL`, apiKey),
      502,
      sanitizeLxmoneErrorFacts({ kind: 'invalid-response', provider: 'lxmone' }, apiKey)
    );
  }
  return assertHttpsMediaUrl(parsed, mediaLabel);
}

function assertHttpsMediaUrl(url: URL, mediaLabel: 'video' | 'image'): URL {
  if (url.protocol !== 'https:' || !url.hostname) {
    throw new LxmoneUpstreamError(
      `lxmone.xyz ${mediaLabel} download URL must use HTTPS`,
      502,
      { kind: 'invalid-response', provider: 'lxmone' }
    );
  }
  return url;
}

function normalizeLxmoneVideoPayload(
  payload: Record<string, unknown>,
  apiKey: string
): LxmonePollResult {
  const normalized = normalizeLxmoneVideoStatus(
    payload.status ?? readValue(payload, ['data', 'status'])
  );
  const progress = readLxmoneProgress(
    payload.progress ?? readValue(payload, ['data', 'progress']),
    normalized.status
  );
  if (normalized.status === 'failed') {
    const rawFacts = creatorServiceFailureFacts(payload, 'lxmone');
    const mergedFacts = sanitizeLxmoneErrorFacts({
      ...rawFacts,
      upstreamCode: rawFacts.upstreamCode ?? normalized.terminalReason
    }, apiKey)!;
    const errorMessage = redactLxmoneSensitiveText(
      'Video generation failed'
        + (mergedFacts.upstreamCode === undefined ? '' : ` (upstream code: ${mergedFacts.upstreamCode})`)
        + (mergedFacts.upstreamMessage === undefined ? '' : `: ${mergedFacts.upstreamMessage}`),
      apiKey
    );
    return {
      payload,
      status: 'failed',
      rawStatus: normalized.rawStatus,
      terminalReason: normalized.terminalReason,
      progress: progress.value,
      progressKnown: progress.known,
      error: errorMessage,
      publicFacts: mergedFacts
    };
  }
  return {
    payload,
    status: normalized.status,
    rawStatus: normalized.rawStatus,
    progress: progress.value,
    progressKnown: progress.known
  };
}

function readUpstreamId(payload: Record<string, unknown>): string | undefined {
  return readString(payload, ['id'])
    ?? readString(payload, ['task_id'])
    ?? readString(payload, ['data', 'id'])
    ?? readString(payload, ['data', 'task_id']);
}

function readLxmoneProgress(
  value: unknown,
  status: VideoGenerationStatus
): { value: number; known: boolean } {
  if (status === 'completed') return { value: 100, known: true };
  const numeric = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) {
    return { value: 0, known: false };
  }
  return { value: Math.max(0, Math.min(99, Math.round(numeric))), known: true };
}

function lxmoneAspectRatio(size: CreateVideoGenerationRequest['size']): string {
  if (size === '720x1280') return '9:16';
  if (size === '1024x1024') return '1:1';
  return '16:9';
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

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', abort);
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    timer.unref();
    const abort = () => {
      clearTimeout(timer);
      cleanup();
      reject(abortError());
    };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}
