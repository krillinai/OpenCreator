import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { beforeEach as beforeBinaryTest } from 'vitest';
beforeBinaryTest(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
});
import { afterEach, expect, it, vi } from 'vitest';
import { decodeWavMonoFloat32, detectSpeechBoundsFloat32, fitDubbingSegment, measureDubbing, normalizeSpeechRms, StretchWorker } from './audio-fit.js';
import { encodeMonoWav } from './extract-audio.js';
import { wsola } from '../workers/wsola-worker.js';
import * as gateway from '../../adapters/web-gateway-http.js';
import { DubbingQueue } from '../pipeline/dubbing-queue.js';
import { installDubbingRuntime } from '../wasm/test-dubbing-runtime.js';
import { mixDubbedAudioTrack, speechTimeline } from './audio-mix.js';
beforeBinaryTest(installDubbingRuntime);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const cue = { id: 'a', sourceText: 'hi', targetText: '你好', startSec: 1, endSec: 2 };
const tone = (rate: number, seconds: number) => Float32Array.from({ length: Math.round(rate * seconds) },
  (_, i) => 0.5 * Math.sin(2 * Math.PI * i * 237 / rate));
const wav = (duration: number) => encodeMonoWav(tone(24000, duration), 24000);

it('targets -18 dBFS on active frames only without modifying input', () => {
  const pcm = new Float32Array(24000).fill(.003).fill(.08, 0, 2400);
  const normalized = normalizeSpeechRms(pcm, 24000);
  expect(normalized[0]).toBeCloseTo(10 ** (-18 / 20), 6);
  expect(pcm[0]).toBeCloseTo(.08);
  expect(normalizeSpeechRms(new Float32Array(240).fill(.005), 24000)[0]).toBeCloseTo(.005, 6);
  expect(normalizeSpeechRms(new Float32Array(240), 24000).every(v => v === 0)).toBe(true);
});

it('bounds gain to nine dB in both directions and caps peaks', () => {
  for (const [value, db] of [[.01, 9], [.8, -9]] as const) {
    expect(normalizeSpeechRms(new Float32Array(240).fill(value), 24000)[0]).toBeCloseTo(value * 10 ** (db / 20), 6);
  }
  const pcm = new Float32Array(24000).fill(.03);
  pcm[0] = 1;
  pcm[1] = -1;
  const normalized = normalizeSpeechRms(pcm, 24000);
  expect(normalized[0]).toBeCloseTo(.95);
  expect(normalized.every(v => Math.abs(v) <= .95)).toBe(true);
});

it.each([0, 480])('trims sustained silence after isolated edge clicks at sample %i', offset => {
  const samples = new Float32Array(24000).fill(0.3, 2400, 21600);
  samples[offset] = samples[23999 - offset] = 1;
  expect(detectSpeechBoundsFloat32(samples, 24000)).toEqual({ startSample: 2160, endSample: 21840, trimmed: true });
});

it.each([.003, .006, .012])('keeps a soft final consonant at %s after a stop closure', level => {
  const pcm = new Float32Array(24000).fill(.25, 0, 14400).fill(level, 16320, 19200);
  pcm[23000] = 1;
  expect(detectSpeechBoundsFloat32(pcm, 24000).endSample).toBe(19440);
});

