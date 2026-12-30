import { afterEach, expect, it, vi } from 'vitest';
import * as gateway from '../../adapters/web-gateway-http.js';
import { extractTranslationBrief, translateCueBatches, translationTermOccurs } from './translator.js';

const opts = { accountId: 'abc', targetLanguage: 'en' };
const cue = (sourceText: string, i = 0) => ({ id: String(i), sourceText, targetText: '', startSec: i, endSec: i + 1 });
afterEach(() => { vi.restoreAllMocks(); });

it('chunks UTF-8 without splitting code points and filters terms by boundaries, conflicts and script', async () => {
  const terms = Array.from({ length: 25 }, (_, i) => ({ src: `test${i}`, tgt: `t${i}` }));
  const chat = vi.spyOn(gateway, 'chatJson').mockResolvedValue({
    guide: { tone: 'calm', register: '你', context: 'Q&A' },
    terms: [{ src: 'AI', tgt: 'bad' }, { src: 'plain', tgt: '中文' },
      { src: '3K', tgt: '3km' }, { src: '3k', tgt: '3000' }, ...terms]
  });
  const result = await extractTranslationBrief([
    cue('字'.repeat(4001)), cue(`plain 3K ${terms.map(t => t.src).join(' ')}`)
  ], opts);
  expect(chat).toHaveBeenCalledTimes(2);
  for (const [, , data, tokens] of chat.mock.calls) {
    expect(new Blob([(data as { source_text: string }).source_text]).size).toBeLessThanOrEqual(12000);
    expect(tokens).toBe(2048);
  }
  expect(result.terms.map(t => t.src)).toEqual(terms.slice(0, 20).map(t => t.src));
  expect(result.guide).toEqual({ tone: 'calm', register: '', context: 'Q&A' });
  expect(translationTermOccurs('plain', 'AI')).toBe(false);
  expect(translationTermOccurs('plain AI.', 'ai')).toBe(true);
});

it('degrades optional brief failures but preserves auth and credit interruptions', async () => {
  const chat = vi.spyOn(gateway, 'chatJson').mockRejectedValue(new Error());
  expect(await extractTranslationBrief([cue('foo')], opts)).toEqual({ terms: [] });
  for (const status of [401, 402]) {
    chat.mockRejectedValue(new gateway.GatewayError('pause', status, 'pause'));
    await expect(extractTranslationBrief([cue('foo')], opts)).rejects.toMatchObject({ status });
  }
});

it('uses 24 lines, two read-only neighbors and only relevant terms, retrying just invalid ids', async () => {
  const cues = Array.from({ length: 50 }, (_, i) => cue(`line${i}`, i));
  let first = true;
  const chat = vi.spyOn(gateway, 'chatJson').mockImplementation(async (_, __, data) => {
    const items = (data as { items: { id: string }[] }).items.map(({ id }) => ({ id, target: `t${id}` }));
    if (first) {
      first = false;
      items.pop();
      if (!items[0] || !items[1]) throw new Error('missing_items');
      items.push(items[0]);
      items[1].target = ' ';
    }
    return { items };
  });
  const term = { src: 'line25', tgt: 'test', note: '' };
  const result = await translateCueBatches(cues, opts, { terms: [term] });
  expect(result.map(c => c.targetText)).toEqual(cues.map(c => `t${c.id}`));
  expect(chat.mock.calls[0]?.[2]).toMatchObject({ terms: [], context_after: ['line24', 'line25'] });
  expect(chat.mock.calls[1]?.[2]).toMatchObject({ items: [{ id: '0' }, { id: '1' }, { id: '23' }] });
  expect(chat.mock.calls[2]?.[2]).toMatchObject({ terms: [term], context_before: ['line22', 'line23'], context_after: ['line48', 'line49'] });
  expect(chat.mock.calls.every(call => call[3] === 4096)).toBe(true);
});

it('rejects unresolved mismatched IDs after exactly one retry', async () => {
  const chat = vi.spyOn(gateway, 'chatJson').mockResolvedValue({ items: [{ id: 'other', target: 'oops' }] });
  await expect(translateCueBatches([cue('hello')], opts)).rejects.toThrow();
  expect(chat).toHaveBeenCalledTimes(2);
});

it('splits truncated and malformed batches, saving each completed leaf once in order', async () => {
  const sizes: number[] = [], saved: string[] = [];
  const cues = Array.from({ length: 25 }, (_, i) => cue(`line${i}`, i));
  const result = await translateCueBatches(cues, {
    ...opts,
    request: async (_, __, data) => {
      const { items } = data as { items: { id: string }[] };
      sizes.push(items.length);
      if (items.length === 24) throw new gateway.GatewayError('truncated', 200, 'llm_translation_truncated');
      if (items.length > 6) throw new SyntaxError();
      return { items: items.map(({ id }) => ({ id, target: `t${id}` })) };
    },
    onBatch: batch => { saved.push(...batch.map(item => item.id)); }
  });
  expect(sizes).toEqual([24, 12, 6, 6, 12, 6, 6, 1]);
  expect(saved).toEqual(cues.map(item => item.id));
  expect(result.map(item => item.targetText)).toEqual(cues.map(item => `t${item.id}`));
});

it('preserves the request id at the split limit and propagates network failures during terminology', async () => {
  const truncated = new gateway.GatewayError('truncated', 200, 'llm_translation_truncated', 'req');
  const request = vi.fn().mockRejectedValue(truncated);
  await expect(translateCueBatches([cue('a')], { ...opts, request })).rejects.toBe(truncated);
  expect(await extractTranslationBrief([cue('a')], { ...opts, request })).toEqual({ terms: [] });
  for (const error of [new TypeError('Failed to fetch'), new gateway.GatewayError('network', 503, 'network')]) {
    request.mockRejectedValue(error);
    await expect(extractTranslationBrief([cue('a')], { ...opts, request })).rejects.toBe(error);
  }
});
