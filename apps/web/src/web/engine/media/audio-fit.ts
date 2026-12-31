import type { CueItem, FittedDubbingSegment } from '../types.js';
import type { StretchRequest } from '../workers/wsola-worker.js';
import type { PlanItem } from '../wasm/client.js';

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
  const guardPadSamples = Math.round(sampleRate * 0.010);
  const threshold = Math.pow(10, -35 / 20);
  const softPower = 10 ** (-55 / 10);
  const active: boolean[] = [];
  const full = { startSample: 0, endSample: samples.length, trimmed: false };
  let first = -1, last = 0, previous = -1;
  for (let pos = 0; pos < samples.length; pos += blockSamples) {
    const end = Math.min(samples.length, pos + blockSamples);
    let power = 0;
    for (let i = pos; i < end; i++) power += (samples[i] ?? 0) ** 2;
    active.push(power > softPower * (end - pos));
    if (power <= threshold ** 2 * (end - pos)) continue;
    // Two active frames separated by less than 50 ms confirm a speech region.
    // A lone click beyond continuous silence cannot move either boundary.
    if (previous >= 0 && pos - previous - blockSamples < 10 * blockSamples) {
      if (first < 0) first = previous;
      last = end;
    }
    previous = pos;
  }
  if (first < 0 || last <= first) return full;
  // Extend only from confirmed speech. Allow a stop closure before a quiet
  // consonant, but don't follow an isolated click or a distant noise burst.
  for (let i = Math.ceil(last / blockSamples); i < active.length && i * blockSamples - last <= .12 * sampleRate; i++) {
    if (active[i] && active[i + 1]) last = Math.min(samples.length, (i + 2) * blockSamples);
  }
  for (let i = first / blockSamples - 1; i > 0 && first - (i + 1) * blockSamples <= .12 * sampleRate; i--) {
    if (active[i] && active[i - 1]) first = (i - 1) * blockSamples;
  }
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

export async function measureDubbing(wav: Blob) {
  const { samples, sampleRate } = await decode(wav);
  const { startSample, endSample } = detectSpeechBoundsFloat32(samples, sampleRate);
  const trimmed = samples.slice(startSample, endSample);
  return { samples: trimmed, sampleRate, naturalDurationMs: trimmed.length / sampleRate * 1000 };
}

const quietPower = 10 ** (-45 / 10);

function shortenPauses(samples: Float32Array, rate: number, windowMs: number) {
  const frame = Math.max(1, Math.round(rate * .005));
  const guard = Math.round(rate * .055);
  const blend = Math.max(2, Math.round(rate * .010));
  const pauses: { start: number; removable: number }[] = [];
  let quietStart = -1, total = 0;
  for (let pos = 0; pos < samples.length; pos += frame) {
    const end = Math.min(pos + frame, samples.length);
    let power = 0;
    for (let i = pos; i < end; i++) power += samples[i]! ** 2;
    if (power < quietPower * (end - pos)) {
      if (quietStart < 0) quietStart = pos;
      continue;
    }
    // Only a pause bounded by speech on both sides can be shortened.
    if (quietStart > 0 && pos - quietStart > rate * .160) {
      const removable = pos - quietStart - 2 * guard - blend;
      pauses.push({ start: quietStart, removable });
      total += removable;
    }
    quietStart = -1;
  }
  if (!total) return samples;
  // Spread only the excess across pauses, retaining the original recording for refits.
  const remove = Math.min(total, samples.length - Math.round(windowMs * rate / 1000));
  const output = new Float32Array(samples.length - remove);
  let source = 0, removed = 0, capacity = 0;
  for (const { start, removable } of pauses) {
    capacity += removable;
    const cut = Math.round(remove * capacity / total) - removed;
    const join = start + guard + Math.floor((removable - cut) / 2);
    output.set(samples.subarray(source, join), source - removed);
    for (let i = 0; i < blend; i++) {
      const weight = i / (blend - 1);
      output[join - removed + i] = samples[join + i]! * (1 - weight) + samples[join + cut + i]! * weight;
    }
    source = join + cut + blend;
    removed += cut;
  }
  output.set(samples.subarray(source), source - removed);
  return output;
}

