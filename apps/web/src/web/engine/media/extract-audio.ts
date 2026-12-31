import {
  ALL_FORMATS, AudioSample, AudioSampleSink, AudioSampleSource, BlobSource, BufferTarget,
  Input, Mp4OutputFormat, Output, type InputAudioTrack
} from 'mediabunny';

export interface ExtractedAudioChunk {
  index: number;
  startSec: number;
  durationSec: number;
  blob: Blob;
  filename: string;
  format: 'aac' | 'wav';
  skippedSilent: boolean;
}

type AudioProgressLabel = 'decoding_audio' | 'encoding_audio' | 'encoding_wav';

export interface ExtractAudioOptions {
  file: File;
  maxDurationSec?: number;
  onProgress?: (ratio: number, label: AudioProgressLabel) => void;
  signal?: AbortSignal;
}

export class NoAudioTrackError extends Error {
  constructor() {
    super('no_audio_track');
    this.name = 'NoAudioTrackError';
  }
}

const profiles = [
  { sampleRate: 24000, bitrate: 64000 },
  { sampleRate: 16000, bitrate: 32000 },
  { sampleRate: 16000, bitrate: 0 }
];
const maxBytes = 20 * 1024 * 1024;

function energy(samples: Float32Array, start: number, end: number) {
  let sum = 0;
  for (let i = start; i < end; i++) sum += (samples[i] ?? 0) ** 2;
  return sum / (end - start);
}

export function isSilent(samples: Float32Array, sampleRate: number) {
  const frame = Math.max(1, Math.round(sampleRate * 0.05));
  let active = 0, peak = 0;
  for (let start = 0; start < samples.length; start += frame) {
    const end = Math.min(start + frame, samples.length);
    if (energy(samples, start, end) > 10 ** (-42 / 10)) active++;
    for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs((samples[i] ?? 0)));
  }
  return peak < 10 ** (-45 / 20) || active < Math.ceil(samples.length / frame) * 0.005;
}

export function silenceCut(samples: Float32Array, sampleRate: number, nominal: number) {
  const frame = Math.max(1, Math.round(sampleRate * 0.05));
  const end = Math.min(samples.length, nominal + 5 * sampleRate);
  const start = Math.max(0, nominal - 5 * sampleRate);
  let best = Math.min(end, nominal), lowest = Infinity;
  for (let pos = start; pos + frame <= end; pos += frame) {
    const power = energy(samples, pos, pos + frame);
    const midpoint = pos + Math.floor(frame / 2);
    if (power < lowest || (power === lowest && Math.abs(midpoint - nominal) < Math.abs(best - nominal))) {
      lowest = power;
      best = midpoint;
    }
  }
  return best;
}

export function encodeMonoWav(samples: Float32Array, sampleRate: number) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  function tag(pos: number, name: string) {
    for (let i = 0; i < 4; i++) view.setUint8(pos + i, name.charCodeAt(i));
  }
  tag(0, 'RIFF');
  view.setUint32(4, view.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round((samples[i] ?? 0) * 32768))), true);
  }
  return new Blob([view], { type: 'audio/wav' });
}

async function encodeAac(samples: Float32Array, sampleRate: number, bitrate: number,
  progress: (ratio: number) => void, signal?: AbortSignal) {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new AudioSampleSource({ codec: 'aac', bitrate });
  output.addAudioTrack(source);
  try {
    await output.start();
    for (let i = 0; i < samples.length; i += 16384) {
      signal?.throwIfAborted();
      const sample = new AudioSample({
        format: 'f32-planar', sampleRate, numberOfChannels: 1,
        data: samples.subarray(i, i + 16384), timestamp: i / sampleRate
      });
      try { await source.add(sample); } finally { sample.close(); }
      if (i + 16384 < samples.length) progress((i + 16384) / samples.length);
    }
    await output.finalize();
    return new Blob([target.buffer!], { type: 'audio/mp4' });
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  }
}

// Place decoded frames on the source timeline. Absolute offsets avoid rounding
// drift at packet boundaries and preserve gaps in discontinuous tracks.
async function readMono(
  track: InputAudioTrack, start: number, frames: number, rate: number,
  progress: (ratio: number) => void, signal?: AbortSignal
) {
  const mono = new Float32Array(frames);
  const sink = new AudioSampleSink(track);
  for await (const sample of sink.samples(start, start + frames / rate)) {
    try {
      signal?.throwIfAborted();
      const offset = (sample.timestamp - start) * rate;
      const ratio = sample.sampleRate / rate;
      const last = Math.min(frames, Math.round(offset + sample.numberOfFrames / ratio));
      const plane = new Float32Array(sample.numberOfFrames);
      for (let channel = 0; channel < sample.numberOfChannels; channel++) {
        sample.copyTo(plane, { format: 'f32-planar', planeIndex: channel });
        for (let i = Math.max(0, Math.round(offset)); i < last; i++) {
          const left = Math.max(0, Math.floor((i - offset) * ratio));
          const right = Math.min(plane.length, Math.max(left + 1, Math.floor((i + 1 - offset) * ratio)));
          let sum = 0;
          for (let j = left; j < right; j++) sum += plane[j] ?? 0;
          if (right > left) mono[i] = (mono[i] ?? 0) + sum / ((right - left) * sample.numberOfChannels);
        }
      }
      if (last > 0) progress(last / frames);
    } finally { sample.close(); }
  }
  return mono;
}

