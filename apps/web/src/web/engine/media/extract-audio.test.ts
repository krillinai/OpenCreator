import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { beforeEach as beforeBinaryTest } from 'vitest';
beforeBinaryTest(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
});
import { afterEach, expect, it, vi } from 'vitest';
import { Input, InputAudioTrack } from 'mediabunny';
import { encodeMonoWav, extractAudio, isSilent, NoAudioTrackError, silenceCut } from './extract-audio.js';
import { decodeWavMonoFloat32 } from './audio-fit.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('detects the absence of an audio track and disposes the input', async () => {
  vi.spyOn(Input.prototype, 'getPrimaryAudioTrack').mockResolvedValue(null);
  const dispose = vi.spyOn(Input.prototype, 'dispose');
  await expect(extractAudio({ file: new File([], 'blank.mp4') })).rejects.toBeInstanceOf(NoAudioTrackError);
  expect(dispose).toHaveBeenCalledOnce();
});

it('detects sparse, quiet and active 50ms windows, including the exact 0.5% threshold', () => {
  const samples = new Float32Array(20000);
  samples.fill(0.005);
  expect(isSilent(samples, 1000)).toBe(true);
  samples.fill(0.1, 0, 50);
  expect(isSilent(samples, 1000)).toBe(true);
  samples.fill(0.1, 0, 100);
  expect(isSilent(samples, 1000)).toBe(false);
});

it('finds a local energy minimum within the lookaround and hard cap', () => {
  const samples = new Float32Array(16000).fill(0.1);
  samples.fill(0, 12000, 12100);
  expect(silenceCut(samples, 1000, 10000)).toBe(12025);
  expect(silenceCut(samples, 1000, 16000)).toBe(12075);
});

it('probes all AAC profiles, decodes a real PCM source and limits the WAV fallback', async () => {
  const probe = vi.fn(async (_config: AudioEncoderConfig) => ({ supported: false }));
  vi.stubGlobal('AudioEncoder', { isConfigSupported: probe });
  const file = new File([encodeMonoWav(new Float32Array(48000).fill(0.5), 48000)], 'source.wav');
  const { chunks, firstAudioPtsSec } = await extractAudio({ file, maxDurationSec: 0.25 });
  expect(probe.mock.calls.map(args => args[0])).toEqual([16000, 24000, 48000].map((sampleRate, i) => ({
    sampleRate, codec: 'mp4a.40.2', numberOfChannels: 1, bitrate: [32000, 48000, 64000][i]
  })));
  expect(firstAudioPtsSec).toBe(0);
  expect(chunks).toHaveLength(1);
  expect(chunks[0]).toMatchObject({ startSec: 0, durationSec: 0.25, format: 'wav', skippedSilent: false });
  if (!chunks[0]) throw new Error('missing_chunk');
  const pcm = decodeWavMonoFloat32(await chunks[0].blob.arrayBuffer());
  expect(pcm.sampleRate).toBe(16000);
  expect(pcm.samples.length).toBe(4000);
  expect(pcm.samples[900]).toBeCloseTo(0.5, 3);
});

it('honors abort before media probing', async () => {
  await expect(extractAudio({ file: new File([], 'a'), signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
});

it('reports intermediate decoding progress for a single audio chunk before finalizing', async () => {
  vi.stubGlobal('AudioEncoder', undefined);
  const file = new File([encodeMonoWav(new Float32Array(16000 * 8).fill(0.2), 16000)], 'one.wav');
  const progress = vi.fn();
  const { chunks } = await extractAudio({ file, onProgress: progress });
  expect(chunks).toHaveLength(1);
  const updates = progress.mock.calls.map(([ratio]) => ratio);
  expect(progress.mock.calls.some(([ratio, stage]) => stage === 'decoding_audio' && ratio > 0 && ratio <= 0.7)).toBe(true);
  expect(updates).toEqual([...updates].sort((a, b) => a - b));
  expect(updates.at(-1)).toBe(1);
});

it.each([-0.02, 0.25])('respects a 180s clip when the first PTS is %f', async pts => {
  vi.stubGlobal('AudioEncoder', undefined);
  vi.spyOn(InputAudioTrack.prototype, 'getFirstTimestamp').mockResolvedValue(pts);
  const file = new File([encodeMonoWav(new Float32Array(8000 * 181), 8000)], 'silent.wav');
  const { chunks, firstAudioPtsSec } = await extractAudio({ file, maxDurationSec: 180 });
  expect(firstAudioPtsSec).toBe(pts);
  expect(chunks).toHaveLength(1);
  expect(chunks[0]?.durationSec).toBe(180 - Math.max(pts, 0));
  expect(chunks[0]?.skippedSilent).toBe(true);
});

it('splits a real 601s source at a quiet valley without gaps or oversized WAV chunks', async () => {
  vi.stubGlobal('AudioEncoder', undefined);
  const pcm = new Float32Array(8000 * 601).fill(0.15);
  pcm.fill(0, 8000 * 598, 8000 * 599);
  const file = new File([encodeMonoWav(pcm, 8000)], 'long.wav');
  const { chunks } = await extractAudio({ file });
  expect(chunks).toHaveLength(2);
  expect(chunks[1]?.startSec).toBeGreaterThanOrEqual(598);
  expect(chunks[1]?.startSec).toBeLessThan(599);
  expect(chunks[1]?.startSec).toBe(chunks[0]?.durationSec);
  if (!chunks[1]) throw new Error('missing_chunk');
  expect(chunks[1].startSec + chunks[1].durationSec).toBeCloseTo(601);
  for (const chunk of chunks) {
    expect(chunk.durationSec).toBeLessThanOrEqual(600);
    expect(chunk.blob.size).toBeLessThanOrEqual(20 * 1024 * 1024);
  }
});
