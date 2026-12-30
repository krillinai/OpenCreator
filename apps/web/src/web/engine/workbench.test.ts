import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { chooseContainer, inspectMediaFile, sampleVideo, pickOutput, probeAacBitrate } from './media/exporter.js';
import { encodePlanarFloat32ToWav, mixLevels } from './media/audio-mix.js';
import { availableCredits, estimateTranslation, estimateSpeech } from './ui/budget-gate.js';
import { verifiedOrder } from '../adapters/web-paywall-bridge.js';
beforeEach(() => { vi.stubGlobal('Blob', NativeBlob); vi.stubGlobal('File', NativeFile); });
afterEach(() => vi.unstubAllGlobals());
it('remuxes only the opening ten seconds of the bundled interview without requiring an encoder', async () => {
  const file = await readFile('public/dashboard/templates/video-translation-demo.mp4');
  const sample = await sampleVideo(new Blob([new Uint8Array(file)]));
  const info = await inspectMediaFile(sample);
  expect(info.videoCodec).toBe('avc');
  expect(info.durationSec).toBeCloseTo(10, 0);
  expect(sample.size).toBeLessThan(file.byteLength);
});

const caps = { aac: true, opus: true, avc: true };
it.each([192_000, 128_000, undefined])('selects the best supported AAC bitrate up to %s', async limit => {
  const check = vi.fn(async (rate: number) => rate <= (limit ?? 0));
  expect(await probeAacBitrate(check)).toBe(limit);
  expect(check.mock.calls.flat()).toEqual(limit === 192_000 ? [192_000] : [192_000, 128_000]);
});
it.each([
  ['avc', 'avc1.4d', 'mp4'], ['hevc', 'hvc1.2', 'mp4'], ['hevc', 'hev1', 'wav'],
  ['vp8', 'vp8', 'webm'], ['vp9', 'vp09.0', 'webm'], ['av1', 'av01', 'wav']
] as const)('chooses a compatible copy container for %s / %s', (videoCodec, decoderCodec, expected) => {
  const info = { hasVideo: true, videoCodec, decoderCodec };
  expect(chooseContainer('stream-copy-dub', info, caps)).toBe(expected);
  expect(chooseContainer('stream-copy-dub', info, { ...caps, aac: false, opus: false })).toBe('wav');
  expect(chooseContainer('burn-in-dub', info, caps)).toBe('mp4');
  expect(chooseContainer('burn-in-dub', info, { ...caps, aac: false })).toBe('wav');
});

it('invokes the picker synchronously only above 300 MiB and preserves cancellation', async () => {
  const picker = vi.fn(async () => { throw new DOMException('cancel', 'AbortError'); });
  vi.stubGlobal('window', { showSaveFilePicker: picker });
  expect(pickOutput({ size: 300 * 1024 * 1024 }, 'a.mp4')).toBeUndefined();
  const result = pickOutput({ size: 300 * 1024 * 1024 + 1 }, 'a.webm');
  expect(picker).toHaveBeenCalledExactlyOnceWith({ suggestedName: 'a.webm' });
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});

it('maps microcredits, masked defaults and character prices without a second scale conversion', () => {
  const ref = {
    unitScale: '1000000', defaults: { transcription: 'oc_asr', speech: 'oc_voice' },
    models: [
      { id: 'oc_asr', price: { perMinute: 10 } },
      { id: 'oc_708ac39a01ac1a51', price: { inputPerMillion: 1000, outputPerMillion: 2000 } },
      { id: 'oc_voice', price: { perMillionCharacters: 25000 } }
    ]
  };
  expect(availableCredits({ balance: { availableUnits: '97500000' } }, ref)).toBe(97.5);
  expect(estimateTranslation(ref, 60)).toMatchObject({ asrCredits: 10, translateCredits: 3.85 });
  expect(estimateTranslation(undefined, 60).total).toBe(14.5);
  expect(estimateTranslation(ref, 60, 1000).asrCredits).toBe(0);
  expect(estimateSpeech(ref, 'grok-tts', 2000)).toBe(50);
  expect(estimateSpeech(undefined, 'grok-tts', 1000)).toBe(4.5);
  expect(estimateSpeech({ models: [] }, 'grok-tts', 20)).toBe(0.09);
  expect(estimateSpeech(ref, 'tts-1', 1000)).toBe(15.69);
  expect(estimateSpeech({ models: [{ id: 'oc_masked', name: 'Grok TTS',
    price: { perMillionCharacters: 12000 } }] }, 'grok-tts', 1000)).toBe(12);
});

it('does not resume on a broadcast, foreign order or a payment under review', () => {
  expect(verifiedOrder({ type: 'order_completed', orderId: 'x' }, 'x')).toBeUndefined();
  const order = { status: 'completed', id: 'x' };
  expect(verifiedOrder({ order }, 'y')).toBeUndefined();
  expect(verifiedOrder({ order: { ...order, reviewRequired: true } }, 'x')).toBeUndefined();
  expect(verifiedOrder({ order }, 'x')).toBe('completed');
});

it('keeps original and dubbed audio mutually exclusive at unity gain', () => {
  expect(mixLevels(true)).toEqual({ original: 0, speech: 1 });
  expect(mixLevels(false)).toEqual({ original: 1, speech: 0 });
});

it('writes stereo PCM frames left first', async () => {
  const blob = encodePlanarFloat32ToWav([Float32Array.of(0.5, 2), Float32Array.of(-0.5, -2)], 48000);
  const view = new DataView(await blob.arrayBuffer());
  expect(view.getUint16(22, true)).toBe(2);
  expect(view.getUint32(24, true)).toBe(48000);
  expect(view.getUint32(40, true)).toBe(8);
  expect(Array.from({ length: 4 }, (_, i) => view.getInt16(44 + 2 * i, true))).toEqual([16384, -16384, 32767, -32768]);
});