export async function languageProbeInput(file: File, signal: AbortSignal) {
  signal.throwIfAborted();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const dispose = () => input.dispose();
  signal.addEventListener('abort', dispose, { once: true });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return;
    const code = (await track.getLanguageCode()).trim().toLowerCase();
    if (/^[a-z]{2,3}$/.test(code) && code !== 'und' && code !== 'zxx') {
      return new Intl.Locale(code).language;
    }
    if (!await track.canDecode()) return;
    const rate = 16_000;
    // Only scan the opening 20 seconds. Use the actual decoded extent for short clips.
    const frames = rate * 20;
    let end = 0;
    const mono = await readMono(track, await track.getFirstTimestamp(), frames, rate,
      ratio => { end = Math.round(ratio * frames); }, signal);
    signal.throwIfAborted();
    const window = rate / 20;
    for (let i = 0; i < end; i += window) {
      if (energy(mono, i, Math.min(i + window, end)) > 10 ** (-42 / 10)) {
        return encodeMonoWav(mono.subarray(i, Math.min(end, i + rate * 10)), rate);
      }
    }
  } finally {
    signal.removeEventListener('abort', dispose);
    if (!signal.aborted) dispose();
  }
}

async function decodeFallback(file: File) {
  const context = new AudioContext({ sampleRate: 16000 });
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    const mono = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const plane = buffer.getChannelData(channel);
      for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) + (plane[i] ?? 0) / buffer.numberOfChannels;
    }
    return mono;
  } finally { await context.close(); }
}

export async function extractAudio({ file, maxDurationSec, onProgress, signal }: ExtractAudioOptions) {
  signal?.throwIfAborted();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new NoAudioTrackError();
    const firstAudioPtsSec = await track.getFirstTimestamp();
    const duration = Math.min(
      await track.computeDuration() - firstAudioPtsSec,
      (maxDurationSec ?? Infinity) - Math.max(0, firstAudioPtsSec)
    );
    const chunks: ExtractedAudioChunk[] = [];
    if (duration <= 0) return { chunks, firstAudioPtsSec };
    const fallback = await track.canDecode() ? undefined : await decodeFallback(file);
    let startSec = 0;
    let lastUpdate = -Infinity, reported = 0;
    function report(ratio: number, label: AudioProgressLabel, force = false) {
      if (!onProgress || ratio < reported) return;
      const now = performance.now();
      if (!force && now - lastUpdate < 150) return;
      lastUpdate = now;
      reported = Math.min(1, ratio);
      onProgress(reported, label);
    }
    for (const { bitrate, sampleRate } of profiles) {
      signal?.throwIfAborted();
      if (bitrate) {
        if (fallback || typeof AudioEncoder === 'undefined') continue;
        const supported = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2', numberOfChannels: 1, sampleRate, bitrate
        }).catch(() => null);
        if (!supported?.supported) continue;
      }
      const limit = (bitrate ? 1200 : 600) * sampleRate;
      const total = Math.floor(duration * sampleRate + 1e-6);
      while (Math.round(startSec * sampleRate) < total) {
        signal?.throwIfAborted();
        const offset = Math.round(startSec * sampleRate);
        const remaining = total - offset;
        const count = Math.min(limit, remaining);
        const decoded = (ratio: number) => report((offset + count * 0.7 * ratio) / total, 'decoding_audio');
        const samples = fallback ? fallback.subarray(offset, offset + count) :
          await readMono(track, startSec + firstAudioPtsSec, count, sampleRate, decoded, signal);
        if (!samples.length) break;
        let cut = remaining > limit ? silenceCut(samples, sampleRate, limit) : samples.length;
        const encoded = (ratio: number) => report((offset + cut * (0.7 + 0.3 * ratio)) / total,
          bitrate ? 'encoding_audio' : 'encoding_wav', ratio === 0);
        let blob: Blob;
        try {
          for (;;) {
            const slice = samples.subarray(0, cut);
            encoded(0);
            blob = bitrate ? await encodeAac(slice, sampleRate, bitrate, encoded, signal) : encodeMonoWav(slice, sampleRate);
            if (blob.size <= maxBytes) break;
            cut = Math.floor(cut / 2);
            if (!cut) throw new Error('audio_chunk_too_large');
          }
        } catch (err) {
          signal?.throwIfAborted();
          if (!bitrate) throw err;
          break; // Retry only the unfinished portion with the next profile.
        }
        signal?.throwIfAborted();
        const index = chunks.length;
        const durationSec = cut / sampleRate;
        chunks.push({
          index, startSec, durationSec, blob, filename: `chunk-${index}.${bitrate ? 'm4a' : 'wav'}`,
          format: bitrate ? 'aac' : 'wav', skippedSilent: isSilent(samples.subarray(0, cut), sampleRate)
        });
        startSec += durationSec;
        report((offset + cut) / total, bitrate ? 'encoding_audio' : 'encoding_wav', true);
      }
      if (duration - startSec < 1 / sampleRate || !bitrate) break;
    }
    return { chunks, firstAudioPtsSec };
  } finally { input.dispose(); }
}