function fade(samples: Float32Array, rate: number) {
  const n = Math.max(1, Math.round(rate * 0.005));
  return samples.map((x, i) => x * Math.min(1, i / n, (samples.length - 1 - i) / n));
}

// Measure 5 ms frames, then apply one constant gain to the entire take.
export function normalizeSpeechRms(samples: Float32Array, sampleRate: number) {
  const frame = Math.max(1, Math.round(sampleRate * .005));
  let energy = 0, active = 0;
  for (let i = 0; i < samples.length; i += frame) {
    const end = Math.min(i + frame, samples.length);
    let power = 0;
    for (let j = i; j < end; j++) power += samples[j]! ** 2;
    if (power >= quietPower * (end - i)) {
      energy += power;
      active += end - i;
    }
  }
  if (!active) return samples;
  const gainDb = Math.max(-9, Math.min(9, -18 - 10 * Math.log10(energy / active)));
  const gain = 10 ** (gainDb / 20);
  return samples.map(value => Math.min(.95, Math.max(-.95, value * gain)));
}

export interface FitOptions {
  nextStartSec?: number;
  pending?: boolean;
  skipTts?: boolean;
  worker?: StretchWorker;
  cue: CueItem;
  text: string;
  wav: Blob;
  measured?: Awaited<ReturnType<typeof measureDubbing>>;
  plan?: Pick<PlanItem, 'speed_factor' | 'new_start' | 'new_end' | 'issue_state' | 'original_start' | 'original_end' | 'trail_borrow' | 'lead_borrow'>;
}

export const speechGapSec = .04;

export async function fitDubbingSegment({ cue, text, wav, worker, measured, plan, skipTts, pending, nextStartSec = Infinity }: FitOptions): Promise<FittedDubbingSegment> {
  const recording = measured ?? await measureDubbing(wav);
  const { samples: original, sampleRate } = recording;
  const actualStartSec = plan?.new_start ?? cue.startSec;
  const windowSec = plan ? plan.original_end - plan.original_start + (plan.lead_borrow ?? 0) +
    (plan.trail_borrow ?? 0) : cue.endSec - cue.startSec;
  // Subtracting large timestamps can put a nominal 1.10x take just over the limit.
  const borrowedWindowMs = Math.max(1, Math.round(windowSec * 1e6) / 1000);
  const raw = !pending && !skipTts && recording.naturalDurationMs > borrowedWindowMs * 1.05
    ? shortenPauses(original, sampleRate, borrowedWindowMs) : original;
  const naturalDurationMs = raw.length / sampleRate * 1000;
  const required = naturalDurationMs / borrowedWindowMs;
  const overrun = !skipTts && required > 1.10;
  // A cached speed may reflect the uncompressed take. Keep placement, not that stale speed.
  const planned = raw === original ? Math.max(.90, required, plan?.speed_factor ?? 1) : Math.max(1, required);
  // Keep the actual onset and the borrowing budget separate: placement can
  // move a line later. Reserve the gap in the original PCM's single WSOLA pass.
  const available = Math.max(.001, nextStartSec - actualStartSec - speechGapSec);
  const speedFactor = pending || skipTts ? 1 : Math.min(1.25, Math.max(planned, naturalDurationMs / 1000 / available));
  const samples = speedFactor === 1 ? fade(raw, sampleRate) :
    await stretch({ samples: raw.slice(), sampleRate, tempo: speedFactor }, worker);
  const actualEndSec = actualStartSec + samples.length / sampleRate;
  return {
    cueId: cue.id, text, spokenText: text, wav, actualStartSec, actualEndSec,
    naturalDurationMs, borrowedWindowMs, speedFactor, sampleRate, skipTts,
    samples: skipTts ? samples : normalizeSpeechRms(samples, sampleRate),
    status: pending ? 'pending_fit' : overrun ? 'needs_shorten' : 'ok'
  };
}
