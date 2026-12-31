import { Blob as NativeBlob } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as gateway from '../../adapters/web-gateway-http.js';
import { formatDiagnosticDetail } from '../../workspaces/translation-errors.js';
import { encodeMonoWav } from '../media/extract-audio.js';
import { fitDubbingSegment } from '../media/audio-fit.js';
import { DubbingQueue } from './dubbing-queue.js';
import { installDubbingRuntime } from '../wasm/test-dubbing-runtime.js';

const config = { accountId: 'user', targetLanguage: 'en',
  voice: { model: 'grok-tts' as const, voiceId: 'castor', language: 'en' } };
const lines = Array.from({ length: 263 }, (_, i) => ({
  id: `cue-${i + 1}`, startSec: i, endSec: i + 1, sourceText: 'hi', targetText: `line ${i + 1}`
}));
const audio = () => encodeMonoWav(new Float32Array(20400), 24000);
const longLine = 'Please close the book immediately.';
const speech = (ms: number) => encodeMonoWav(new Float32Array(24 * ms).fill(.25), 24000);
function rewriteInput(prompt: unknown): { round: number; items: { unit_id: string; current_text: string }[] } {
  return JSON.parse(String(prompt).split('Input JSON:\n').at(-1)!);
}

it('tracks pending audio and all four rounds through hard rescue without billing verbatim replies', async () => {
  const calls = vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(speech(1500)).mockResolvedValue(speech(1000));
  const chat = vi.spyOn(gateway, 'chatJson').mockImplementation(async (_options, _system, prompt) => {
    const { round, items } = rewriteInput(prompt);
    return { items: items.map(({ unit_id, current_text }) => ({ unit_id, target_text: round < 4 ? current_text : 'Close the book.' })) };
  });
  const ratios: number[] = [];
  const onInitial = vi.fn();
  const [take] = await new DubbingQueue({ ...config, onInitial, onProgress: p => ratios.push(p.ratio) })
    .run([{ ...lines[0]!, targetText: longLine }]);
  expect(onInitial).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending_fit' }));
  expect(chat.mock.calls.map(([opts, , prompt]) => [rewriteInput(prompt).round, opts.temperature]))
    .toEqual([[1, .2], [2, .35], [3, .35], [4, .35]]);
  expect(chat.mock.calls[1]![2]).toContain('unchanged');
  expect(chat.mock.calls[2]![2]).toContain('hard_overrun_blocker');
  expect(chat.mock.calls[2]![2]).toContain('Avoid internal periods (.), colons (:) and semicolons (;)');
  expect(ratios).toEqual([...ratios].sort((a, b) => a - b));
  expect(ratios).toEqual(expect.arrayContaining([0, .45, .85, .99, 1]));
  expect(calls).toHaveBeenCalledTimes(2);
  expect(take).toMatchObject({ status: 'ok', spokenText: 'Close the book.', previousSpokenText: longLine });
});

it('rescues only the manually shortened unit after two rounds and rejects a slower candidate', async () => {
  const cue = { ...lines[0]!, targetText: longLine };
  const old = await fitDubbingSegment({ cue, text: longLine, wav: speech(1310) });
  const calls = vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(speech(1160))
    .mockResolvedValueOnce(speech(1250)).mockResolvedValueOnce(speech(1000));
  const chat = vi.spyOn(gateway, 'chatJson').mockImplementation(async (_options, _system, prompt) => {
    const { round, items } = rewriteInput(prompt);
    expect(items).toHaveLength(1);
    return { items: items.map(({ unit_id, current_text }) => ({ unit_id,
      target_text: ['Please close the book.', current_text, 'Close the book.', 'Close it.'][round - 1] })) };
  });
  const [take] = await new DubbingQueue({ ...config, manual: 'shorten', current: new Map([[cue.id, old]]) })
    .run([cue, lines[1]!], new Set([cue.id]));
  expect(chat.mock.calls.map(([, , prompt]) => rewriteInput(prompt).round)).toEqual([1, 2, 3, 4]);
  expect(chat.mock.calls[2]![2]).toContain('hard_overrun_blocker');
  expect(calls).toHaveBeenCalledTimes(3);
  expect(take).toMatchObject({ status: 'ok', spokenText: 'Close it.', previousSpokenText: longLine });
});