it('shortens two long pauses without losing quiet consonants or the final word on a fresh or restored take', async () => {
  const pcm = new Float32Array(4580 * 24).fill(.25).fill(-.25, -2400);
  for (const ms of [1000, 2800]) {
    pcm.fill(.003, ms * 24, (ms + 50) * 24);
    pcm.fill(.001, (ms + 50) * 24, (ms + 250) * 24);
    pcm.fill(-.001, (ms + 250) * 24, (ms + 450) * 24);
    pcm.fill(-.003, (ms + 450) * 24, (ms + 500) * 24);
  }
  const wav = encodeMonoWav(pcm, 24000);
  const measured = await measureDubbing(wav);
  const worker = new StretchWorker();
  const stretch = vi.spyOn(worker, 'stretch');
  const options = { cue: { ...cue, endSec: 4.14 }, text: 'False fluency.', wav, worker };
  const fresh = await fitDubbingSegment({ ...options, measured, nextStartSec: 4.14 });
  const restored = await fitDubbingSegment({ ...options, plan: {
    original_start: 0, original_end: 3.14, new_start: 1, new_end: 4.664, speed_factor: 1.25
  } });
  expect(measured.naturalDurationMs).toBe(4580);
  for (const take of [fresh, restored]) {
    expect(take.naturalDurationMs).toBe(3820);
    expect(take.speedFactor).toBeLessThan(1.25);
    expect(take.samples.length).toBeLessThanOrEqual(3140 * 24);
    const [mixed] = speechTimeline([take, { ...take, actualStartSec: 4.14 }]);
    expect(mixed!.samples.at(-480)).toBeLessThan(-.08);
  }
  expect(stretch).toHaveBeenCalledTimes(2);
  for (const [{ samples }] of stretch.mock.calls) {
    for (const ms of [1000, 2420]) {
      const pause = samples.subarray(ms * 24, (ms + 120) * 24);
      expect(pause.subarray(0, 50 * 24).every(v => v > .0029)).toBe(true);
      expect(pause.subarray(-50 * 24).every(v => v < -.0029)).toBe(true);
      const join = pause.subarray(54 * 24, 66 * 24);
      expect(join.every((v, i) => !i || Math.abs(v - join[i - 1]!) < .00002)).toBe(true);
    }
  }
});

it.each([1, 1.05])('leaves long internal pauses sample-identical at %sx within a borrowed window', async ratio => {
  const pcm = new Float32Array(Math.round(96000 * ratio)).fill(.25).fill(0, 24000, 36000);
  const wav = encodeMonoWav(pcm, 24000);
  const measured = await measureDubbing(wav);
  const fitted = await fitDubbingSegment({ cue, text: 'hi', wav, measured, plan: {
    original_start: 1, original_end: 4.5, trail_borrow: .5, new_start: 1, new_end: 5, speed_factor: ratio
  } });
  expect(fitted.naturalDurationMs).toBe(4000 * ratio);
  const expected = normalizeSpeechRms(ratio > 1 ? wsola({ ...measured, tempo: ratio }) :
    measured.samples.map((x, i, data) => x * Math.min(1, i / 120, (data.length - 1 - i) / 120)), 24000);
  expect(fitted.samples).toHaveLength(expected.length);
  expect(fitted.samples.every((v, i) => v === expected[i])).toBe(true);
});

it('keeps a 160ms pause and removes only the excess from a longer one', async () => {
  const pcm = new Float32Array(1100 * 24).fill(.25).fill(0, 2400, 260 * 24).fill(0, 480 * 24, 980 * 24);
  const fitted = await fitDubbingSegment({ cue, text: 'hi', wav: encodeMonoWav(pcm, 24000) });
  expect(fitted.naturalDurationMs).toBe(1000);
  expect(fitted.samples[259 * 24]).toBe(0);
  expect(fitted.samples[260 * 24]).toBeGreaterThan(.1);
  expect(fitted.samples[879 * 24]).toBe(0);
  expect(fitted.samples[880 * 24]).toBeGreaterThan(.1);
});

it.each([1, 1.03, 1.05, 1.25])('keeps the last syllable and a gap in preview and export at %sx', async ratio => {
  const rate = 24000;
  const pcm = new Float32Array(Math.round(rate * ratio)).fill(.25).fill(-.25, -1440);
  const first = await fitDubbingSegment({ cue, text: 'book', wav: encodeMonoWav(pcm, rate) });
  const next = await fitDubbingSegment({ cue: { ...cue, id: 'b', startSec: 2, endSec: 3 }, text: 'next', wav: wav(.7) });
  const output = new Float32Array(3 * rate);
  vi.stubGlobal('OfflineAudioContext', class {
    length = output.length;
    sampleRate = rate;
    createDynamicsCompressor = () => ({ threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {} });
    createBuffer(_channels: number, length: number) {
      const data = new Float32Array(length);
      return { duration: length / rate, getChannelData: () => data };
    }
    createBufferSource() {
      let start = 0;
      return { buffer: undefined as AudioBuffer | undefined, connect() {},
        start(at: number) { start = Math.round(at * rate); },
        stop(end: number) { output.set(this.buffer!.getChannelData(0).subarray(0, Math.round(end * rate) - start), start); } };
    }
    startRendering = () => ({ getChannelData: () => output });
  });
  for (const delay of [.08, 0]) {
    output.fill(0);
    const segments = [{ ...first, actualStartSec: 1 + delay }, next];
    const [a, b] = speechTimeline(segments);
    const { channels } = await mixDubbedAudioTrack({ segments, sampleRate: rate, effectiveDurationSec: 3, sourceAudioOffsetSec: 0 });
    const end = Math.round(a!.actualEndSec * rate);
    expect(a!.samples.at(-480)).toBeLessThan(-.08);
    expect(channels[0][end - 480]).toBeLessThan(-.08);
    expect(b!.actualStartSec - a!.actualEndSec).toBeGreaterThanOrEqual(.025);
    expect(channels[0].slice(end, end + 600).every(x => !x)).toBe(true);
    expect(a!.speedFactor).toBeLessThanOrEqual(1.25);
    expect(b!.actualEndSec).toBeLessThanOrEqual(3);
  }
});

