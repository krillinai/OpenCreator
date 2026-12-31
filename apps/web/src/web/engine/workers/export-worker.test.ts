import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Packet = { timestamp: number; duration: number };
type Frame = Packet & { close: ReturnType<typeof vi.fn>; draw: ReturnType<typeof vi.fn> };
type Audio = { numberOfFrames: number; timestamp: number; data: Float32Array };
type Video = { packet?: Packet; meta?: { decoderConfig: { codec: string } }; timestamp?: number; duration?: number };
type Target = { stream: WritableStream };
const fixture = vi.hoisted(() => ({
  track: { getCodec: (): string => 'avc' }, audioCodec: '', bitrate: 0, fastStart: '',
  packets: [] as Packet[], frames: [] as Frame[], video: [] as Video[], audio: [] as Audio[],
  range: [] as number[], canvas: { width: 0, height: 0 }, drawImage: vi.fn(), fillText: vi.fn(),
  writable: { close: vi.fn(), write: vi.fn(), abort: vi.fn() },
  canceled: vi.fn(), disposed: vi.fn(), closed: vi.fn(), audioClosed: vi.fn(), post: vi.fn()
}));

vi.mock('mediabunny', () => ({
  ALL_FORMATS: [],
  Input: class { getPrimaryVideoTrack() { return fixture.track; } dispose() { fixture.disposed(); } },
  BlobSource: class {},
  AudioSample: class {
    constructor(public data: Audio) {}
    close() { fixture.closed(); }
  },
  AudioSampleSource: class {
    constructor(config: { codec: string; bitrate: number }) { fixture.audioCodec = config.codec; fixture.bitrate = config.bitrate; }
    async add(sample: { data: Audio }) { fixture.audio.push(sample.data); }
    close = vi.fn();
  },
  EncodedPacketSink: class { packets() { return fixture.packets; } },
  EncodedVideoPacketSource: class {
    async add(packet: Packet, meta: Video['meta']) { fixture.video.push({ packet, meta }); }
    close = vi.fn();
  },
  VideoSampleSink: class {
    samples(start: number, end: number) { fixture.range = [start, end]; return fixture.frames; }
  },
  CanvasSource: class {
    constructor(canvas: typeof fixture.canvas) { fixture.canvas = canvas; }
    async add(timestamp: number, duration: number) { fixture.video.push({ timestamp, duration }); }
    close = vi.fn();
  },
  Quality: class {},
  Output: class {
    state = 'pending';
    target: Target;
    constructor({ target }: { target: Target }) { this.target = target; }
    addVideoTrack = vi.fn();
    addAudioTrack = vi.fn();
    async start() { this.state = 'started'; }
    async cancel() { fixture.canceled(); this.state = 'canceled'; }
    async finalize() {
      const writer = this.target.stream.getWriter();
      await writer.write({ type: 'write', position: 0, data: new Uint8Array(1) });
      await writer.close();
      this.state = 'finalized';
    }
  },
  Mp4OutputFormat: class { constructor(options: { fastStart: string }) { fixture.fastStart = options.fastStart; } },
  WebMOutputFormat: class {},
  StreamTarget: class { constructor(public stream: WritableStream) {} },
  BufferTarget: class {}
}));

beforeEach(async () => {
  vi.resetModules();
  const track = {
    getRotation: () => 90, getFlip: () => false, getCodec: () => 'avc',
    getDecoderConfig: () => ({ codec: 'avc1.42' }), canDecode: () => true,
    getDisplayWidth: () => 1081, getDisplayHeight: () => 1921,
    getCodedWidth: () => 1921, getCodedHeight: () => 1081
  };
  const packet = (timestamp: number) => ({ timestamp, duration: 0.02, clone: (changes: Partial<Packet>) => ({ timestamp, ...changes }) });
  const writable = { close: vi.fn(), write: vi.fn(), abort: vi.fn().mockResolvedValue(undefined) };
  const frame = (timestamp: number) => ({ timestamp, duration: 0, close: vi.fn(), draw: vi.fn() });
  Object.assign(fixture, {
    track, writable, packets: [packet(0), packet(0.02), packet(0.03)], frames: [frame(0), frame(0.02), frame(0.03)],
    audio: [], video: [], canceled: vi.fn(), disposed: vi.fn(), closed: vi.fn(), audioClosed: vi.fn()
  });
  vi.stubGlobal('AudioData', class {
    constructor(init: Audio) { Object.assign(this, init); }
    close() { fixture.audioClosed(); }
  });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return { canvas: this, fillRect: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
        measureText: () => ({ width: 80 }), strokeText: vi.fn(), fillText: fixture.fillText, drawImage: fixture.drawImage };
    }
  });
  vi.stubGlobal('self', { postMessage: fixture.post.mockReset(), location: window.location });
  await import('./export-worker.js');
});

