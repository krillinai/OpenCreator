export class GatewayError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly requestId?: string,
    public readonly retryable = false,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

function retryAfterMs(res: Response) {
  const value = res.headers.get('Retry-After')?.trim();
  if (!value) return;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000
    : /^[a-z]{3}/i.test(value) ? Date.parse(value) - Date.now() : NaN;
  if (!Number.isNaN(ms)) return Math.max(500, Math.min(15000, ms));
}

export const maxThrottleAttempts = 5;

export function throttleDelay(error: GatewayError, attempt: number) {
  const backoff = Math.min(8000, 1000 * 2 ** (attempt - 1));
  return Math.min(15000, Math.max(error.retryAfterMs ?? 0, backoff) + Math.random() * 400);
}

export interface IdempotentCallOptions<T> {
  accountId: string;
  operation: 'audio/transcriptions' | 'chat/completions' | 'audio/speech';
  canonicalPayload: string;
  buildRequest: () => { url: string; body: BodyInit; headers?: Record<string, string> };
  parseResponse: (res: Response) => Promise<T>;
  onUploadProgress?: (ratio: number) => void;
  maxAttempts?: number;
  beforeRetry?: (error: GatewayError) => Promise<void>;
  signal?: AbortSignal;
}

type Envelope = {
  error?: { code?: string; message?: string };
  errorCode?: string;
  requestId?: string;
  state?: string;
  billingState?: string;
};

let csrfToken = '';
let csrfRefreshInFlight: Promise<string> | null = null;
let authHandler: (() => void | Promise<void>) | undefined;
let authPending: Promise<void> | undefined;

function checkPath(path: string) {
  if (!/^\/(?:api\/)?v1\//.test(path)) throw new GatewayError('invalid_path', 0, 'invalid_path');
}

function gatewayFetch(path: string, init: RequestInit = {}) {
  checkPath(path);
  return fetch(path, { ...init, credentials: 'same-origin', mode: 'same-origin', cache: 'no-store' });
}

export function clearCsrfToken() {
  csrfToken = '';
  csrfRefreshInFlight = null;
}

export function onAuthRequired(handler: () => void | Promise<void>) {
  authHandler = handler;
  return () => { if (authHandler === handler) authHandler = undefined; };
}

async function checkAccess(res: Response) {
  if (res.status === 401) {
    csrfToken = '';
    authPending ??= Promise.resolve().then(authHandler).finally(() => { authPending = undefined; });
    try { await authPending; } catch { /* Draft errors must not hide the queue pause signal. */ }
    throw new GatewayError('auth_required', 401, 'auth_required');
  }
  if (res.status === 402) throw new GatewayError('credits_insufficient', 402, 'credits_insufficient');
}

export function ensureCsrfToken(refresh = false): Promise<string> {
  if (refresh) csrfToken = '';
  if (csrfToken) return Promise.resolve(csrfToken);
  if (csrfRefreshInFlight) return csrfRefreshInFlight;
  // The server sets __Host-oc_csrf and returns its matching header value.
  const pending = gatewayFetch('/api/v1/auth/csrf').then(async res => {
    await checkAccess(res);
    const token = res.ok && (await res.json()).csrfToken;
    if (typeof token !== 'string' || !token.trim()) {
      throw new GatewayError('csrf_unavailable', res.status, 'csrf_unavailable');
    }
    if (csrfRefreshInFlight !== pending) throw new GatewayError('session_changed', 401, 'session_changed');
    return csrfToken = token;
  }).finally(() => { if (csrfRefreshInFlight === pending) csrfRefreshInFlight = null; });
  return csrfRefreshInFlight = pending;
}

async function envelope(res: Response): Promise<Envelope> {
  return (await res.clone().json().catch(() => null)) ?? {};
}

function upload(url: string, body: FormData, headers: Record<string, string>,
  progress: (ratio: number) => void, signal?: AbortSignal) {
  checkPath(url);
  return new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    const abort = () => xhr.abort();
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) progress(Math.min(1, event.loaded / event.total));
    };
    xhr.upload.onload = () => progress(1);
    xhr.onload = () => {
      const headers = new Headers();
      for (const name of ['Content-Type', 'X-Request-ID', 'Retry-After']) {
        const value = xhr.getResponseHeader(name);
        if (value) headers.set(name, value);
      }
      resolve(new Response(xhr.response || null, { status: xhr.status, headers }));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new TypeError('upload_failed'));
    xhr.onabort = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    xhr.onloadend = () => signal?.removeEventListener('abort', abort);
    signal?.addEventListener('abort', abort, { once: true });
    xhr.send(body);
  });
}