it('fades both ends of a 1x take over five milliseconds', async () => {
  const { samples } = await fitDubbingSegment({ cue, text: 'hi', wav: encodeMonoWav(new Float32Array(24000).fill(0.5), 24000) });
  expect(samples[0]).toBe(0);
  expect(samples.at(-1)).toBe(0);
  expect(samples[60]).toBeCloseTo(samples[120]! / 2, 5);
});

it.each([[0x7fffffff, 0.5], [0xffffffff, 0.8], [0, 1]])(
  'decodes streaming PCM length %i and stretches a %fs line', async (size, duration) => {
    const bytes = await wav(1.91).arrayBuffer();
    const header = new DataView(bytes);
    header.setUint32(4, 0x80000023, true);
    header.setUint32(40, size, true);
    expect(Array.from(new Uint8Array(bytes, 0, 40))).toEqual([
      82, 73, 70, 70, 35, 0, 0, 128, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0,
      1, 0, 1, 0, 192, 93, 0, 0, 128, 187, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97
    ]);
    const decoded = decodeWavMonoFloat32(bytes);
    expect(decoded.sampleRate).toBe(24000);
    expect(decoded.samples).toHaveLength(45840);
    const result = await fitDubbingSegment({
      cue: { ...cue, endSec: cue.startSec + duration }, text: 'hi', wav: new Blob([bytes, new Uint8Array([7])])
    });
    expect(result).toMatchObject({ naturalDurationMs: 1910, speedFactor: 1.25, status: 'needs_shorten' });
    expect(result.samples).toHaveLength(45840 / 1.25);
    expect(result.samples.every(Number.isFinite)).toBe(true);
  }
);

it('still rejects genuine truncation and empty streaming data', async () => {
  const bytes = await wav(1).arrayBuffer();
  expect(() => decodeWavMonoFloat32(bytes.slice(0, -2))).toThrow('truncated_wav');
  new DataView(bytes).setUint32(40, 0xffffffff, true);
  expect(() => decodeWavMonoFloat32(bytes.slice(0, 45))).toThrow('missing_wav_data');
  new DataView(bytes).setUint32(16, 0xffffffff, true);
  expect(() => decodeWavMonoFloat32(bytes)).toThrow('truncated_wav');
});

it('keeps browser decoding for unsupported WAV formats', async () => {
  const bytes = await wav(1).arrayBuffer();
  new DataView(bytes).setUint16(20, 0xfffe, true);
  const decodeAudioData = vi.fn(async () => ({
    numberOfChannels: 1, sampleRate: 48000, length: 48000, getChannelData: () => tone(48000, 1)
  }));
  vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = decodeAudioData; });
  const segment = await fitDubbingSegment({ cue, text: 'hi', wav: new Blob([bytes]) });
  expect(segment.sampleRate).toBe(48000);
  expect(decodeAudioData).toHaveBeenCalledOnce();
});

it('reads padded RIFF chunks and mixes float32 stereo', async () => {
  const bytes = new Uint8Array(62);
  bytes.set(new Uint8Array(await encodeMonoWav(new Float32Array(4), 48000).arrayBuffer()).slice(0, 36));
  bytes.set(new TextEncoder().encode('JUNK'), 36);
  bytes[40] = 1;
  bytes.set(new TextEncoder().encode('data'), 46);
  bytes[50] = 8;
  bytes[4] = 54;
  bytes[20] = 3;
  bytes[22] = 2;
  bytes[32] = 8;
  bytes[34] = 32;
  const view = new DataView(bytes.buffer);
  view.setFloat32(54, -0.25, true);
  view.setFloat32(58, 0.75, true);
  expect(decodeWavMonoFloat32(bytes.buffer).samples[0]).toBe(0.25);
  expect(() => decodeWavMonoFloat32(bytes.buffer.slice(0, 60))).toThrow('truncated_wav');
});

