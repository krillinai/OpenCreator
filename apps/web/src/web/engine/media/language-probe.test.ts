import { Blob as NativeBlob } from 'node:buffer';
import { afterEach, expect, it, vi } from 'vitest';
import { probeAudioLanguage } from '../../adapters/web-gateway-http.js';
import { languageProbeInput } from './extract-audio.js';

const { track, close, dispose } = vi.hoisted(() => ({
  track: { getLanguageCode: vi.fn(), canDecode: vi.fn(() => true), getFirstTimestamp: () => 0 },
  close: vi.fn(), dispose: vi.fn()
}));
vi.mock('mediabunny', () => ({
  ALL_FORMATS: [], BlobSource: class {},
  Input: class { dispose = dispose; getPrimaryAudioTrack = () => track; },
  AudioSampleSink: class {
    async *samples() {
      for (let i = 0; i < 14; i++) yield {
        timestamp: i, sampleRate: 48000, numberOfFrames: 48000, numberOfChannels: 2,
        copyTo: (out: Float32Array) => out.fill(i < 2 ? 0 : .5), close
      };
    }
  }
}));

const file = new File([], 'clip.mp4');
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each([['zho', 'zh'], ['eng', 'en'], ['jpn', 'ja']])('uses the container tag %s without decoding', async (tag, code) => {
  track.getLanguageCode.mockResolvedValue(tag);
  expect(await languageProbeInput(file, new AbortController().signal)).toBe(code);
  expect(track.canDecode).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledOnce();
});

it.each(['und', 'zxx', ''])('skips leading silence and bounds the 16 kHz mono PCM probe for %s', async tag => {
  vi.stubGlobal('Blob', NativeBlob);
  track.getLanguageCode.mockResolvedValue(tag);
  const wav = await languageProbeInput(file, new AbortController().signal) as Blob;
  const view = new DataView(await wav.arrayBuffer());
  expect(view.byteLength).toBe(320044);
  expect(view.getUint16(22, true)).toBe(1);
  expect(view.getUint32(24, true)).toBe(16000);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getInt16(44, true)).toBe(16384);
  expect(close).toHaveBeenCalledTimes(14);
  expect(dispose).toHaveBeenCalledOnce();
});

it('posts a single same-origin multipart file with the abort signal and no paid request', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ csrfToken: 'csrf' }))
    .mockResolvedValueOnce(Response.json({ language: 'zh' })));
  const signal = new AbortController().signal;
  expect(await probeAudioLanguage(new Blob(['wav'], { type: 'audio/wav' }), signal)).toBe('zh');
  expect(fetch).toHaveBeenLastCalledWith('/api/v1/models/language-probe', expect.objectContaining({
    method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': 'csrf' }, signal
  }));
  const body = vi.mocked(fetch).mock.calls[1]?.[1]?.body as FormData;
  expect([...body.keys()]).toEqual(['file']);
  expect(body.get('file')).toMatchObject({ name: 'probe.wav', type: 'audio/wav' });
});
