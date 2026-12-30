import type { CueItem, FittedDubbingSegment } from '../types.js';
import type { StretchRequest } from '../workers/wsola-worker.js';

class UnsupportedWavError extends Error {}

export function decodeWavMonoFloat32(wavBuffer: ArrayBuffer) {
  const view = new DataView(wavBuffer);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const tag = (i: number) => String.fromCharCode(...new Uint8Array(wavBuffer, i, 4));
  if (view.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('invalid_wav');
  let fmt = 0, data = 0, size = 0;
  let streaming = false;
  for (let pos = 12; pos + 8 <= view.byteLength;) {
    const bytes = u32(pos + 4);
    const chunk = tag(pos);
    // Streaming encoders leave the final PCM length unknown until EOF.
    if (chunk === 'data' && (bytes === 0x7fffffff || bytes === 0xffffffff || bytes === 0)) {
      data = pos + 8;
      streaming = true;
      break;
    }
    if (pos + 8 + bytes > view.byteLength) throw new Error('truncated_wav');
    if (chunk === 'fmt ' && bytes >= 16) fmt = pos + 8;
    if (chunk === 'data') { data = pos + 8; size = bytes; }
    pos += 8 + bytes + (bytes % 2);
  }
  if (!fmt || !data) throw new Error('missing_wav_data');
  const format = u16(fmt), channels = u16(fmt + 2), sampleRate = u32(fmt + 4), bits = u16(fmt + 14);
  if ((channels !== 1 && channels !== 2) || !(format === 1 && bits === 16 || format === 3 && bits === 32)) {
    throw new UnsupportedWavError();
  }
  const step = channels * bits / 8;
  if (streaming) {
    const remaining = view.byteLength - data;
    size = remaining - remaining % step;
  }
  if (!size) throw new Error('missing_wav_data');
  if (!sampleRate || size % step || u16(fmt + 12) !== step) throw new Error('invalid_wav_frame');
  const samples = new Float32Array(size / step);
  const read = (p: number) => bits === 16 ? view.getInt16(p, true) / 32768 : view.getFloat32(p, true);
  for (let i = 0, pos = data; i < samples.length; i++, pos += step) {
    samples[i] = channels === 1 ? read(pos) : (read(pos) + read(pos + bits / 8)) / 2;
  }
  return { samples, sampleRate };
}

let fallback: OfflineAudioContext | undefined;
async function decode(wav: Blob) {
  const bytes = await wav.arrayBuffer();
  try { return decodeWavMonoFloat32(bytes); }
  catch (err) {
    if (!(err instanceof UnsupportedWavError) || typeof OfflineAudioContext === 'undefined') throw err;
    fallback ??= new OfflineAudioContext(1, 1, 48000);
    const buffer = await fallback.decodeAudioData(bytes);
    const samples = new Float32Array(buffer.length);
    for (let i = 0; i < buffer.numberOfChannels; i++) {
      const channel = buffer.getChannelData(i);
      for (let j = 0; j < samples.length; j++) samples[j] = (samples[j] ?? 0) + (channel[j] ?? 0) / buffer.numberOfChannels;
    }
    return { samples, sampleRate: buffer.sampleRate };
  }
}

export function detectSpeechBoundsFloat32(samples: Float32Array, sampleRate: number) {
  const blockSamples = Math.max(1, Math.round(sampleRate * 0.005));
  const guardPadSamples = Math.round(sampleRate * 0.025);
  const threshold = Math.pow(10, -35 / 20);
  const full = { startSample: 0, endSample: samples.length, trimmed: false };
  let first = -1, last = 0;
  for (let pos = 0; pos < samples.length; pos += blockSamples) {
    const end = Math.min(samples.length, pos + blockSamples);
    let power = 0;
    for (let i = pos; i < end; i++) power += (samples[i] ?? 0) ** 2;
    if (power > threshold ** 2 * (end - pos)) {
      if (first < 0) first = pos;
      last = end;
    }
  }
  if (first < 0) return full;
  const startSample = first >= 10 * blockSamples ? first - guardPadSamples : 0;
  const endSample = samples.length - last >= 10 * blockSamples ? last + guardPadSamples : samples.length;
  if (endSample - startSample < sampleRate * 0.05) return full;
  return { startSample, endSample, trimmed: startSample > 0 || endSample < samples.length };
}

// A queue lane processes one line at a time and owns one lazy worker.
export class StretchWorker {
  private worker?: Worker;

  constructor(private readonly signal?: AbortSignal) {}

  async stretch(request: StretchRequest): Promise<Float32Array> {
    const { signal } = this;
    signal?.throwIfAborted();
    if (typeof Worker === 'undefined') return (await import('../workers/wsola-worker.js')).wsola(request);
    const worker = this.worker ??= new Worker(new URL('../workers/wsola-worker.js', import.meta.url), { type: 'module' });
    let abort: () => void;
    const result = new Promise<Float32Array>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onmessage = event => resolve(event.data);
      worker.onerror = worker.onmessageerror = () => reject(new Error('stretch_failed'));
      worker.postMessage(request, [request.samples.buffer]);
    });
    try { return await result; }
    catch (error) {
      this.dispose();
      throw error;
    } finally {
      signal?.removeEventListener('abort', abort!);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
    }
  }

  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
  }
}

