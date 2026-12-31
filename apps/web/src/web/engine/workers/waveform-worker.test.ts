import { afterEach, expect, it, vi } from 'vitest';
import { fallbackWaveform, waveformAccumulator, waveformBins } from '../media/waveform.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('mediabunny');
});

it('bounds the RMS buffers independently of duration and samples at 4 kHz in video time', () => {
  expect([1, 100.1, 3600].map(waveformBins)).toEqual([240, 601, 4000]);
  const rms = waveformAccumulator(1);
  rms.add(new Float32Array([.5, 1, -.5, 1]), .5, 8000);
  rms.add(new Float32Array([1]), -1, 8000);
  rms.add(new Float32Array([1]), 1, 8000);
  expect(rms.peaks()[120]).toBe(128);
  expect(rms.peaks().filter(Boolean)).toHaveLength(1);
});

it('releases frames, publishes progressively, and asks for fallback only when needed', async () => {
  const close = vi.fn(), dispose = vi.fn(), postMessage = vi.fn();
  const track = { canDecode: vi.fn(() => true), getFirstTimestamp: () => 0 };
  vi.stubGlobal('self', { postMessage });
  vi.doMock('mediabunny', () => ({
    ALL_FORMATS: [], BlobSource: class {},
    Input: class { dispose = dispose; getPrimaryAudioTrack = () => track; },
    AudioSampleSink: class {
      async *samples() {
        for (let i = 0; i < 10; i++) yield {
          timestamp: i / 10, sampleRate: 48000, numberOfFrames: 4800,
          copyTo: (out: Float32Array) => out.fill(.5), close
        };
      }
    }
  }));
  await import('./waveform-worker.js');
  const start = () => self.onmessage!(new MessageEvent('message', { data: { file: new File([], 'a'), duration: 1 } }));
  start();
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  expect(close).toHaveBeenCalledTimes(10);
  expect(postMessage.mock.calls.filter(([m]) => m.type === 'progress')).toHaveLength(7);
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'ready', peaks: new Uint8Array(240).fill(128) });
  track.canDecode.mockReturnValue(false);
  start();
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(2));
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'fallback' });
});

it('never reads oversized inputs on the main thread and limits fallback to 8 kHz', async () => {
  const controller = new AbortController();
  const arrayBuffer = vi.fn(async () => new ArrayBuffer(4));
  const file = { size: 80 * 1024 * 1024, arrayBuffer } as unknown as File;
  const create = vi.fn();
  vi.stubGlobal('OfflineAudioContext', class {
    constructor(...args: number[]) { create(...args); }
    decodeAudioData = async () => ({ length: 1, sampleRate: 8000, getChannelData: () => new Float32Array([1]) });
  });
  expect(await fallbackWaveform(file, 901, controller.signal)).toBeUndefined();
  expect(await fallbackWaveform({ ...file, size: file.size + 1 }, 1, controller.signal)).toBeUndefined();
  expect(arrayBuffer).not.toHaveBeenCalled();
  expect((await fallbackWaveform(file, 900, controller.signal))?.[0]).toBe(255);
  expect(create).toHaveBeenCalledWith(1, 1, 8000);
});