it.each([24000, 44100, 48000])('trims by milliseconds at %i Hz and keeps 10ms padding', rate => {
  const samples = new Float32Array(rate);
  samples.fill(0.2, rate / 10, rate * 0.9);
  const bounds = detectSpeechBoundsFloat32(samples, rate);
  expect(bounds.trimmed).toBe(true);
  expect(Math.abs(bounds.startSample / rate - 0.09)).toBeLessThan(0.005);
  expect(Math.abs(bounds.endSample / rate - 0.91)).toBeLessThan(0.005);
  expect(detectSpeechBoundsFloat32(new Float32Array(rate), rate).trimmed).toBe(false);
});

it.each([[24000, 0.90], [44100, 1.08], [48000, 1.1], [22050, 1.06]])(
  'preserves tone within 1.5%% and duration within 15ms at %i Hz x %f', (sampleRate, tempo) => {
    const samples = tone(sampleRate, 1.27);
    const out = wsola({ samples, sampleRate, tempo });
    let crossings = 0;
    for (let i = 1; i < out.length; i++) if ((out[i - 1] ?? 0) <= 0 && (out[i] ?? 0) > 0) crossings++;
    expect(Math.abs(crossings * sampleRate / out.length / 237 - 1)).toBeLessThan(0.015);
    expect(Math.abs(out.length / sampleRate - 1.27 / tempo)).toBeLessThanOrEqual(0.015);
    expect(Math.abs(out[0] ?? NaN) + Math.abs(out.at(-1)!)).toBe(0);
  }
);

it('drains an impulse near the end and clamps extreme speeds', () => {
  const samples = new Float32Array(24000);
  samples.fill(0.8, -250);
  const out = wsola({ samples, sampleRate: 24000, tempo: 5 });
  expect(out.length).toBe(Math.round(24000 / 1.25));
  expect(out.at(-150)).toBeGreaterThan(0.75);
  expect(wsola({ samples, sampleRate: 24000, tempo: 1.01 }).length).toBe(Math.round(24000 / 1.01));
});

it('deduplicates shared takes and never schedules a tail across the next onset', async () => {
  const a = await fitDubbingSegment({ cue, text: 'x', wav: wav(1.3) });
  const b = { ...a, actualStartSec: 1.8, actualEndSec: 2.8 };
  const timeline = speechTimeline([b,a,a]);
  expect(timeline).toHaveLength(2);
  expect(timeline[0]?.actualEndSec).toBe(1.8);
  expect(timeline[0]?.samples).toHaveLength(19200);
  expect(a.samples).toHaveLength(24960);
  expect(timeline[0]?.samples.at(-481)).toBeCloseTo(a.samples[19200 - 481]! / 2, 6);
  expect(Math.abs(timeline[0]!.samples.at(-1)!)).toBe(0);
  expect(timeline[1]?.samples).toBe(a.samples);
});

it.each([1.02, 1.04, 1.10, 1.15, 1.5])('fits %sx by measured duration despite a stale plan', async required => {
  const result = await fitDubbingSegment({ cue, text: 'x', wav: wav(required),
    plan: { original_start: 1, original_end: 2, new_start: 1, new_end: 2, speed_factor: 1, issue_state: 'needs_action_overrun' } });
  expect(result.status).toBe(required > 1.10 ? 'needs_shorten' : 'ok');
  expect(result.speedFactor).toBeCloseTo(Math.min(required, 1.25));
  expect(result.actualEndSec).toBeCloseTo(1 + result.samples.length / result.sampleRate, 6);
  const [first] = speechTimeline([{ ...result, actualEndSec: 2 }, { ...result, actualStartSec: 3 }]);
  expect(first?.samples).toBe(result.samples);
  expect(first?.actualEndSec).toBeCloseTo(1 + required / result.speedFactor, 4);
});

it('keeps an exact 1.10x window green at fractional timestamps', async () => {
  const take = await fitDubbingSegment({ cue: { ...cue, startSec: 100.2, endSec: 100.8 }, text: 'x', wav: wav(.66) });
  expect(take).toMatchObject({ status: 'ok', speedFactor: 1.1, borrowedWindowMs: 600 });
});