async function stretch(request: StretchRequest, lane?: StretchWorker) {
  const worker = lane ?? new StretchWorker();
  try { return await worker.stretch(request); }
  finally { if (!lane) worker.dispose(); }
}

interface Take { text: string; wav: Blob }
export interface FitOptions extends Take {
  worker?: StretchWorker;
  cue: CueItem;
  nextCue?: CueItem;
  autoRewriteRemaining?: number;
  rewriteAndRedub?: (naturalDurationMs: number, windowMs: number) => Promise<Take | undefined>;
}

export async function fitDubbingSegment(options: FitOptions): Promise<FittedDubbingSegment> {
  const { cue, nextCue, rewriteAndRedub, autoRewriteRemaining = 1 } = options;
  const gap = nextCue ? nextCue.startSec - cue.endSec : 0;
  const extra = Math.min(0.25, Math.max(0, gap - 0.120));
  const borrowedWindowMs = (cue.endSec - cue.startSec + extra) * 1000;
  const { samples, sampleRate } = await decode(options.wav);
  const { startSample, endSample } = detectSpeechBoundsFloat32(samples, sampleRate);
  const trimmed = samples.slice(startSample, endSample);
  const naturalDurationMs = trimmed.length / sampleRate * 1000;
  const requiredSpeed = naturalDurationMs / Math.max(50, borrowedWindowMs);
  const tryRewrite = requiredSpeed > 1.12 && autoRewriteRemaining > 0 && rewriteAndRedub;
  if (tryRewrite) {
    const take = await tryRewrite(naturalDurationMs, borrowedWindowMs);
    if (take) {
      try {
        return await fitDubbingSegment({ ...options, ...take, autoRewriteRemaining: 0 });
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') throw error;
        // A malformed replacement must not discard the already decoded first take.
      }
    }
  }
  const tempo = requiredSpeed <= 1
    ? Math.max(0.92, Math.min(1, naturalDurationMs / Math.max(50, borrowedWindowMs - 225)))
    : Math.min(1.20, requiredSpeed);
  const speedFactor = Math.abs(tempo - 1) > 0.015 ? tempo : 1;
  return {
    cueId: cue.id, text: options.text, wav: options.wav, actualStartSec: cue.startSec,
    naturalDurationMs, borrowedWindowMs, speedFactor, sampleRate,
    status: tryRewrite || requiredSpeed > 1.20 ? 'needs_shorten' : 'ok',
    samples: speedFactor === 1 ? trimmed : await stretch({ samples: trimmed, sampleRate, tempo }, options.worker)
  };
}
