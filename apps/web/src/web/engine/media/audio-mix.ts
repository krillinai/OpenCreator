import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import type { FittedDubbingSegment } from '../types.js';
import { wsola } from '../workers/wsola-worker.js';
import { speechGapSec } from './audio-fit.js';

export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

export function mixLevels(dubbed: boolean) {
  return dubbed ? { original: 0, speech: 1 } : { original: 1, speech: 0 };
}

// Normally the queue fits once in a worker. Reuse a boundary correction for
// restored takes and edits whose neighbours have changed since that fit.
const corrections = new WeakMap<Float32Array, { frames: number; samples: Float32Array }>();
function fitBoundary(segment: FittedDubbingSegment, frames: number) {
  const { samples, sampleRate } = segment;
  if (frames >= samples.length) return samples;
  const cached = corrections.get(samples);
  if (cached?.frames === frames) return cached.samples;
  const fitted = wsola({ samples, sampleRate, tempo: samples.length / frames });
  corrections.set(samples, { frames, samples: fitted });
  return fitted;
}

export function speechTimeline(segments: FittedDubbingSegment[], limit = Infinity) {
  const ordered = [...new Set(segments)].filter(t => !t.skipTts).sort((a, b) => a.actualStartSec - b.actualStartSec);
  const protectedTake = (t: FittedDubbingSegment) => t.naturalDurationMs <= 1.25 * t.borrowedWindowMs;
  const minimum = ordered.map(t => Math.ceil(t.samples.length * Math.max(1, t.speedFactor) / 1.25));
  // Work back from the media end so a capped take can borrow earlier slack.
  // In fully packed material reduce the gap before sacrificing speech.
  const speech = ordered.reduce((sum, t, i) => sum + (protectedTake(t) ? minimum[i]! / t.sampleRate : 0), 0);
  const gap = Math.max(0, Math.min(speechGapSec, (limit - speech) / Math.max(1, ordered.length - 1)));
  const latest: number[] = [];
  let deadline = limit;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const t = ordered[i]!;
    latest[i] = deadline - (protectedTake(t) ? minimum[i]! / t.sampleRate : 0);
    deadline = latest[i]! - gap;
  }
  let cursor = 0;
  return ordered.map((segment, i) => {
    const next = ordered[i + 1];
    const boundary = next ? Math.min(next.actualStartSec, latest[i + 1]!) : limit;
    const actualStartSec = Math.max(cursor, Math.min(segment.actualStartSec, latest[i]!));
    if (protectedTake(segment)) {
      const available = boundary - actualStartSec - (next ? gap : 0);
      const samples = fitBoundary(segment, Math.max(minimum[i]!, Math.round(available * segment.sampleRate)));
      const actualEndSec = actualStartSec + samples.length / segment.sampleRate;
      cursor = actualEndSec + gap;
      const speedFactor = Math.min(1.25, segment.speedFactor * segment.samples.length / samples.length);
      return { ...segment, actualStartSec, actualEndSec, samples, speedFactor };
    }
    // Only unresolved >1.25x overruns may fade at a collision.
    const actualEndSec = Math.max(actualStartSec, Math.min(boundary, actualStartSec + segment.samples.length / segment.sampleRate));
    const frames = Math.round((actualEndSec - actualStartSec) * segment.sampleRate);
    cursor = actualEndSec;
    if (frames >= segment.samples.length) return { ...segment, actualStartSec, actualEndSec };
    const fade = Math.max(1, Math.min(frames, Math.round(segment.sampleRate * 0.040)));
    const samples = segment.samples.slice(0, frames);
    for (let j = 0; j < fade; j++) samples[frames - 1 - j]! *= j / fade;
    return { ...segment, actualStartSec, actualEndSec, samples };
  }).filter(segment => segment.samples.length > 0);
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
  sampleRate?: number;
  signal?: AbortSignal;
}

function schedule(context: OfflineAudioContext, buffer: AudioBuffer, start: number, destination: AudioNode, end = Infinity) {
  if (start >= context.length / context.sampleRate || start + buffer.duration <= 0) return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(destination);
  source.start(Math.max(0, start), Math.max(0, -start));
  if (Number.isFinite(end)) source.stop(Math.max(0, end));
}

async function addOriginal(context: OfflineAudioContext, file: File, opts: MixInput, output: AudioNode) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return;
    const offset = opts.sourceAudioOffsetSec;
    if (!(await track.canDecode())) {
      schedule(context, await context.decodeAudioData(await file.arrayBuffer()), offset, output);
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
          if (block) schedule(context, block, blockStart, output);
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
    if (block) schedule(context, block, blockStart, output);
  } finally { input.dispose(); }
}

export async function mixDubbedAudioTrack(opts: MixInput) {
  opts.signal?.throwIfAborted();
  const { file, effectiveDurationSec, sourceAudioOffsetSec, segments, sampleRate = 48000 } = opts;
  const numberOfFrames = Math.ceil(effectiveDurationSec * sampleRate);
  const context = new OfflineAudioContext(2, numberOfFrames, sampleRate);
  const output = limiter(context);
  if (file && !segments.length) await addOriginal(context, file, opts, output);
  for (const segment of speechTimeline(segments, effectiveDurationSec - sourceAudioOffsetSec)) {
    const start = segment.actualStartSec + sourceAudioOffsetSec;
    if (start < effectiveDurationSec) schedule(context, speechBuffer(context, segment), start, output,
      segment.actualEndSec + sourceAudioOffsetSec);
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
