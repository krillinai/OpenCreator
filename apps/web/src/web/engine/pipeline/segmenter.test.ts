import { expect, it, vi } from 'vitest';
import { segmentWhisper, transcribeChunk } from './segmenter.js';
import { serializeSrtVariant, toRenderCue } from '../subtitle/srt.js';

it('applies chunk offsets, hard breaks, pauses and falls back independently per chunk', () => {
  const cues = segmentWhisper([
    { chunkStartSec: 8, words: [], segments: [{ text: 'End.', start: 0, end: 1 }] },
    { chunkStartSec: 2, words: [
      { word: 'Hello', start: 0, end: 0.2 }, { word: 'world!', start: 0.2, end: 0.5 },
      { word: '你好', start: 0.5, end: 1 }, { word: '吗', start: 1, end: 1.2 },
      { word: 'Yes', start: 1.65, end: 2 }
    ] }
  ]);
  expect(cues.map(c => c.sourceText)).toEqual(['Hello world!', '你好吗', 'Yes', 'End.']);
  expect(cues.map(c => c.startSec)).toEqual([2, 2.51, 3.65, 8]);
});

it('filters invalid and completely overlapping segments, clipping partial overlaps', () => {
  const cues = segmentWhisper([{ chunkStartSec: 0, words: [{ word: 'bad', start: 2, end: 2 }], segments: [
    { text: 'one', start: 0, end: 2 }, { text: 'bad', start: 1, end: 1.5 },
    { text: 'two', start: 1.5, end: 3 }, { text: 'bad', start: 3, end: 3 }
  ] }]);
  expect(cues.map(c => c.startSec)).toEqual([0, 2.01]);
});

it('enforces character and timing caps and splits long clauses at soft punctuation', () => {
  const words = [...Array(14).fill('a'), 'b,', 'next.', '字'.repeat(29) + '，', '好。', 'a'.repeat(85), '字'.repeat(37)];
  const cues = segmentWhisper([{ chunkStartSec: 0, words: words.map((word, i) => ({ word, start: i / 8, end: (i + 1) / 8 })) }]);
  expect(cues[0]?.sourceText.endsWith('b,')).toBe(true);
  expect(cues[2]?.sourceText.endsWith('，')).toBe(true);
  expect(cues.every(c => c.sourceText.length <= (c.sourceText.includes('字') ? 36 : 84))).toBe(true);
  const long = segmentWhisper([{ chunkStartSec: 0, segments: [{ text: 'a sentence', start: 0, end: 14 }] }]);
  expect(long.every(c => c.endSec - c.startSec <= 6.5)).toBe(true);
});

it('keeps original SRT timing and switches primary and secondary by translation availability', () => {
  const item = { id: '1', startSec: 0, endSec: 1, sourceText: 'Hello', targetText: '你好' };
  expect(serializeSrtVariant([item], 'bilingual')).toMatch(/\n你好\nHello$/);
  expect(serializeSrtVariant([item], 'source')).not.toContain('你好');
  expect(serializeSrtVariant([item], 'target')).not.toContain('Hello');
  expect(toRenderCue({ ...item, targetText: ' ' })).toMatchObject({ primary: 'Hello', secondary: '' });
});

it('does not upload a silent chunk', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    await transcribeChunk({
      index: 0, startSec: 0, durationSec: 1, blob: new Blob(), filename: 'a.wav', format: 'wav', skippedSilent: true
    }, { accountId: 'a' });
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});
