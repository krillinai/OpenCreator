import {
  gatewayModelIdMatches,
  type CreatorServicesConfig,
  type PublicErrorFacts
} from '@opencreator/protocol';
import { gatewayCreatorBinding } from '../gateway/creator-service-source.js';
import {
  creatorServiceFailureFacts,
  fetchCreatorService,
  isRecord,
  openAiCompatibleEndpoint
} from './upstream-fetch.js';

const DEFAULT_CHUNK_IDLE_TIMEOUT_MS = 60_000;
const MAX_ERROR_BODY_BYTES = 64 * 1024;

const DEEPSEEK_V4_MODEL_PATTERN = /^deepseek-(?:v4(?:[.-]1)?-flash|flash|v4-pro)(?:$|[-._][a-z0-9._-]+$)/;
const HYBRID_REASONING_PATTERNS = [
  /^glm-(?:4[.-]5|5)(?:$|[-._a-z])/,
  /^(?:qwen-?3|qwq)(?:$|[-._])/,
  /^gemini-(?:2[.-]5|3)(?:$|[-._])/,
  /^gpt-5(?:$|[-._])/
];
const UNSUPPORTED_PARAM_PATTERN = /unknown|invalid|unsupported|unrecognized|not\s+support|not\s+allowed|not\s+permitted|does\s+not\s+support|unexpected|extra\s+input|disallowed|cannot\s+be\s+used|not\s+valid|rejected/i;

export class TextChatCompletionError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly publicFacts: PublicErrorFacts,
    readonly upstreamCode?: string
  ) {
    super(message);
    this.name = 'TextChatCompletionError';
  }
}

export type TextChatCompletionResult = {
  content: string;
  finishReason: string | null;
};

export function disablesReasoningForModel(...modelNames: Array<string | undefined>): boolean {
  for (const rawName of modelNames) {
    if (!rawName) continue;
    const normalized = rawName.trim().toLowerCase();
    if (!normalized) continue;
    const slashIndex = normalized.lastIndexOf('/');
    const base = slashIndex >= 0 ? normalized.slice(slashIndex + 1) : normalized;
    if (!base) continue;
    if (DEEPSEEK_V4_MODEL_PATTERN.test(base)) return true;
    if (HYBRID_REASONING_PATTERNS.some(pattern => pattern.test(base))) return true;
  }
  return false;
}

export function resolveTextModelNames(
  config: CreatorServicesConfig,
  model = config.llm.model
): string[] {
  const names: string[] = [];
  if (model.trim()) names.push(model);
  const binding = gatewayCreatorBinding(config);
  const match = binding?.catalog?.find(
    candidate => candidate.modality === 'text' && gatewayModelIdMatches(candidate.id, model)
  );
  if (match?.name?.trim()) names.push(match.name);
  return names;
}

export function isUnsupportedReasoningParamError(
  status: number,
  payload: unknown,
  rawText?: string
): boolean {
  if (status !== 400) return false;
  const root = isRecord(payload) ? payload : undefined;
  const detail = isRecord(root?.error) ? root.error : root;
  const param = typeof detail?.param === 'string' ? detail.param.trim().toLowerCase() : '';
  if (param && (param.includes('reasoning') || param.includes('thinking'))) {
    return true;
  }
  const parts = [
    typeof detail?.code === 'string' ? detail.code : '',
    typeof detail?.message === 'string' ? detail.message : '',
    typeof root?.message === 'string' ? root.message : '',
    rawText ?? ''
  ].filter(Boolean).join(' ').toLowerCase();
  if (!parts) return false;
  const mentionsReasoning = parts.includes('reasoning_effort')
    || parts.includes('reasoning')
    || parts.includes('thinking');
  return mentionsReasoning && UNSUPPORTED_PARAM_PATTERN.test(parts);
}

