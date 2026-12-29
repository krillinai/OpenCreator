export class GatewayError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly requestId?: string,
    public readonly retryable = false
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

export interface IdempotentCallOptions<T> {
  accountId: string;
  operation: 'audio/transcriptions' | 'chat/completions' | 'audio/speech';
  canonicalPayload: string;
  buildRequest: () => { url: string; body: BodyInit; headers?: Record<string, string> };
  parseResponse: (res: Response) => Promise<T>;
  maxAttempts?: number;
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

function gatewayFetch(path: string, init: RequestInit = {}) {
  if (!/^\/(?:api\/)?v1\//.test(path)) throw new GatewayError('invalid_path', 0, 'invalid_path');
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

async function post(build: IdempotentCallOptions<unknown>['buildRequest'], signal?: AbortSignal, key?: string) {
  for (let replay = 0; ; replay++) {
    signal?.throwIfAborted();
    const token = await ensureCsrfToken();
    const { url, headers, body } = build();
    const res = await gatewayFetch(url, {
      method: 'POST', body, signal,
      headers: {
        ...headers, 'X-OC-Call-ID': crypto.randomUUID(), 'X-CSRF-Token': token,
        ...(key ? { 'Idempotency-Key': key } : {})
      }
    });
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
    throw new GatewayError(code, res.status, code, data.requestId, res.status === 429);
  }
  return res;
}

export async function apiJson<T>(url: string, body?: object): Promise<T> {
  const res = await apiResponse(url, body);
  return res.json();
}

export async function sha256Hex(value: string | ArrayBuffer) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

function wait(ms: number, signal?: AbortSignal) {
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
  let polls = 0;
  let throttles = 0;
  let retriedUnknown = false;
  for (;;) {
    const res = await post(options.buildRequest, signal, prefix + attempt);
    const type = res.headers.get('content-type')?.toLowerCase() ?? '';
    const data = res.status !== 200 || type.includes('json') ? await envelope(res) : {};
    const code = data.error?.code ?? data.errorCode ?? 'gateway_error';
    const requestId = res.headers.get('X-Request-ID')?.trim();
    const error = (retryable = false) => new GatewayError(
      code, res.status, code, requestId || data.requestId, retryable
    );
    if (res.status === 202) {
      if (++polls > 10) throw new GatewayError('poll_timeout', 202, 'poll_timeout', data.requestId, true);
      await wait(1500, signal);
      continue;
    }
    const failed = data.state === 'failed' || data.billingState === 'released';
    if (res.status === 200 && !failed) {
      if (operation === 'audio/speech') await validateWav(await res.clone().blob());
      return options.parseResponse(res);
    }

    // Only an upstream rejection or a recorded request can release a 429 reservation.
    const upstream = res.status === 429 && code !== 'browser_concurrency_limited' &&
      (code === 'upstream_rejected' || !!requestId);
    if (res.status === 429 && !upstream) {
      if (++throttles >= maxAttempts) throw error(true);
      await wait(backoff(throttles), signal);
      continue;
    }
    if (res.status === 503 && code === 'request_outcome_unknown') {
      if (retriedUnknown) throw error();
      retriedUnknown = true;
    } else if (!upstream && !failed && !(res.status === 409 && code === 'request_already_finished') &&
               !(res.status === 410 && code === 'result_expired')) {
      throw error();
    }
    if (attempt >= maxAttempts) throw error(true);
    await wait(backoff(attempt), signal);
    attempt++;
    polls = throttles = 0;
  }
}

function backoff(attempt: number) {
  return 800 * 2 ** (attempt - 1) + Math.random() * 300;
}

export interface ModelOptions {
  accountId: string;
  signal?: AbortSignal;
}

export async function chatJson(
  options: ModelOptions, system: string, input: object, maxTokens: 512 | 2048 | 4096
): Promise<unknown> {
  const body = JSON.stringify({
    model: 'deepseek-v4.1-flash', max_tokens: maxTokens, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(input) }]
  });
  return idempotentCall({
    accountId: options.accountId, signal: options.signal, operation: 'chat/completions', canonicalPayload: body,
    buildRequest: () => ({ url: '/v1/chat/completions', body, headers: { 'Content-Type': 'application/json' } }),
    parseResponse: async res => {
      const choice = (await res.json()).choices?.[0];
      if (!choice || (choice.finish_reason && choice.finish_reason !== 'stop')) throw new SyntaxError('Incomplete JSON');
      return JSON.parse(choice.message?.content);
    }
  });
}
