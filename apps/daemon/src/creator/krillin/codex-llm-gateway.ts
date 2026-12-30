import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import type { LocalCodexModelConfiguration } from '../../codex/local-provider.js';
import { createOfficialFetch } from '../../gateway/official-fetch.js';
import { completeLocalApiRequest, LocalApiCompletionError, type TextChatCompletion } from './local-api-completion.js';
import {
  createCodexAppServerHost,
  type CodexAppServerHost,
  type CodexAppServerHostInput
} from '../../codex/app-server-host-2026-07-28.js';

export const KRILLIN_LLM_ROUTE_PREFIX = '/internal/krillin-llm';

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type HostSlot = { host?: CodexAppServerHost; busy: boolean; configurationVersion?: string };

const HOST_POOL_SIZE = 2;
const MAX_QUEUED_REQUESTS = 32;
const SSE_HEARTBEAT_MS = 10_000;
const FAST_RETRY_MAX_ELAPSED_MS = 25_000;

export function createKrillinCodexLlmGateway(input: {
  codexBin: string;
  codexHome: string;
  cwd: string;
  createHost?: typeof createCodexAppServerHost;
  readConfiguration?(): { codexHome: string; version: string };
  readLocalConfiguration?(): Promise<LocalCodexModelConfiguration>;
  readProxy?(): Promise<string>;
  fetcher?: typeof fetch;
  now?(): number;
}) {
  const token = `ocllm_${randomBytes(32).toString('base64url')}`;
  const slots: HostSlot[] = Array.from({ length: HOST_POOL_SIZE }, () => ({ busy: false }));
  const fetcher = input.fetcher ?? createOfficialFetch({ readProxy: input.readProxy });
  const now = input.now ?? (() => Date.now());
  const apiRequests = new Set<AbortController>();
  const waiters: Array<{
    resolve(slot: HostSlot): void;
    reject(error: Error): void;
    cleanup?(): void;
  }> = [];
  let closing = false;

  return {
    config(baseUrl: string) {
      return {
        baseUrl: `${baseUrl}${KRILLIN_LLM_ROUTE_PREFIX}/v1`,
        apiKey: token,
        model: 'codex'
      };
    },
    async register(server: FastifyInstance): Promise<void> {
      server.post(`${KRILLIN_LLM_ROUTE_PREFIX}/v1/chat/completions`, async (request, reply) => {
        if (!authorized(request, token)) {
          return reply.code(401).send({ error: { message: 'Invalid Krillin LLM token' } });
        }
        if (closing) return reply.code(503).send({ error: { message: 'Local text service is closing' } });
        const body = readBody(request.body, reply);
        if (body === undefined) return;
        const messages = readMessages(body.messages, reply);
        if (messages === undefined) return;
        const completionId = `chatcmpl-${randomBytes(12).toString('hex')}`;
        const stream = body.stream === true;
        const controller = new AbortController();
        apiRequests.add(controller);
        const disconnected = () => { if (!reply.raw.writableFinished) controller.abort(); };
        reply.raw.once('close', disconnected);
        const completeRequest = async (): Promise<TextChatCompletion> => {
          const local = await input.readLocalConfiguration?.();
          if (local?.authentication === 'api_key') {
            const apiBody: Record<string, unknown> = { ...body, messages };
            // Krillin defaults to none. The user-selected policy for local
            // Responses subtitle translation is low; ordinary text requests and
            // the Agent's Codex configuration keep their own reasoning settings.
            if (local.wireApi === 'responses' && body.reasoning_effort === 'none'
              && messages.some(message => message.role === 'system'
                && message.content === 'You are an assistant that helps with subtitle translation.')) {
              apiBody.reasoning_effort = 'low';
            }
            return completeLocalApiRequest({ local, body: apiBody, fetcher,
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]) });
          }
          return chatCompletion(completionId, await runCompletion(messages, readJsonMode(body.response_format), controller.signal));
        };
        const finish = () => {
          apiRequests.delete(controller);
          reply.raw.removeListener('close', disconnected);
        };
        if (stream) {
          reply.hijack();
          reply.raw.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
            'x-accel-buffering': 'no'
          });
          reply.raw.write(': connected\n\n');
          const heartbeat = setInterval(() => {
            if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.write(': keep-alive\n\n');
          }, SSE_HEARTBEAT_MS);
          heartbeat.unref();
          try {
            const completion = await completeRequest();
            clearInterval(heartbeat);
            writeSseCompletion(reply, completion, record(body.stream_options)?.include_usage === true);
          } catch (error) {
            clearInterval(heartbeat);
            if (!reply.raw.destroyed && !reply.raw.writableEnded) {
              writeSse(reply, {
                error: {
                  message: toError(error).message,
                  type: 'upstream_error',
                  code: error instanceof LocalApiCompletionError ? error.code : 'codex_completion_failed',
                  status: error instanceof LocalApiCompletionError ? error.status : 502
                }
              });
              reply.raw.end();
            }
          } finally {
            clearInterval(heartbeat);
            finish();
          }
          return;
        }
        try {
          return await completeRequest();
        } catch (error) {
          return reply.code(error instanceof LocalApiCompletionError ? error.status : 502).send({
            error: {
              message: toError(error).message,
              type: 'upstream_error',
              code: error instanceof LocalApiCompletionError ? error.code : 'codex_completion_failed'
            }
          });
        } finally { finish(); }
      });
    },
    async close(): Promise<void> {
      closing = true;
      for (const controller of apiRequests) controller.abort();
      for (const waiter of waiters.splice(0)) {
        waiter.cleanup?.();
        waiter.reject(new Error('Krillin Codex LLM gateway is closing'));
      }
      await Promise.all(slots.map(async slot => {
        await slot.host?.close('krillin-llm-gateway-closed').catch(() => undefined);
        slot.host = undefined;
      }));
    }
  };

  async function runCompletion(messages: ChatMessage[], jsonMode: boolean, signal?: AbortSignal): Promise<string> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw createAbortError();
      const startedAt = now();
      const slot = await acquireSlot(signal);
      try {
        const configuration = input.readConfiguration?.();
        if (slot.host === undefined || !slot.host.isReusable()
          || slot.configurationVersion !== configuration?.version) {
          await slot.host?.close('krillin-llm-host-replaced').catch(() => undefined);
          slot.host = (input.createHost ?? createCodexAppServerHost)({
            codexBin: input.codexBin,
            codexHome: configuration?.codexHome ?? input.codexHome,
            cwd: resolve(input.cwd),
            profile: 'default',
            builtInTools: {
              shell: false,
              fileRead: false,
              fileWrite: false,
              applyPatch: false,
              webSearch: false
            }
          });
          await slot.host.started;
          slot.configurationVersion = configuration?.version;
        }
        return await complete({ host: slot.host, cwd: input.cwd, messages, jsonMode, signal });
      } catch (error) {
        // Unconditionally tear down the host on any completion error so degraded processes are never reused.
        await slot.host?.close('krillin-llm-host-failed').catch(() => undefined);
        slot.host = undefined;
        const elapsedMs = now() - startedAt;
        const canRetry = attempt === 0
          && !closing
          && !signal?.aborted
          && !isAbortError(error)
          && !isNonRetryableClientError(error)
          && elapsedMs < FAST_RETRY_MAX_ELAPSED_MS;
        if (!canRetry) throw error;
      } finally {
        releaseSlot(slot);
      }
    }
    throw new Error('Codex LLM completion exhausted retry budget');
  }

  function acquireSlot(signal?: AbortSignal): Promise<HostSlot> {
    if (closing) return Promise.reject(new Error('Krillin Codex LLM gateway is closing'));
    if (signal?.aborted) return Promise.reject(createAbortError());
    const slot = slots.find(candidate => !candidate.busy);
    if (slot !== undefined) {
      slot.busy = true;
      return Promise.resolve(slot);
    }
    if (waiters.length >= MAX_QUEUED_REQUESTS) {
      return Promise.reject(new Error('Krillin Codex LLM request queue is full'));
    }
    return new Promise((resolveWaiter, reject) => {
      const waiter: {
        resolve(slot: HostSlot): void;
        reject(error: Error): void;
        cleanup?(): void;
      } = { resolve: resolveWaiter, reject };
      if (signal) {
        const onAbort = () => {
          const index = waiters.indexOf(waiter);
          if (index !== -1) waiters.splice(index, 1);
          reject(createAbortError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
        waiter.cleanup = () => signal.removeEventListener('abort', onAbort);
      }
      waiters.push(waiter);
    });
  }

  function releaseSlot(slot: HostSlot): void {
    const waiter = waiters.shift();
    if (waiter !== undefined && !closing) {
      waiter.cleanup?.();
      waiter.resolve(slot);
      return;
    }
    slot.busy = false;
  }
}

async function complete(input: {
  host: CodexAppServerHost;
  cwd: string;
  messages: ChatMessage[];
  jsonMode: boolean;
  signal?: AbortSignal;
}): Promise<string> {
  if (input.signal?.aborted) throw createAbortError();
  const messages = new Map<string, string>();
  const process = input.host.run({
    cwd: resolve(input.cwd),
    sandbox: 'read-only',
    prompt: conversationPrompt(input.messages),
    developerInstructions: input.jsonMode
      ? 'Return exactly one valid JSON value. Do not use Markdown fences or commentary. Do not call tools.'
      : 'Answer the conversation directly. Do not call tools.',
    timeoutMs: 2 * 60_000,
    inactivityTimeoutMs: 90_000,
    onNotification(notification) {
      recordAgentMessage(messages, notification);
    }
  });
  const onAbort = () => process.cancel();
  input.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const result = await process.result;
    if (input.signal?.aborted) throw createAbortError();
    const content = [...messages.values()].at(-1)?.trim() ?? '';
    if (result.turnStatus !== 'completed') {
      throw new Error(`Codex LLM completion ended with status ${result.turnStatus}`);
    }
    if (content === '') throw new Error('Codex LLM completion returned an empty response');
    return content;
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
  }
}