export async function requestTextChatCompletion(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  modelNames?: Array<string | undefined>;
  messages: Array<{ role: string; content: string }>;
  responseFormat?: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
  headers?: Record<string, string>;
  proxy?: string;
  signal: AbortSignal;
  maxResponseBytes: number;
  chunkIdleTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  errorLabel: string;
  provider?: string;
}): Promise<TextChatCompletionResult> {
  const provider = input.provider ?? 'llm';
  const endpoint = openAiCompatibleEndpoint(input.baseUrl, 'chat/completions');
  const shouldDisableReasoning = disablesReasoningForModel(input.model, ...(input.modelNames ?? []));
  const idleTimeoutMs = input.chunkIdleTimeoutMs ?? DEFAULT_CHUNK_IDLE_TIMEOUT_MS;

  const attempt = async (includeReasoningEffort: boolean, isRetry: boolean): Promise<TextChatCompletionResult> => {
    const requestHeaders: Record<string, string> = {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      ...(input.headers ?? {})
    };
    if (isRetry) {
      const idempotencyKeyName = Object.keys(requestHeaders).find(
        key => key.toLowerCase() === 'idempotency-key'
      );
      if (idempotencyKeyName && requestHeaders[idempotencyKeyName]) {
        requestHeaders[idempotencyKeyName] = `${requestHeaders[idempotencyKeyName]}:no-reasoning`;
      }
    }
    const requestBody: Record<string, unknown> = {
      model: input.model,
      stream: true,
      ...(input.responseFormat ? { response_format: input.responseFormat } : {}),
      ...(input.maxTokens !== undefined ? { max_tokens: input.maxTokens } : {}),
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(includeReasoningEffort ? { reasoning_effort: 'none' } : {}),
      messages: input.messages
    };

    const response = await fetchCreatorService({
      endpoint,
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(requestBody),
      proxy: input.proxy,
      signal: input.signal,
      maxResponseBytes: input.maxResponseBytes,
      fetchImpl: input.fetchImpl
    });

    const requestId = response.headers.get('x-request-id')
      ?? response.headers.get('x-tt-logid')
      ?? undefined;

    if (!response.ok) {
      const errorText = await readBoundedText(response, MAX_ERROR_BODY_BYTES);
      const parsedError = tryParseJson(errorText);
      if (includeReasoningEffort && !isRetry && isUnsupportedReasoningParamError(response.status, parsedError, errorText)) {
        return await attempt(false, true);
      }
      throw buildChatCompletionError(input.errorLabel, provider, response.status, parsedError, requestId);
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('text/event-stream')) {
      try {
        return await readSseResponse(response, input.maxResponseBytes, idleTimeoutMs, input.signal, input.errorLabel, provider, requestId);
      } catch (error) {
        if (
          includeReasoningEffort
          && !isRetry
          && error instanceof StreamRetryableReasoningError
        ) {
          return await attempt(false, true);
        }
        throw error;
      }
    }

    const rawText = await readBoundedText(response, input.maxResponseBytes);
    const trimmed = rawText.trimStart();
    if (trimmed.startsWith('data:') || trimmed.startsWith(':')) {
      try {
        return parseSseBuffer(rawText, input.errorLabel, provider, requestId);
      } catch (error) {
        if (includeReasoningEffort && !isRetry && error instanceof StreamRetryableReasoningError) {
          return await attempt(false, true);
        }
        throw error;
      }
    }

    const payload = JSON.parse(rawText) as unknown;
    if (isRecord(payload) && isRecord(payload.error)) {
      const status = typeof payload.error.status === 'number' ? payload.error.status : 502;
      if (includeReasoningEffort && !isRetry && isUnsupportedReasoningParamError(status, payload, rawText)) {
        return await attempt(false, true);
      }
      throw buildChatCompletionError(input.errorLabel, provider, status, payload, requestId);
    }
    return extractJsonCompletion(payload);
  };

  return await attempt(shouldDisableReasoning, false);
}

class StreamRetryableReasoningError extends Error {
  constructor() {
    super('Upstream rejected reasoning_effort in SSE stream');
  }
}

function buildChatCompletionError(
  label: string,
  provider: string,
  httpStatus: number,
  payload: unknown,
  requestId?: string
): TextChatCompletionError {
  const publicFacts = creatorServiceFailureFacts(payload, provider, {
    httpStatus,
    requestId
  });
  const message = `${label} provider rejected the request with status ${httpStatus}`
    + (publicFacts.upstreamCode === undefined ? '' : ` (${publicFacts.upstreamCode})`)
    + (publicFacts.upstreamMessage === undefined ? '' : `: ${publicFacts.upstreamMessage}`);
  return new TextChatCompletionError(httpStatus, message, publicFacts, publicFacts.upstreamCode);
}

function extractContentValue(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw.map(part => {
      const entry = isRecord(part) ? part : undefined;
      return typeof entry?.text === 'string' ? entry.text : '';
    }).join('');
  }
  return '';
}

function extractJsonCompletion(payload: unknown): TextChatCompletionResult {
  const root = isRecord(payload) ? payload : undefined;
  const choices = Array.isArray(root?.choices) ? root.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : undefined;
  const message = isRecord(first?.message) ? first.message : undefined;
  const content = extractContentValue(message?.content);
  const finishReason = typeof first?.finish_reason === 'string' ? first.finish_reason : null;
  return { content, finishReason };
}