afterEach(() => vi.unstubAllGlobals());

async function run(overrides = {}) {
  const job = {
    file: {}, fileHandle: { createWritable: () => fixture.writable }, estimatedFps: 30,
    mode: 'stream-copy-dub', container: 'mp4', effectiveDurationSec: 0.025, cues: [],
    channels: [new Float32Array(2400).fill(1), new Float32Array(2400).fill(-1)], ...overrides
  };
  self.onmessage?.(new MessageEvent('message', { data: { type: 'start', job } }));
  await vi.waitFor(() => expect(fixture.post.mock.calls.at(-1)?.[0].type).toMatch(/done|error/));
  return fixture.post.mock.calls.at(-1)?.[0];
}

it('clips the last video packet, sends decoder config once and encodes stereo planar audio in microseconds', async () => {
  expect((await run()).type).toBe('done');
  expect(fixture.fastStart).toBe('fragmented');
  expect(fixture.video).toHaveLength(2);
  expect(fixture.video[0]?.meta?.decoderConfig.codec).toBe('avc1.42');
  expect(fixture.video[1]?.meta).toBeUndefined();
  expect(fixture.video[1]?.packet?.duration).toBeCloseTo(0.005);
  expect(fixture.audioCodec).toBe('aac');
  expect(fixture.bitrate).toBe(192_000);
  expect(fixture.audio.map(a => [a.numberOfFrames, a.timestamp])).toEqual([[1024, 0], [176, 21333]]);
  expect(fixture.audio[1]?.data[175]).toBe(1);
  expect(fixture.audio[1]?.data[176]).toBe(-1);
  expect(fixture.closed).toHaveBeenCalledTimes(2);
  expect(fixture.audioClosed).toHaveBeenCalledTimes(2);
  expect(fixture.writable.close).toHaveBeenCalledOnce();
  expect(fixture.writable.abort).not.toHaveBeenCalled();
  expect(fixture.disposed).toHaveBeenCalled();
});

it('burns rotated frames at even dimensions and honors the lower supported bitrate', async () => {
  expect((await run({ mode: 'burn-in-dub', aacBitrate: 128_000 })).type).toBe('done');
  expect(fixture.bitrate).toBe(128_000);
  expect(fixture.range).toEqual([0, 0.025]);
  expect(fixture.canvas.height).toBe(1920);
  expect(fixture.canvas.width % 2).toBe(0);
  expect(fixture.video).toHaveLength(2);
  expect(fixture.video[1]?.duration).toBeCloseTo(0.005);
  fixture.frames.forEach(frame => expect(frame.close).toHaveBeenCalledOnce());
  expect(fixture.frames[2]?.draw).not.toHaveBeenCalled();
});

it('loads the local Inter face and composites a single transparent caption across frames', async () => {
  const add = vi.fn();
  const load = vi.fn().mockResolvedValue({ family: 'Inter Variable' });
  vi.stubGlobal('FontFace', class { load = load; });
  Object.assign(self, { fonts: { add } });
  const cues = [{ id: 'one', startSec: 0, endSec: 1, primary: 'One', secondary: '' }];
  expect((await run({ mode: 'burn-in-dub', cues, style: { fontFamily: 'sans' } })).type).toBe('done');
  expect(add).toHaveBeenCalledExactlyOnceWith({ family: 'Inter Variable' });
  expect(fixture.fillText).toHaveBeenCalledOnce();
  expect(fixture.drawImage).toHaveBeenCalledTimes(2);
  expect(fixture.drawImage.mock.calls[0]?.[0]).not.toBe(fixture.canvas);
});

it('uses Opus for copied VP9 and discards failed writes', async () => {
  fixture.track.getCodec = () => 'vp9';
  fixture.writable.write.mockRejectedValue(new Error('disk full'));
  expect(await run({ container: 'webm' })).toMatchObject({ type: 'error', message: 'export_failed' });
  expect(fixture.audioCodec).toBe('opus');
  expect(fixture.writable.abort).toHaveBeenCalledOnce();
  expect(fixture.writable.close).not.toHaveBeenCalled();
  expect(fixture.canceled).toHaveBeenCalledOnce();
});

it('does not commit canceled stream targets even if canceled during finalization', async () => {
  fixture.writable.write.mockImplementation(() => self.onmessage?.(new MessageEvent('message', { data: { type: 'cancel' } })));
  expect(await run()).toMatchObject({ type: 'error', aborted: true });
  expect(fixture.writable.abort).toHaveBeenCalledOnce();
  expect(fixture.writable.close).not.toHaveBeenCalled();
});