function createAbortError(): Error {
  const error = new Error('Codex LLM request aborted');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || /abort|cancel/i.test(error.message));
}

function isNonRetryableClientError(error: unknown): boolean {
  if (error instanceof LocalApiCompletionError) {
    return error.status >= 400 && error.status < 500;
  }
  const message = toError(error).message;
  return /\b4(?:00|01|03|04|22)\b|unauthorized|forbidden|invalid.?api.?key|bad request/i.test(message);
}

function chatCompletion(id: string, content: string): TextChatCompletion {
  return {
    id,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'codex',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
  };
}

function writeSseCompletion(reply: FastifyReply, completion: TextChatCompletion, includeUsage: boolean): void {
  if (reply.raw.destroyed || reply.raw.writableEnded) return;
  const { id, created, model } = completion;
  const choice = completion.choices[0]!;
  const chunk = (delta: Record<string, string>, finishReason: string | null) => ({
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }]
  });
  writeSse(reply, chunk({ role: 'assistant' }, null));
  writeSse(reply, chunk({ content: choice.message.content }, null));
  writeSse(reply, chunk({}, choice.finish_reason));
  if (includeUsage) writeSse(reply, { id, object: 'chat.completion.chunk', created, model, choices: [], usage: completion.usage });
  reply.raw.end('data: [DONE]\n\n');
}