async function readSseResponse(
  response: Response,
  maxResponseBytes: number,
  idleTimeoutMs: number,
  signal: AbortSignal,
  errorLabel: string,
  provider: string,
  requestId?: string
): Promise<TextChatCompletionResult> {
  if (!response.body) return { content: '', finishReason: null };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let totalBytes = 0;
  let content = '';
  let finishReason: string | null = null;

  const processLine = (rawLine: string): boolean => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith(':')) return false;
    if (!trimmed.startsWith('data:')) return false;
    const data = trimmed.slice(5).trim();
    if (!data) return false;
    if (data === '[DONE]') return true;
    const parsed = JSON.parse(data) as unknown;
    if (isRecord(parsed) && isRecord(parsed.error)) {
      const status = typeof parsed.error.status === 'number' ? parsed.error.status : 502;
      if (isUnsupportedReasoningParamError(status, parsed)) {
        throw new StreamRetryableReasoningError();
      }
      throw buildChatCompletionError(errorLabel, provider, status, parsed, requestId);
    }
    if (isRecord(parsed) && Array.isArray(parsed.choices) && parsed.choices.length > 0) {
      const first = isRecord(parsed.choices[0]) ? parsed.choices[0] : undefined;
      const delta = isRecord(first?.delta) ? first.delta : undefined;
      if (delta?.content !== undefined) {
        content += extractContentValue(delta.content);
      }
      if (typeof first?.finish_reason === 'string' && first.finish_reason) {
        finishReason = first.finish_reason;
      }
    }
    return false;
  };

  try {
    for (;;) {
      const next = await readChunkWithIdleTimeout(reader, idleTimeoutMs, signal);
      if (next.value) {
        totalBytes += next.value.byteLength;
        if (totalBytes > maxResponseBytes) {
          throw new Error('Creator service response is too large');
        }
      }
      buffer += decoder.decode(next.value, { stream: !next.done });
      buffer = buffer.replace(/\r\n/g, '\n');
      let newlineIndex: number;
      let done = false;
      while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        if (processLine(line)) {
          done = true;
          break;
        }
      }
      if (done) break;
      if (next.done) {
        if (buffer.trim()) processLine(buffer);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return { content, finishReason };
}

function parseSseBuffer(
  rawText: string,
  errorLabel: string,
  provider: string,
  requestId?: string
): TextChatCompletionResult {
  let content = '';
  let finishReason: string | null = null;
  for (const line of rawText.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (!data) continue;
    if (data === '[DONE]') break;
    const parsed = JSON.parse(data) as unknown;
    if (isRecord(parsed) && isRecord(parsed.error)) {
      const status = typeof parsed.error.status === 'number' ? parsed.error.status : 502;
      if (isUnsupportedReasoningParamError(status, parsed)) {
        throw new StreamRetryableReasoningError();
      }
      throw buildChatCompletionError(errorLabel, provider, status, parsed, requestId);
    }
    if (isRecord(parsed) && Array.isArray(parsed.choices) && parsed.choices.length > 0) {
      const first = isRecord(parsed.choices[0]) ? parsed.choices[0] : undefined;
      const delta = isRecord(first?.delta) ? first.delta : undefined;
      if (delta?.content !== undefined) {
        content += extractContentValue(delta.content);
      }
      if (typeof first?.finish_reason === 'string' && first.finish_reason) {
        finishReason = first.finish_reason;
      }
    }
  }
  return { content, finishReason };
}

async function readChunkWithIdleTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleTimeoutMs: number,
  signal: AbortSignal
): Promise<ReadableStreamReadResult<Uint8Array>> {
  signal.throwIfAborted();
  if (!(idleTimeoutMs > 0)) return await reader.read();

  return await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      void reader.cancel(signal.reason).catch(() => undefined);
      reject(signal.reason instanceof Error ? signal.reason : new Error('Request aborted'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      const timeoutError = Object.assign(new Error('LLM stream chunk idle timeout'), {
        name: 'TimeoutError',
        code: 'ETIMEDOUT'
      });
      void reader.cancel(timeoutError).catch(() => undefined);
      reject(timeoutError);
    }, idleTimeoutMs);
    timer.unref();
    signal.addEventListener('abort', onAbort, { once: true });

    reader.read().then(
      value => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      error => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      }
    );
  });
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.value) {
        size += next.value.byteLength;
        if (size > maxBytes) {
          throw new Error('Creator service response is too large');
        }
      }
      text += decoder.decode(next.value, { stream: !next.done });
      if (next.done) return text;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function tryParseJson(text: string): unknown {
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