it('keeps the onset guard across a draft reload and respects the offset-adjusted media end', async () => {
  const plan = { original_start: 1, original_end: 2, new_start: 1.08, new_end: 2, speed_factor: 1.05 };
  const take = await fitDubbingSegment({ cue, wav: wav(1.05), text: 'read', nextStartSec: 2, plan });
  expect(take.actualEndSec).toBeCloseTo(1.96, 4);
  const restored = await fitDubbingSegment({ cue, wav: take.wav, text: take.text,
    plan: { ...plan, speed_factor: take.speedFactor, new_end: take.actualEndSec! } });
  expect(restored.samples.length).toBe(take.samples.length);
  const [last] = speechTimeline([restored], 2 - .15);
  expect(last!.actualEndSec).toBeLessThanOrEqual(1.85);
  expect(last!.speedFactor).toBeLessThanOrEqual(1.25);
  expect(last!.samples.slice(-480).some(x => Math.abs(x) > .1)).toBe(true);
});

it.each([.91, 1.08, 1.25])('phase matches the final overlap at %sx and fades to zero', tempo => {
  const out = wsola({ samples: tone(24000, 1.287), sampleRate: 24000, tempo });
  const tail = out.slice(-960);
  const maxJump = tail.reduce((max, x, i) => Math.max(max, Math.abs(x - (tail[i - 1] ?? x))), 0);
  expect(maxJump).toBeLessThan(.045);
  expect(tail.at(-1)).toBe(0);
  expect(tail.slice(-240, -120).some(x => Math.abs(x) > .4)).toBe(true);
});

it('transfers only the trimmed independent PCM buffer to the Worker and closes it', async () => {
  const terminate = vi.fn();
  const pcm = new Float32Array(28800);
  pcm.fill(0.3, 2400, 26400);
  vi.stubGlobal('Worker', class {
    terminate = terminate;
    onmessage!: (event: { data: Float32Array }) => void;
    postMessage(request: Parameters<typeof wsola>[0], transfer: ArrayBuffer[]) {
      expect(request.samples.byteOffset).toBe(0);
      expect(request.samples.buffer.byteLength).toBe(24480 * 4);
      expect(transfer[0]).toBe(request.samples.buffer);
      const clone = structuredClone(request, { transfer });
      expect(request.samples.byteLength).toBe(0);
      this.onmessage({ data: wsola(clone) });
    }
  });
  const segment = await fitDubbingSegment({ cue, text: 'hi', wav: encodeMonoWav(pcm, 24000),
    plan: { original_start: 1, original_end: 2, new_start: 1, new_end: 2, speed_factor: 1.02 } });
  expect(segment.samples.length).toBe(24000);
  expect(terminate).toHaveBeenCalledOnce();
});

it.each([401, 402])('pauses three concurrent lanes on %i and replays only the interrupted line', async status => {
  const voice = { model: 'tts-1', voiceId: 'a', language: 'zh' } as const;
  const calls: string[] = [];
  const pending: ((value: Blob) => void)[] = [];
  vi.spyOn(gateway, 'idempotentCall').mockImplementation(async options => {
    const body = JSON.parse(options.canonicalPayload);
    expect(body.speed).toBe(1);
    calls.push(body.input);
    if (calls.length === 1) throw new gateway.GatewayError('pause', status, 'pause');
    if (calls.length <= 3) return new Promise<Blob>(resolve => pending.push(resolve));
    return wav(1);
  });
  const onSegment = vi.fn();
  const queue = new DubbingQueue({ accountId: 'a', voice, targetLanguage: 'zh', onInitial: onSegment });
  const work = queue.run(Array.from({ length: 5 }, (_, i) => ({
    ...cue, id: String(i), targetText: `line${i}`, startSec: i, endSec: i + 1
  })));
  await vi.waitFor(() => expect(queue.paused).toBe(true));
  expect(calls).toHaveLength(3);
  for (const resolve of pending) resolve(wav(1));
  await vi.waitFor(() => expect(onSegment).toHaveBeenCalledTimes(2));
  expect(calls).toHaveLength(3);
  queue.resume();
  expect(await work).toHaveLength(5);
  expect(calls).toHaveLength(6);
  expect(calls.filter(line => line === 'line0')).toHaveLength(2);
});
