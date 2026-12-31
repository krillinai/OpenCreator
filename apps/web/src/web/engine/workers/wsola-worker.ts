export interface StretchRequest {
  samples: Float32Array;
  sampleRate: number;
  tempo: number;
}

function findMatch(
  samples: Float32Array, reference: number, center: number, radius: number, hop: number, frame = 2 * hop
) {
  const min = Math.max(0, center - radius);
  const max = Math.min(samples.length - frame, center + radius);
  let best = center;
  let bestScore = -Infinity;
  // Coarse search, then refine to single-sample resolution. Prefer the expected
  // analysis position when several periods match equally well.
  const stride = Math.max(1, Math.floor(hop / 160));
  function score(position: number) {
    let cross = 0, energy = 0;
    for (let n = 0; n < hop; n += stride) {
      const x = samples[position + n] ?? 0;
      cross += (samples[reference + n] ?? 0) * x;
      energy += x * x;
    }
    const value = cross / Math.sqrt(energy + 1e-12);
    if (value > bestScore || (value === bestScore && Math.abs(position - center) < Math.abs(best - center))) {
      best = position;
      bestScore = value;
    }
  }
  score(center);
  for (let pos = min; pos <= max; pos += stride) score(pos);
  const coarse = best;
  for (let pos = Math.max(min, coarse - stride); pos <= Math.min(max, coarse + stride); pos++) score(pos);
  return best;
}

export function wsola({ samples, sampleRate, tempo }: StretchRequest): Float32Array<ArrayBuffer> {
  tempo = Math.max(0.90, Math.min(1.25, tempo));
  if (!samples.length) return samples.slice();
  const synthesisHop = Math.max(1, Math.round(sampleRate * 0.020));
  const frameLen = synthesisHop * 2;
  const analysisHop = Math.max(1, Math.round(synthesisHop * tempo));
  const searchRadius = Math.round(sampleRate * 0.015);
  const length = Math.max(1, Math.round(samples.length / tempo));
  const output = new Float32Array(length);
  const windowSum = new Float32Array(length);
  const window = Float32Array.from({ length: frameLen }, (_, n) =>
    0.5 * (1 - Math.cos(2 * Math.PI * n / frameLen)));
  const lastStart = Math.max(0, samples.length - frameLen);
  let previous = 0;
  for (let out = 0, input = 0; out < length; out += synthesisHop, input += analysisHop) {
    const remaining = length - out;
    const center = Math.min(lastStart, input);
    const tail = remaining <= frameLen;
    const anchor = Math.max(0, samples.length - remaining);
    // Phase-match the overlap, then smoothly return to the true last consonant.
    const start = !out ? 0 : tail ?
      findMatch(samples, previous + synthesisHop, anchor, Math.round(sampleRate * .004), synthesisHop, remaining) :
      findMatch(samples, previous + synthesisHop, center, searchRadius, synthesisHop);
    const count = Math.min(frameLen, remaining, samples.length - start);
    for (let n = 0; n < count; n++) {
      const weight = window[n] ?? 0;
      const pos = start + n + (tail ? (anchor - start) * n / Math.max(1, remaining - 1) : 0);
      const left = Math.floor(pos), frac = pos - left;
      const value = samples[left]! * (1 - frac) + (samples[left + 1] ?? 0) * frac;
      output[out + n] = (output[out + n] ?? 0) + value * weight;
      windowSum[out + n] = (windowSum[out + n] ?? 0) + weight;
    }
    previous = start;
    if (tail && count === remaining) break;
  }
  const fade = Math.max(1, Math.round(sampleRate * 0.005));
  for (let i = 0; i < length; i++) {
    const weight = windowSum[i];
    if (weight) output[i] = (output[i] ?? 0) * Math.min(1, i / fade, (length - 1 - i) / fade) / weight;
  }
  return output;
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = ({ data }: MessageEvent<StretchRequest>) => {
    const result = wsola(data);
    self.postMessage(result, { transfer: [result.buffer] });
  };
}