const shorter = 'The second read feels familiar, causing false fluency.';
const longer = 'Second reads make you think you learned it: false fluency.';
const compact = 'Second read: false fluency.';
it.each([
  { round: 1, replies: [shorter], expected: shorter },
  { round: 3, replies: [shorter], expected: shorter },
  { round: 3, replies: [shorter, longer, 'False fluency.'], expected: shorter },
  { round: 3, replies: [compact, shorter], expected: compact }
])('measures one valid shorter rewrite for lines 13–15 in round $round: $replies', async ({ round, replies, expected }) => {
  const cues = ['Second read feels familiar,', 'so your brain thinks you learned it.', 'False fluency.']
    .map((targetText, i) => ({ ...lines[i]!, id: String(13 + i), sentenceId: 13, targetText, endSec: i === 2 ? 3.14 : i + 1 }));
  const text = cues.map(c => c.targetText).join(' ');
  expect(text).toHaveLength(79);
  expect(text.split(' ')).toHaveLength(13);
  const old = await fitDubbingSegment({ cue: { ...cues[0]!, endSec: 3.14 }, text, wav: speech(4616) });
  old.cueIds = cues.map(c => c.id);
  const current = new Map(cues.map(c => [c.id, old]));
  const calls = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(speech(3200));
  const chat = vi.spyOn(gateway, 'chatJson').mockImplementation(async (_options, _system, prompt) => {
    const input = rewriteInput(prompt);
    const { unit_id, current_text } = input.items[0]!;
    return { items: (input.round === round ? replies : [current_text]).map(target_text => ({ unit_id, target_text })) };
  });
  const [take] = await new DubbingQueue({ ...config, manual: 'shorten', current }).run(cues, new Set(['13']));
  expect(chat).toHaveBeenCalledTimes(round);
  if (round === 3) expect(chat.mock.calls[2]![2]).toContain('"max_characters":40,"max_words":6');
  expect(calls.mock.calls.map(([o]) => JSON.parse(o.canonicalPayload).input)).toEqual([expected]);
  expect(take).toMatchObject({ spokenText: expected, status: 'ok', previousSpokenText: text, cueIds: old.cueIds });
  expect(old.naturalDurationMs / old.borrowedWindowMs).toBeCloseTo(1.47);
  expect(take!.naturalDurationMs / take!.borrowedWindowMs).toBeCloseTo(1.02);
});

it('runs three rewrite batches concurrently, retries only omissions, then starts the shared TTS pool', async () => {
  const sizes: number[] = [], completedAtSpeech: number[] = [];
  let active = 0, peak = 0, done = 0;
  vi.spyOn(gateway, 'idempotentCall').mockImplementation(async options => {
    if (JSON.parse(options.canonicalPayload).input === longLine) return speech(1400);
    completedAtSpeech.push(done);
    return speech(1000);
  });
  vi.spyOn(gateway, 'chatJson').mockImplementation(async (_opts, _system, prompt) => {
    const { items } = rewriteInput(prompt);
    sizes.push(items.length);
    const omit = sizes.length === 1;
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active--;
    done++;
    return { items: items.slice(omit ? 1 : 0).map(({ unit_id }) => ({ unit_id, target_text: 'Close the book.' })) };
  });
  const result = await new DubbingQueue(config).run(lines.slice(0, 18).map(line => ({ ...line, targetText: longLine })));
  expect(peak).toBe(3);
  expect(sizes).toEqual([6, 6, 6, 1]);
  expect(completedAtSpeech).toEqual(Array(18).fill(4));
  expect(result.every(t => t.status === 'ok')).toBe(true);
});

it('synthesizes whole sentences, cleans speech and never bills a silent unit', async () => {
  const call = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(encodeMonoWav(new Float32Array(48000), 24000));
  const cues = ['First®', 'sentence', 'Second', 'sentence', '(music)'].map((targetText, i) =>
    ({ ...lines[i]!, targetText, sentenceId: Math.floor(i / 2) + 1, subSegmentIndex: 0 }));
  const result = await new DubbingQueue(config).run(cues);
  expect(call.mock.calls.map(([o]) => JSON.parse(o.canonicalPayload).input)).toEqual(['First sentence', 'Second sentence']);
  expect(result).toHaveLength(3);
  expect(result[2]).toMatchObject({ skipTts: true, naturalDurationMs: 100, speedFactor: 1 });
  expect(result[2]?.samples).toHaveLength(2400);
});

it('uses available gap before paying for rewrites or another synthesis', async () => {
  const call = vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(encodeMonoWav(new Float32Array(27600), 24000))
    .mockResolvedValue(audio());
  const chat = vi.spyOn(gateway, 'chatJson').mockResolvedValue({});
  const [take] = await new DubbingQueue(config).run([lines[0]!, { ...lines[1]!, startSec: 1.25, endSec: 2.25 }]);
  expect(take?.status).toBe('ok');
  expect(call).toHaveBeenCalledTimes(2);
  expect(chat).not.toHaveBeenCalled();
});

