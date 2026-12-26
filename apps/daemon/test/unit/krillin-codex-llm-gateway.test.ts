import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { createKrillinCodexLlmGateway } from '../../src/creator/krillin/codex-llm-gateway.js';

describe('Krillin Codex LLM gateway', () => {
  it('cancels in-flight HTTP requests on close and preserves upstream HTTP failures', async () => {
    const createHost = vi.fn();
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: 'unsupported_value', message: 'none is unsupported' } }, { status: 400 }))
      .mockImplementationOnce(async (_url, options) => new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('Request cancelled')), { once: true });
      }));
    const gateway = createKrillinCodexLlmGateway({ codexBin: '/fake/codex', codexHome: '/unused', cwd: '/unused', createHost, fetcher,
      readLocalConfiguration: async () => ({ authentication: 'api_key', wireApi: 'responses', provider: {
        baseUrl: 'https://local.example/v1', apiKey: 'provider-key', model: 'local-model' } }) });
    const server = Fastify();
    await gateway.register(server);
    const headers = { authorization: `Bearer ${gateway.config('http://localhost').apiKey}` };
    const request = { method: 'POST' as const, url: '/internal/krillin-llm/v1/chat/completions', headers,
      payload: { messages: [{ role: 'user', content: 'Hello' }], reasoning_effort: 'none' } };
    try {
      const rejected = await server.inject(request);
      expect(rejected.statusCode).toBe(400);
      expect(rejected.json()).toMatchObject({ error: { code: 'unsupported_value', message: 'none is unsupported' } });
      const pending = server.inject(request).then(response => response);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
      await gateway.close();
      expect(fetcher.mock.calls[1]![1]?.signal?.aborted).toBe(true);
      expect((await pending).statusCode).toBe(502);
      expect((await server.inject(request)).statusCode).toBe(503);
      expect(createHost).not.toHaveBeenCalled();
    } finally { await gateway.close(); await server.close(); }
  });

  it('runs API-key requests concurrently over HTTP without acquiring Codex process slots', async () => {
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const fetcher = vi.fn<typeof fetch>(async () => {
      await barrier;
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '你好' }] }] });
    });
    const createHost = vi.fn();
    const gateway = createKrillinCodexLlmGateway({ codexBin: '/fake/codex', codexHome: '/unused', cwd: '/unused', createHost, fetcher,
      readLocalConfiguration: async () => ({ authentication: 'api_key', wireApi: 'responses', provider: {
        baseUrl: 'https://local.example/v1', apiKey: 'provider-key', model: 'local-model' } }) });
    const server = Fastify();
    await gateway.register(server);
    const config = gateway.config('http://localhost');
    const requests = Array.from({ length: 3 }, () => server.inject({ method: 'POST', url: '/internal/krillin-llm/v1/chat/completions',
      headers: { authorization: `Bearer ${config.apiKey}` }, payload: { messages: [{ role: 'user', content: 'Hello' }], reasoning_effort: 'none' } }).then(response => response));
    try {
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
      release();
      expect((await Promise.all(requests)).map(response => response.statusCode)).toEqual([200, 200, 200]);
      expect(createHost).not.toHaveBeenCalled();
    } finally { release(); await gateway.close(); await server.close(); }
  });

  it('authenticates and converts a Codex final message to chat completions', async () => {
    const run = vi.fn((input: { onNotification?(value: Record<string, unknown>): void }) => {
      input.onNotification?.({
        method: 'item/completed',
        params: { item: { id: 'answer', type: 'agentMessage', text: '{"translation":"你好"}' } }
      });
      return {
        cancel() {},
        result: Promise.resolve({
          threadId: 'thread-1',
          turnId: 'turn-1',
          turnStatus: 'completed' as const,
          stderr: '',
          terminationReason: 'completed' as const,
          outputTruncation: {
            stderr: { truncated: false, droppedBytes: 0, droppedItems: 0 },
            frames: { truncated: false, droppedBytes: 0, droppedItems: 0 }
          }
        })
      };
    });
    const createHost = vi.fn(() => ({
      pid: 1,
      started: Promise.resolve(1),
      run,
      isReusable: () => true,
      close: vi.fn(async () => undefined)
    }));
    let configurationVersion = 'first';
    const gateway = createKrillinCodexLlmGateway({
      codexBin: '/bundled/codex',
      codexHome: '/isolated/codex-home',
      cwd: '/workspace',
      createHost,
      readConfiguration: () => ({ codexHome: '/following/local-home', version: configurationVersion })
    });
    const server = Fastify();
    await gateway.register(server);
    const config = gateway.config('http://127.0.0.1:1234');

    const unauthorized = await server.inject({
      method: 'POST',
      url: '/internal/krillin-llm/v1/chat/completions',
      payload: { messages: [{ role: 'user', content: 'translate' }] }
    });
    expect(unauthorized.statusCode).toBe(401);

    const response = await server.inject({
      method: 'POST',
      url: '/internal/krillin-llm/v1/chat/completions',
      headers: { authorization: `Bearer ${config.apiKey}` },
      payload: {
        model: 'codex',
        messages: [
          { role: 'system', content: 'Translate subtitles.' },
          { role: 'user', content: 'Hello' }
        ],
        response_format: { type: 'json_object' }
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      model: 'codex',
      choices: [{ message: { role: 'assistant', content: '{"translation":"你好"}' } }]
    });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringContaining('SYSTEM:\nTranslate subtitles.'),
      developerInstructions: expect.stringContaining('valid JSON')
    }));
    const origin = await server.listen({ port: 0, host: '127.0.0.1' });
    const streamed = await fetch(`${origin}/internal/krillin-llm/v1/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: 'codex',
        stream: true,
        messages: [{ role: 'user', content: 'Hello' }]
      })
    });
    const streamBody = await streamed.text();
    expect(streamed.status).toBe(200);
    expect(streamed.headers.get('content-type')).toContain('text/event-stream');
    expect(streamBody).toContain('"object":"chat.completion.chunk"');
    expect(streamBody).toContain('"content":"{\\"translation\\":\\"你好\\"}"');
    expect(streamBody).toContain('data: [DONE]');
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(createHost).toHaveBeenCalledWith(expect.objectContaining({ codexHome: '/following/local-home' }));
    configurationVersion = 'changed';
    expect((await server.inject({ method: 'POST', url: '/internal/krillin-llm/v1/chat/completions',
      headers: { authorization: `Bearer ${config.apiKey}` },
      payload: { messages: [{ role: 'user', content: 'New configuration' }] }
    })).statusCode).toBe(200);
    expect(createHost).toHaveBeenCalledTimes(2);
    expect(createHost.mock.results[0]!.value.close).toHaveBeenCalledOnce();
    await gateway.close();
    await server.close();
  });

  it('closes host unconditionally on error, retries at most once on fast failure (<25s), and skips retry on slow failure (>=25s)', async () => {
    let nowMs = 1_000;
    const closeFns: Array<ReturnType<typeof vi.fn>> = [];
    let attempt = 0;
    const createHost = vi.fn(() => {
      const close = vi.fn(async () => undefined);
      closeFns.push(close);
      return {
        pid: 100 + closeFns.length,
        started: Promise.resolve(100 + closeFns.length),
        isReusable: () => true,
        close,
        run(turn: { onNotification?: (n: Record<string, unknown>) => void }) {
          attempt += 1;
          const current = attempt;
          return {
            cancel: vi.fn(),
            result: (async () => {
              if (current === 1) {
                nowMs += 3_000; // fast failure (<25s) -> should close host and retry once
                return {
                  threadId: 't1',
                  turnId: 'turn1',
                  turnStatus: 'failed' as const,
                  stderr: 'transient disconnect',
                  terminationReason: 'completed' as const,
                  outputTruncation: { stderr: { truncated: false, droppedBytes: 0 }, frames: { truncated: false, droppedBytes: 0 } }
                };
              }
              if (current === 2) {
                turn.onNotification?.({ method: 'item/agentMessage/delta', params: { itemId: 'm1', delta: 'Recovered OK' } });
                return {
                  threadId: 't2',
                  turnId: 'turn2',
                  turnStatus: 'completed' as const,
                  stderr: '',
                  terminationReason: 'completed' as const,
                  outputTruncation: { stderr: { truncated: false, droppedBytes: 0 }, frames: { truncated: false, droppedBytes: 0 } }
                };
              }
              nowMs += 30_000; // slow failure (>=25s) -> must NOT retry
              return {
                threadId: 't3',
                turnId: 'turn3',
                turnStatus: 'failed' as const,
                stderr: 'slow upstream timeout',
                terminationReason: 'completed' as const,
                outputTruncation: { stderr: { truncated: false, droppedBytes: 0 }, frames: { truncated: false, droppedBytes: 0 } }
              };
            })()
          };
        }
      };
    });

    const gateway = createKrillinCodexLlmGateway({
      codexBin: '/fake/codex',
      codexHome: '/fake/home',
      cwd: '/fake/cwd',
      createHost: createHost as never,
      now: () => nowMs
    });
    const server = Fastify();
    await gateway.register(server);
    const headers = { authorization: `Bearer ${gateway.config('http://localhost').apiKey}` };
    try {
      const recovered = await server.inject({
        method: 'POST',
        url: '/internal/krillin-llm/v1/chat/completions',
        headers,
        payload: { messages: [{ role: 'user', content: 'Fast fail then recover' }] }
      });
      expect(recovered.statusCode).toBe(200);
      expect(recovered.json().choices[0].message.content).toBe('Recovered OK');
      expect(createHost).toHaveBeenCalledTimes(2);
      // Host 1 was closed unconditionally even though isReusable() returned true.
      expect(closeFns[0]).toHaveBeenCalledTimes(1);

      const slowFailed = await server.inject({
        method: 'POST',
        url: '/internal/krillin-llm/v1/chat/completions',
        headers,
        payload: { messages: [{ role: 'user', content: 'Slow fail no retry' }] }
      });
      expect(slowFailed.statusCode).toBe(502);
      // Only 1 attempt on the slow failure (attempt #3 total), no retry #4.
      expect(attempt).toBe(3);
      expect(closeFns[1]).toHaveBeenCalledTimes(1);
    } finally {
      await gateway.close();
      await server.close();
    }
  });

  it('cancels in-flight Codex turn and removes aborted waiter from queue on client disconnect', async () => {
    const cancels: Array<ReturnType<typeof vi.fn>> = [];
    const resolvers: Array<() => void> = [];
    const createHost = vi.fn(() => ({
      pid: 201,
      started: Promise.resolve(201),
      isReusable: () => true,
      close: vi.fn(async () => undefined),
      run(turn: { onNotification?: (n: Record<string, unknown>) => void }) {
        const cancel = vi.fn();
        cancels.push(cancel);
        let finish!: () => void;
        const gate = new Promise<void>(resolve => { finish = resolve; });
        resolvers.push(finish);
        return {
          cancel,
          result: gate.then(() => {
            turn.onNotification?.({ method: 'item/agentMessage/delta', params: { itemId: 'm1', delta: 'done' } });
            return {
              threadId: 't',
              turnId: 'turn',
              turnStatus: 'completed' as const,
              stderr: '',
              terminationReason: 'completed' as const,
              outputTruncation: { stderr: { truncated: false, droppedBytes: 0 }, frames: { truncated: false, droppedBytes: 0 } }
            };
          })
        };
      }
    }));

    const gateway = createKrillinCodexLlmGateway({
      codexBin: '/fake/codex',
      codexHome: '/fake/home',
      cwd: '/fake/cwd',
      createHost: createHost as never
    });
    const server = Fastify();
    await gateway.register(server);
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const headers = {
      authorization: `Bearer ${gateway.config(address).apiKey}`,
      'content-type': 'application/json'
    };
    try {
      // Occupy both slots (HOST_POOL_SIZE = 2)
      const ac1 = new AbortController();
      const ac2 = new AbortController();
      const req1 = fetch(`${address}/internal/krillin-llm/v1/chat/completions`, {
        method: 'POST', headers, body: JSON.stringify({ messages: [{ role: 'user', content: 'slot1' }] }), signal: ac1.signal
      }).catch(() => undefined);
      const req2 = fetch(`${address}/internal/krillin-llm/v1/chat/completions`, {
        method: 'POST', headers, body: JSON.stringify({ messages: [{ role: 'user', content: 'slot2' }] }), signal: ac2.signal
      }).catch(() => undefined);
      await vi.waitFor(() => expect(cancels).toHaveLength(2));

      // Queue 3rd request, then abort it while waiting
      const ac3 = new AbortController();
      const req3 = fetch(`${address}/internal/krillin-llm/v1/chat/completions`, {
        method: 'POST', headers, body: JSON.stringify({ messages: [{ role: 'user', content: 'queued3' }] }), signal: ac3.signal
      }).catch(() => undefined);
      await new Promise(resolve => setTimeout(resolve, 30));
      ac3.abort();
      await req3;

      // Abort active request 1 -> must call cancel() on its in-flight Codex turn
      ac1.abort();
      await vi.waitFor(() => expect(cancels[0]).toHaveBeenCalled());

      // Release slots; queued req3 was dequeued so total host.run calls stay 2 (never runs req3!)
      resolvers.forEach(fn => fn());
      await Promise.all([req1, req2]);
      expect(cancels).toHaveLength(2);
    } finally {
      await gateway.close();
      await server.close();
    }
  });
});
