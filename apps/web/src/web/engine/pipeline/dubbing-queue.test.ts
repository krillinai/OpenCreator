import { Blob as NativeBlob } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as gateway from '../../adapters/web-gateway-http.js';
import { formatDiagnosticDetail } from '../../workspaces/translation-errors.js';
import { encodeMonoWav } from '../media/extract-audio.js';
import { DubbingQueue } from './dubbing-queue.js';

const config = { accountId: 'user', targetLanguage: 'en',
  voice: { model: 'grok-tts' as const, voiceId: 'castor', language: 'en' } };
const lines = Array.from({ length: 263 }, (_, i) => ({
  id: `cue-${i + 1}`, startSec: i, endSec: i + 1, sourceText: 'hi', targetText: `line ${i + 1}`
}));
const audio = () => encodeMonoWav(new Float32Array(2400), 24000);

beforeEach(() => { vi.stubGlobal('Blob', NativeBlob); });
afterEach(() => {
  gateway.clearCsrfToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('reuses at most three workers across 263 lines, releasing them all when done', async () => {
  const created = vi.fn(), terminated = vi.fn();
  vi.stubGlobal('Worker', class {
    constructor() { created(); }
    terminate = terminated;
    onmessage!: (e: { data: Float32Array }) => void;
    postMessage({ samples }: { samples: Float32Array }) { this.onmessage({ data: samples }); }
  });
  vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(audio());
  const results = await new DubbingQueue(config).run(lines);
  expect(results.map(item => item.cueId)).toEqual(lines.map(line => line.id));
  expect(created.mock.calls.length).toBeGreaterThan(0);
  expect(created.mock.calls.length).toBeLessThanOrEqual(3);
  expect(terminated).toHaveBeenCalledTimes(created.mock.calls.length);
});

it.each([429, 500, 502, 503, 504, 'offline'])('retries only the failed request once on %s', async status => {
  const error = typeof status === 'number' ? new gateway.GatewayError('busy', status, 'busy') : new TypeError('Failed to fetch');
  const call = vi.spyOn(gateway, 'idempotentCall').mockRejectedValueOnce(error).mockResolvedValue(audio());
  const saved = vi.fn();
  await new DubbingQueue({ ...config, onSegment: saved }).run(lines, new Set(['cue-2']));
  expect(call).toHaveBeenCalledTimes(2);
  expect(call.mock.calls[0]?.[0].canonicalPayload).toBe(call.mock.calls[1]?.[0].canonicalPayload);
  expect(saved).toHaveBeenCalledOnce();
});

it.each([400, 422, 503])('keeps successful peers and exposes the original gateway failure on %i', async status => {
  const saved: string[] = [];
  const call = vi.spyOn(gateway, 'idempotentCall').mockImplementation(async options => {
    if (JSON.parse(options.canonicalPayload).input === 'line 2') throw new gateway.GatewayError('busy', status, 'busy', 'trace');
    return audio();
  });
  const queue = new DubbingQueue({ ...config, onSegment(segment) { saved.push(segment.cueId); } });
  const error = await queue.run(lines.slice(0, 3)).catch(e => e);
  expect(error).toBeInstanceOf(gateway.GatewayError);
  expect(error).toMatchObject({ status, cueId: 'cue-2', cueIndex: 2 });
  expect(formatDiagnosticDetail(error)).toBe(`Line #2 · cue-2 · busy · HTTP ${status} · requestId=trace`);
  expect(saved.sort()).toEqual(['cue-1', 'cue-3']);
  expect(call).toHaveBeenCalledTimes(status === 503 ? 4 : 3);
});

it.each([429, 503, 422])('shares one retry limit with HTTP reservation handling for %i', async status => {
  const keys: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    keys.push(new Headers(init.headers).get('Idempotency-Key')!);
    return Response.json(status === 429 ? { error: { code: 'browser_concurrency_limited' } } : { state: 'failed' }, { status });
  }));
  await expect(new DubbingQueue(config).run(lines.slice(0, 1))).rejects.toMatchObject({ status });
  expect(keys).toHaveLength(status === 422 ? 1 : 2);
  expect(new Set(keys).size).toBe(status === 503 ? 2 : 1);
});

it('exposes local errors by line and does not retry decoding or cancellation', async () => {
  const call = vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(audio().slice(0, -2))
    .mockRejectedValueOnce(new DOMException('Canceled', 'AbortError'));
  const queue = new DubbingQueue(config);
  const error = await queue.run(lines, new Set(['cue-8'])).catch(e => e);
  expect(formatDiagnosticDetail(error)).toBe('Line #8 · cue-8 · truncated_wav');
  expect(formatDiagnosticDetail(error, zh => zh)).toBe('第 8 句 · cue-8 · truncated_wav');
  expect(formatDiagnosticDetail(new Error('stretch_failed'))).toBe('stretch_failed');
  expect(formatDiagnosticDetail(new DOMException('Disk full', 'QuotaExceededError'))).toContain('QuotaExceededError');
  await expect(queue.run(lines.slice(0, 1))).rejects.toMatchObject({ name: 'AbortError' });
  expect(call).toHaveBeenCalledTimes(2);
});

it.each(['abort', 'error'])('closes an in-flight stretch worker on %s', async mode => {
  const controller = new AbortController();
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class {
    terminate = terminate;
    onerror!: () => void;
    postMessage() {
      if (mode === 'abort') controller.abort();
      else this.onerror();
    }
  });
  vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(audio());
  const work = new DubbingQueue({ ...config, signal: controller.signal }).run(lines.slice(0, 1));
  await expect(work).rejects.toMatchObject(mode === 'abort' ? { name: 'AbortError' } : { message: 'stretch_failed', cueIndex: 1 });
  expect(terminate).toHaveBeenCalledOnce();
});

it('cancels a paused queue without waiting for a sign-in or payment', async () => {
  const controller = new AbortController();
  const options = { accountId: 'user', targetLanguage: 'en', signal: controller.signal,
    voice: { model: 'grok-tts' as const, voiceId: 'test', language: 'en' } };
  const queue = new DubbingQueue(options);
  queue.pause();
  const result = queue.run([{ id: '1', startSec: 0, endSec: 1, sourceText: 'hello', targetText: 'hi' }]);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(queue.paused).toBe(false);
}, 1000);
