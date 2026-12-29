import { expect, it } from 'vitest';
import { DubbingQueue } from './dubbing-queue.js';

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
