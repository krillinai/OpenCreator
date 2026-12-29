import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import type { FittedDubbingSegment, ProjectState } from '../types.js';

export type OriginalVolume = ProjectState['originalVolume'];
export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

export function mixLevels(volume: OriginalVolume, dubbed: boolean) {
  return { original: dubbed ? volume : 1, speech: volume === 1 ? 0 : 1 };
}

export function speechBuffer(context: BaseAudioContext, segment: FittedDubbingSegment) {
  const buffer = context.createBuffer(1, segment.samples.length, segment.sampleRate);
  buffer.getChannelData(0).set(segment.samples);
  return buffer;
}

export function limiter(context: BaseAudioContext) {
  const node = context.createDynamicsCompressor();
  node.threshold.value = -2;
  node.knee.value = 3;
  node.ratio.value = 16;
  node.attack.value = 0.002;
  node.release.value = 0.12;
  node.connect(context.destination);
  return node;
}

export interface MixInput {
  file?: File;
  effectiveDurationSec: number;
  sourceAudioOffsetSec: number;
  segments: FittedDubbingSegment[];
  originalVolume: OriginalVolume;
  sampleRate?: number;
  signal?: AbortSignal;
}

function schedule(context: OfflineAudioContext, buffer: AudioBuffer, start: number, destination: AudioNode) {
  if (start >= context.length / context.sampleRate || start + buffer.duration <= 0) return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(destination);
  source.start(Math.max(0, start), Math.max(0, -start));
}

async function addOriginal(context: OfflineAudioContext, file: File, opts: MixInput, gain: GainNode) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return;
    const offset = opts.sourceAudioOffsetSec;
    if (!(await track.canDecode())) {
      schedule(context, await context.decodeAudioData(await file.arrayBuffer()), offset, gain);
      return;
    }
    const first = await track.getFirstTimestamp();
    const sink = new AudioSampleSink(track);
    // Group decoder packets to avoid retaining tens of thousands of Web Audio nodes.
    let block: AudioBuffer | undefined;
    let blockStart = 0;
    for await (const sample of sink.samples(first, first + opts.effectiveDurationSec - offset)) {
      try {
        opts.signal?.throwIfAborted();
        const start = sample.timestamp - first + offset;
        const rate = sample.sampleRate;
        const channels = Math.min(2, sample.numberOfChannels);
        let pos = Math.round((start - blockStart) * rate);
        if (!block || block.sampleRate !== rate || block.numberOfChannels !== channels ||
            pos < 0 || pos + sample.numberOfFrames > block.length) {
          if (block) schedule(context, block, blockStart, gain);
          blockStart = start;
          block = context.createBuffer(channels, Math.max(rate * 2, sample.numberOfFrames), rate);
          pos = 0;
        }
        for (let i = 0; i < channels; i++) {
          sample.copyTo(block.getChannelData(i).subarray(pos, pos + sample.numberOfFrames), {
            planeIndex: i, format: 'f32-planar'
          });
        }
      } finally { sample.close(); }
    }
    if (block) schedule(context, block, blockStart, gain);
  } finally { input.dispose(); }
}

export async function mixDubbedAudioTrack(opts: MixInput) {
  opts.signal?.throwIfAborted();
  const { file, effectiveDurationSec, sourceAudioOffsetSec, segments, sampleRate = 48000 } = opts;
  const numberOfFrames = Math.ceil(effectiveDurationSec * sampleRate);
  const context = new OfflineAudioContext(2, numberOfFrames, sampleRate);
  const output = limiter(context);
  const levels = mixLevels(opts.originalVolume, segments.length > 0);
  if (file && levels.original) {
    const gain = context.createGain();
    gain.gain.value = levels.original;
    gain.connect(output);
    await addOriginal(context, file, opts, gain);
  }
  if (levels.speech) for (const segment of segments) {
    const start = segment.actualStartSec + sourceAudioOffsetSec;
    if (start < effectiveDurationSec) schedule(context, speechBuffer(context, segment), start, output);
  }
  opts.signal?.throwIfAborted();
  const rendered = await context.startRendering();
  opts.signal?.throwIfAborted();
  const channels: Stereo = [rendered.getChannelData(0).slice(), rendered.getChannelData(1).slice()];
  return { channels, sampleRate, numberOfFrames };
}

export function encodePlanarFloat32ToWav([left, right]: Stereo, sampleRate: number): Blob {
  const header = new DataView(new ArrayBuffer(44));
  const tag = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) header.setUint8(at + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  header.setUint32(4, 36 + left.length * 4, true);
  tag(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 2, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 4, true);
  header.setUint16(32, 4, true);
  header.setUint16(34, 16, true);
  tag(36, 'data');
  header.setUint32(40, left.length * 4, true);
  const pcm = new DataView(new ArrayBuffer(left.length * 4));
  const quantize = (x: number) => Math.max(-32768, Math.min(32767, Math.round(x * 32768)));
  for (let i = 0; i < left.length; i++) {
    pcm.setInt16(i * 4, quantize(left[i] ?? 0), true);
    pcm.setInt16(i * 4 + 2, quantize(right[i] ?? 0), true);
  }
  return new Blob([header, pcm], { type: 'audio/wav' });
}
