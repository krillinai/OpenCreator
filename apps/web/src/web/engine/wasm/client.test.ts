import { afterEach, expect, it, vi } from 'vitest';
import { runSubtitlePipeline, supportedLanguages } from './client.js';
import type { Command, Message } from './client.js';

class ProbeWorker {
  static last: ProbeWorker;
  onmessage?: (event: MessageEvent<Message>) => void;
  terminate = vi.fn();
  postMessage = vi.fn<(command: Command) => void>();
  constructor() { ProbeWorker.last = this; }
  receive(data: Message) { this.onmessage?.(new MessageEvent('message', { data })); }
}

const metrics = { instantiateMs: 10, readyMs: 25, linearBytes: 1024, pending: 0 };
afterEach(() => vi.unstubAllGlobals());

it('returns the original diagnostic object and terminates the worker on failure', async () => {
  vi.stubGlobal('Worker', ProbeWorker);
  const failure = Object.assign(new Error('failed'), { status: 403, requestId: 'request-1' });
  const task = runSubtitlePipeline({
    origin: 'en', target: 'fr', duration: 1, transcript: { text: 'Hello', words: [] }
  }, { chat: async () => { throw failure; } });
  const worker = ProbeWorker.last;
  worker.receive({ type: 'chat', id: 1, prompt: 'translate', tokens: 4096 });
  await Promise.resolve();
  worker.receive({ type: 'finish', error: 'failed', metrics });
  await expect(task).rejects.toBe(failure);
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it('does not create a worker for a pre-cancelled task', async () => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  await expect(supportedLanguages({ signal: AbortSignal.abort() })).rejects.toHaveProperty('name', 'AbortError');
  expect(worker).not.toHaveBeenCalled();
});

it('cancels the host chat and terminates after Go releases the pending callback', async () => {
  vi.stubGlobal('Worker', ProbeWorker);
  const controller = new AbortController();
  const chat = vi.fn((_prompt: string, _tokens: number, signal: AbortSignal) =>
    new Promise<string>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })));
  const finish = vi.fn();
  const task = runSubtitlePipeline({
    origin: 'en', target: 'fr', duration: 1,
    transcript: { text: 'Hello', words: [{ text: 'Hello', start: 0, end: 1 }] },
  }, { signal: controller.signal, chat, onFinish: finish });
  const worker = ProbeWorker.last;
  worker.receive({ type: 'chat', id: 1, prompt: 'translate', tokens: 4096 });
  controller.abort();
  expect(chat.mock.calls[0]?.[2].aborted).toBe(true);
  expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'abort' });
  worker.receive({ type: 'cancel', id: 1 });
  worker.receive({ type: 'finish', metrics, error: 'context canceled' });
  await expect(task).rejects.toHaveProperty('name', 'AbortError');
  expect(finish).toHaveBeenCalledWith({ ...metrics, pendingClients: 0 });
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
});
