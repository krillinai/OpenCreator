export type Waveform = { peaks: number[]; duration: number; status: 'loading' | 'ready' | 'unavailable' };
export type WaveformMessage = { type: 'progress' | 'ready'; peaks: Uint8Array } | { type: 'fallback' | 'unavailable' };

export const waveformBins = (duration: number) => Math.min(4000, Math.max(240, Math.ceil(duration * 6)));

export function waveformAccumulator(duration: number) {
  const bins = waveformBins(duration);
  const energy = new Float64Array(bins);
  const count = new Uint32Array(bins);
  return {
    add(samples: Float32Array, timestamp: number, rate: number, length = samples.length) {
      const stride = Math.max(1, Math.floor(rate / 4000));
      for (let i = 0; i < length; i += stride) {
        const bin = Math.floor((timestamp + i / rate) * bins / duration);
        if (bin < 0 || bin >= bins) continue;
        energy[bin]! += samples[i]! ** 2;
        count[bin]!++;
      }
    },
    peaks: () => Uint8Array.from(energy, (sum, i) => Math.min(255, Math.round(255 * Math.sqrt(sum / (count[i] || 1)))))
  };
}

export async function fallbackWaveform(file: File, duration: number, signal: AbortSignal) {
  if (file.size > 80 * 1024 * 1024 || duration > 900 || typeof OfflineAudioContext === 'undefined') return;
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes);
  signal.throwIfAborted();
  const rms = waveformAccumulator(duration);
  rms.add(audio.getChannelData(0), 0, audio.sampleRate, Math.min(audio.length, Math.ceil(duration * audio.sampleRate)));
  return rms.peaks();
}