it('does not resynthesize a paid neighbor when retrying an incomplete sentence', async () => {
  const call = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(audio());
  const cues = lines.slice(0, 2).map(c => ({ ...c, sentenceId: 7 }));
  const [first] = await new DubbingQueue(config).run(cues.slice(0, 1));
  const current = new Map([[cues[0]!.id, first!]]);
  const result = await new DubbingQueue({ ...config, current }).run(cues, new Set([cues[1]!.id]));
  expect(call.mock.calls.map(([o]) => JSON.parse(o.canonicalPayload).input)).toEqual(['line 1', 'line 2']);
  expect(result).toHaveLength(1);
  expect(result[0]!.unitId).not.toBe(first!.unitId);
});

it.each([true, false])('honors semantic merge approval %s and redubs the chosen unit once', async merge => {
  const cues = [{ ...lines[0]!, targetText: 'please' }, { ...lines[1]!, targetText: 'stay' }];
  const wav = encodeMonoWav(new Float32Array(48000), 24000);
  const call = vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(wav).mockResolvedValueOnce(audio())
    .mockResolvedValue(wav);
  vi.spyOn(gateway, 'chatJson').mockImplementation(async (_opts, _system, prompt) =>
    String(prompt).includes('"merge":true') ? { merge } : { items: [] });
  const onProgress = vi.fn();
  const result = await new DubbingQueue({ ...config, onProgress }).run(cues);
  expect(result).toHaveLength(merge ? 1 : 2);
  expect(call).toHaveBeenCalledTimes(merge ? 3 : 2);
  if (!merge) return;
  expect(onProgress).toHaveBeenCalledWith({ sublabel: 'merging', ratio: .85, completedItems: 1, totalItems: 1 });
  const current = new Map(cues.map(c => [c.id, result[0]!]));
  const [take] = await new DubbingQueue({ ...config, manual: 'redub', current }).run(cues, new Set(['cue-2']));
  expect(take).toMatchObject({ cueIds: ['cue-1', 'cue-2'], spokenText: 'please stay', status: 'ok' });
  expect(call).toHaveBeenCalledTimes(4);
});

beforeEach(() => { installDubbingRuntime(); vi.stubGlobal('Blob', NativeBlob); });
afterEach(() => {
  vi.useRealTimers();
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

it.each([500, 502, 503, 504, 'offline'])('retries only the failed request once on %s', async status => {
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

function mockBackoff() {
  let now = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(Math, 'random').mockReturnValue(0);
  return vi.spyOn(gateway, 'wait').mockImplementation(async ms => { now += ms; });
}

it.each([429, 503, 422])('bounds retries across both HTTP and queue layers for %i', async status => {
  const waits = mockBackoff();
  const keys: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    keys.push(new Headers(init.headers).get('Idempotency-Key')!);
    return Response.json(status === 429 ? { error: { code: 'browser_concurrency_limited' } } : { state: 'failed' }, { status });
  }));
  await expect(new DubbingQueue(config).run(lines.slice(0, 1))).rejects.toMatchObject({ status });
  expect(keys).toHaveLength(status === 422 ? 1 : status === 429 ? 5 : 2);
  if (status === 429) expect(waits.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000, 8000]);
  expect(new Set(keys).size).toBe(status === 503 ? 2 : 1);
});

it('recovers from two slot rejections and still has a network retry', async () => {
  const waits = mockBackoff();
  let calls = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (++calls <= 2) return Response.json({ error: { code: 'browser_concurrency_limited' } },
      { status: 429, headers: { 'Retry-After': '1' } });
    if (calls === 3) throw new TypeError('offline');
    return new Response(audio());
  });
  await expect(new DubbingQueue(config).run(lines.slice(0, 1))).resolves.toHaveLength(1);
  expect(waits.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 300]);
});

it('holds other lanes during a cooldown and cancels waiting immediately', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const call = vi.spyOn(gateway, 'idempotentCall')
    .mockRejectedValueOnce(new gateway.GatewayError('busy', 429, 'busy', undefined, true, 3000))
    .mockResolvedValue(encodeMonoWav(new Float32Array(24000), 24000));
  const result = new DubbingQueue({ ...config, signal: controller.signal }).run(lines);
  await vi.advanceTimersByTimeAsync(2900);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(call).toHaveBeenCalledTimes(3);
});