function writeSse(reply: FastifyReply, value: unknown): void {
  reply.raw.write(`data: ${JSON.stringify(value)}\n\n`);
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function conversationPrompt(messages: ChatMessage[]): string {
  return messages.map(message => `${message.role.toUpperCase()}:\n${message.content}`).join('\n\n');
}

function recordAgentMessage(messages: Map<string, string>, notification: Record<string, unknown>): void {
  const params = record(notification.params);
  const item = record(params?.item);
  const id = typeof params?.itemId === 'string'
    ? params.itemId
    : typeof item?.id === 'string' ? item.id : undefined;
  if (id === undefined) return;
  if (item?.type === 'agentMessage' && typeof item.text === 'string') {
    messages.set(id, item.text);
  } else if (notification.method === 'item/agentMessage/delta' && typeof params?.delta === 'string') {
    messages.set(id, (messages.get(id) ?? '') + params.delta);
  }
}

function authorized(request: FastifyRequest, token: string): boolean {
  const value = request.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
  const left = Buffer.from(value);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

function readBody(value: unknown, reply: FastifyReply): Record<string, unknown> | undefined {
  const body = record(value);
  if (body !== undefined) return body;
  void reply.code(400).send({ error: { message: 'Request body must be an object' } });
  return undefined;
}

function readMessages(value: unknown, reply: FastifyReply): ChatMessage[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    void reply.code(400).send({ error: { message: 'messages must be a non-empty array' } });
    return undefined;
  }
  const messages = value.flatMap(candidate => {
    const message = record(candidate);
    return (message?.role === 'system' || message?.role === 'user' || message?.role === 'assistant')
      && typeof message.content === 'string'
      ? [{ role: message.role, content: message.content } satisfies ChatMessage]
      : [];
  });
  if (messages.length !== value.length) {
    void reply.code(400).send({ error: { message: 'messages contain an unsupported value' } });
    return undefined;
  }
  return messages;
}

function readJsonMode(value: unknown): boolean {
  return record(value)?.type === 'json_object';
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