async function post(build: IdempotentCallOptions<unknown>['buildRequest'], signal?: AbortSignal, key?: string,
  onUploadProgress?: (ratio: number) => void) {
  for (let replay = 0; ; replay++) {
    signal?.throwIfAborted();
    const token = await ensureCsrfToken();
    signal?.throwIfAborted();
    const { url, headers, body } = build();
    const requestHeaders = {
      ...headers, 'X-OC-Call-ID': crypto.randomUUID(), 'X-CSRF-Token': token,
      ...(key ? { 'Idempotency-Key': key } : {})
    };
    const res = onUploadProgress && body instanceof FormData
      ? await upload(url, body, requestHeaders, onUploadProgress, signal)
      : await gatewayFetch(url, { method: 'POST', body, signal, headers: requestHeaders });
    await checkAccess(res);
    if (replay || res.status !== 403 || (await envelope(res)).error?.code !== 'invalid_origin') return res;
    // A slower 403 may refer to a token another caller has already replaced.
    await ensureCsrfToken(csrfToken === token);
  }
}

export async function apiResponse(url: string, body?: object): Promise<Response> {
  const res = body
    ? await post(() => ({ url, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
    : await gatewayFetch(url);
  await checkAccess(res);
  if (!res.ok) {
    const data = await envelope(res);
    const code = data.error?.code ?? 'api_error';
    throw new GatewayError(code, res.status, code, data.requestId, res.status === 429, retryAfterMs(res));
  }
  return res;
}

export async function apiJson<T>(url: string, body?: object): Promise<T> {
  const res = await apiResponse(url, body);
  return res.json();
}

// Unlike the speech queue, a video 202 is a receipt, not a reason to resubmit.
async function mediaPost<T>(url: string, payload: object, key: string, signal?: AbortSignal): Promise<T> {
  const res = await post(() => {
    if (payload instanceof FormData) return { url, body: payload };
    if (payload instanceof Blob) return { url, body: payload, headers: { 'Content-Type': payload.type } };
    return { url, body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } };
  }, signal, key);
  if (!res.ok) {
    const data = await envelope(res);
    const code = data.error?.code ?? data.errorCode ?? 'generation_failed';
    throw new GatewayError(code, res.status, code, res.headers.get('X-Request-ID') ?? data.requestId,
      res.status === 429, retryAfterMs(res));
  }
  return res.status === 204 ? {} as T : res.json();
}

export type VideoReceipt = {
  requestId: string;
  state: 'submitting' | 'outcome_unknown' | 'succeeded' | 'failed' | 'canceled';
  status?: string; phase?: string; progress?: number | null; errorCode?: string;
  billingState?: string; quotedUnits?: string; pollAfterMs?: number;
};
export type ImageResult = { b64_json: string; mime?: string; mime_type?: string };
type ImageResponse = { data: ImageResult[] };
export function requestPath(id: string) {
  if (!/^ocreq_[a-f0-9]{48}$/.test(id)) throw new GatewayError('invalid_request', 0, 'invalid_request');
  return `/v1/requests/${id}`;
}
export const generationGateway = {
  image: (payload: object, key: string) => mediaPost<ImageResponse>(
    payload instanceof FormData ? '/v1/images/edits' : '/v1/images/generations', payload, key),
  asset: (file: Blob, key: string) =>
    mediaPost<{ assetId: string; mime: string; size: number; expiresAt: string }>('/v1/video/assets', file, key),
  quote: (payload: object, key: string, signal?: AbortSignal) =>
    mediaPost<{ model: string; priceVersion: string; quotedUnits: string }>('/v1/video/quotes', payload, key, signal),
  video: (payload: object, key: string) => mediaPost<VideoReceipt>('/v1/video/jobs', payload, key),
  status: (id: string) => apiJson<VideoReceipt>(requestPath(id)),
  cancel: (id: string, key: string) => mediaPost<{ ok: boolean }>(`${requestPath(id)}/cancel`, {}, key),
  download: (id: string) => apiResponse(`${requestPath(id)}/result`)
};

// The free probe must never launch login, pause a paid request or retry a rate limit.
export async function probeAudioLanguage(wav: Blob, signal: AbortSignal) {
  if (!wav.size || wav.size > 320 * 1024) return;
  let token = csrfToken;
  if (!token) {
    const response = await gatewayFetch('/api/v1/auth/csrf', { signal });
    if (!response.ok) return;
    token = (await response.json()).csrfToken;
    if (typeof token !== 'string' || !token) return;
  }
  signal.throwIfAborted();
  const body = new FormData();
  body.set('file', wav, 'probe.wav');
  const res = await gatewayFetch('/api/v1/models/language-probe', {
    method: 'POST', body, signal, headers: { 'X-CSRF-Token': token }
  });
  if (!res.ok) return;
  const { language } = await res.json();
  return typeof language === 'string' ? language.trim() || undefined : undefined;
}

export async function sha256Hex(value: string | ArrayBuffer) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

export function wait(ms: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

export async function validateWav(blob: Blob) {
  if (!blob.type.toLowerCase().includes('audio/wav') || blob.size <= 44 ||
      await blob.slice(0, 4).text() !== 'RIFF' || await blob.slice(8, 12).text() !== 'WAVE') {
    throw new GatewayError('invalid_wav', 200, 'invalid_wav');
  }
}

export async function idempotentCall<T>(options: IdempotentCallOptions<T>): Promise<T> {
  const { accountId, operation, canonicalPayload, signal, maxAttempts = 3 } = options;
  const hash = (await sha256Hex(`${accountId}:${canonicalPayload}`)).slice(0, 24);
  const prefix = `web:${operation.replace('/', '_')}:${hash}:a`;
  let attempt = 1;
  let reservations = 1;
  let polls = 0;
  let throttles = 0;
  let retriedUnknown = false;
  let recoveries = 0;
  const retry = (cause: GatewayError, index: number) => options.beforeRetry
    ? options.beforeRetry(cause) : wait(cause.status === 429 ? throttleDelay(cause, index) : backoff(index), signal);
  for (;;) {
    const res = await post(options.buildRequest, signal, prefix + attempt, options.onUploadProgress);
    const type = res.headers.get('content-type')?.toLowerCase() ?? '';
    const data = res.status !== 200 || type.includes('json') ? await envelope(res) : {};
    const code = data.error?.code ?? data.errorCode ?? 'gateway_error';
    const requestId = res.headers.get('X-Request-ID')?.trim();
    const error = (retryable = false) => new GatewayError(
      code, res.status, code, requestId || data.requestId, retryable, retryAfterMs(res)
    );
    if (res.status === 202) {
      if (++polls > 10) throw new GatewayError('poll_timeout', 202, 'poll_timeout', data.requestId, true);
      await wait(1500, signal);
      continue;
    }
    const failed = data.state === 'failed' || data.billingState === 'released';
    if (res.status === 200 && !failed) {
      if (operation === 'audio/speech') await validateWav(await res.clone().blob());
      try {
        return await options.parseResponse(res);
      } catch (cause) {
        signal?.throwIfAborted();
        if (!(cause instanceof StreamInterruptedError || (type.includes('text/event-stream') && cause instanceof TypeError))
          || recoveries >= 2) throw cause;
        await retry(new StreamInterruptedError(requestId), ++recoveries);
        continue;
      }
    }

    // Only an upstream rejection or a recorded request can release a 429 reservation.
    const upstream = res.status === 429 && code !== 'browser_concurrency_limited' &&
      (code === 'upstream_rejected' || !!requestId);
    if (res.status === 429) {
      if (upstream && recoveries) throw error();
      if (++throttles >= maxThrottleAttempts) throw error(true);
      await retry(error(true), throttles);
      if (upstream) {
        attempt++;
        polls = 0;
      }
      continue;
    }
    // Once the stream started, a new reservation could bill the same request twice.
    if (recoveries) throw error();
    if (res.status === 503 && code === 'request_outcome_unknown') {
      if (retriedUnknown) throw error();
      retriedUnknown = true;
    } else if (!failed && !(res.status === 409 && code === 'request_already_finished') &&
               !(res.status === 410 && code === 'result_expired')) {
      throw error();
    }
    if (reservations >= maxAttempts) throw error(true);
    await retry(error(true), reservations++);
    attempt++;
    polls = 0;
  }
}

function backoff(attempt: number) {
  return 800 * 2 ** (attempt - 1) + Math.random() * 300;
}

export interface ModelOptions {
  accountId: string;
  temperature?: number;
  logicalKey?: string;
  signal?: AbortSignal;
  beforeRetry?: (error: GatewayError) => Promise<void>;
}

class StreamInterruptedError extends GatewayError {
  constructor(requestId?: string) {
    super('stream_interrupted', 200, 'stream_interrupted', requestId, true);
  }
}

type ChatFrame = Envelope & {
  choices?: { delta?: { content?: string }; message?: { content?: string }; finish_reason?: string }[];
};

export async function parseChatSseResponse(res: Response, requestId?: string, signal?: AbortSignal) {
  let content = '', finishReason = '';
  function consume(frame: ChatFrame, streaming: boolean) {
    if (frame?.error) {
      const code = frame.error.code || 'gateway_error';
      throw new GatewayError(code, res.status, code, requestId || frame.requestId);
    }
    const choice = frame?.choices?.[0];
    const text = streaming ? choice?.delta?.content : choice?.message?.content;
    if (typeof text === 'string') content += text;
    if (choice?.finish_reason) finishReason = choice.finish_reason;
  }
  signal?.throwIfAborted();
  if (res.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    consume(await res.json(), false);
  } else {
    const reader = res.body?.getReader();
    if (!reader) throw new StreamInterruptedError(requestId);
    const decoder = new TextDecoder();
    let buffer = '', bytes = 0;
    const cancel = () => { void reader.cancel().catch(() => undefined); };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      frames: for (;;) {
        const timer = setTimeout(cancel, 60_000);
        const chunk = await reader.read().finally(() => clearTimeout(timer));
        signal?.throwIfAborted();
        if (chunk.done) throw new StreamInterruptedError(requestId);
        bytes += chunk.value.byteLength;
        if (bytes > 16 * 1024 * 1024) throw new GatewayError('stream_too_large', 200, 'stream_too_large', requestId);
        buffer += decoder.decode(chunk.value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart()).join('\n').trim();
          if (!data) continue;
          if (data === '[DONE]') break frames;
          consume(JSON.parse(data), true);
        }
      }
    } finally {
      signal?.removeEventListener('abort', cancel);
      cancel();
      reader.releaseLock();
    }
  }
  if (finishReason === 'length') {
    throw new GatewayError('llm_translation_truncated', 200, 'llm_translation_truncated', requestId);
  }
  if (!content.trim() || (finishReason && finishReason !== 'stop')) {
    throw new GatewayError('llm_translation_empty_response', 200, 'llm_translation_empty_response', requestId);
  }
  return JSON.parse(content) as unknown;
}

export async function chatJson(
  options: ModelOptions, system: string, input: object | string, maxTokens: number
): Promise<unknown> {
  const body = JSON.stringify({
    model: 'deepseek-v4.1-flash', max_tokens: Math.min(4096, Math.max(1, Math.floor(maxTokens) || 4096)), response_format: { type: 'json_object' },
    temperature: options.temperature ?? 0.2, reasoning_effort: 'none', stream: true,
    messages: [{ role: 'system', content: system }, { role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) }]
  });
  return idempotentCall({
    accountId: options.accountId, signal: options.signal, operation: 'chat/completions', beforeRetry: options.beforeRetry,
    canonicalPayload: options.logicalKey ? `${options.logicalKey}:${body}` : body,
    buildRequest: () => ({ url: '/v1/chat/completions', body, headers: { 'Content-Type': 'application/json' } }),
    parseResponse: res => parseChatSseResponse(res, res.headers.get('X-Request-ID') ?? undefined, options.signal)
  });
}