it('staggers simultaneous retries when the shared cooldown ends', async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const times: number[] = [];
  vi.spyOn(gateway, 'idempotentCall').mockImplementation(async () => {
    times.push(Date.now());
    if (times.length <= 3) throw new gateway.GatewayError('busy', 429, 'busy');
    return encodeMonoWav(new Float32Array(24000), 24000);
  });
  const work = new DubbingQueue(config).run(lines.slice(0, 3));
  await vi.advanceTimersByTimeAsync(2000);
  await expect(work).resolves.toHaveLength(3);
  expect(new Set(times.slice(3)).size).toBe(3);
});

it.each([[429, 1300], [500, 1300], [500, 1150]])('keeps the paid take when rewriting exhausts %i retries at %ims', async (status, duration) => {
  mockBackoff();
  const wav = encodeMonoWav(new Float32Array(duration * 24).fill(0.3), 24000);
  vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(wav).mockResolvedValue(audio());
  const chat = vi.spyOn(gateway, 'chatJson').mockRejectedValue(new gateway.GatewayError('busy', status, 'busy'));
  const result = await new DubbingQueue(config).run(lines.slice(0, 5));
  expect(result).toHaveLength(5);
  expect(result[0]?.wav).toBe(wav);
  expect(result[0]).toMatchObject({ text: 'line 1', naturalDurationMs: duration, status: 'needs_shorten' });
  expect(chat).toHaveBeenCalledTimes(status === 429 ? 5 : 2);
});

it('retains the initial audio when the shortened take cannot be decoded', async () => {
  const wav = encodeMonoWav(new Float32Array(31200).fill(0.3), 24000);
  vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(wav).mockResolvedValueOnce(audio().slice(0, -2));
  vi.spyOn(gateway, 'chatJson').mockResolvedValue({ items: [{ unit_id: 'C1_0', target_text: 'Hi' }] });
  const [take] = await new DubbingQueue(config).run([{ ...lines[0]!, targetText: 'Hello there' }]);
  expect(take?.wav).toBe(wav);
  expect(take).toMatchObject({ text: 'Hello there', status: 'needs_shorten' });
});

it.each([401, 402])('pauses a rewrite on %i without repeating the initial synthesis', async status => {
  const wav = encodeMonoWav(new Float32Array(31200).fill(0.3), 24000);
  const speech = vi.spyOn(gateway, 'idempotentCall').mockResolvedValueOnce(wav).mockResolvedValueOnce(audio());
  const chat = vi.spyOn(gateway, 'chatJson').mockRejectedValueOnce(new gateway.GatewayError('pause', status, 'pause'))
    .mockResolvedValue({ items: [{ unit_id: 'C1_0', target_text: 'Hi' }] });
  const onPause = vi.fn();
  const queue = new DubbingQueue({ ...config, onPause });
  const work = queue.run([{ ...lines[0]!, targetText: 'Hello there' }]);
  await vi.waitFor(() => expect(onPause).toHaveBeenCalledOnce());
  expect(queue.paused).toBe(true);
  expect(speech).toHaveBeenCalledOnce();
  queue.resume();
  expect((await work)[0]?.text).toBe('Hi');
  expect(speech).toHaveBeenCalledTimes(2);
  expect(chat).toHaveBeenCalledTimes(2);
});

it('saves all nine peers after line two exhausts its 500 retry', async () => {
  mockBackoff();
  const saved: string[] = [];
  const call = vi.spyOn(gateway, 'idempotentCall').mockImplementation(async options => {
    if (JSON.parse(options.canonicalPayload).input === 'line 2') throw new gateway.GatewayError('busy', 500, 'busy');
    return audio();
  });
  const queue = new DubbingQueue({ ...config, onSegment(segment) { saved.push(segment.cueId); } });
  await expect(queue.run(lines.slice(0, 10))).rejects.toMatchObject({ failedCues: ['cue-2'], status: 500 });
  expect(saved.sort()).toEqual(lines.slice(0, 10).map(c => c.id).filter(id => id !== 'cue-2').sort());
  expect(call).toHaveBeenCalledTimes(11);
});

it('opens the circuit on five consecutive failures and stops scheduling new work', async () => {
  const call = vi.spyOn(gateway, 'idempotentCall').mockImplementation(async () => {
    throw new gateway.GatewayError('invalid', 422, 'invalid');
  });
  const error = await new DubbingQueue(config).run(lines).catch(e => e);
  expect(error.failedCues).toHaveLength(5);
  expect(call.mock.calls.length).toBeLessThanOrEqual(7);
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
