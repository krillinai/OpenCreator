import { useEffect, useMemo, useState } from 'react';
import { fingerprintKey } from '../adapters/web-job-store.js';
import { fallbackWaveform, waveformBins, type Waveform, type WaveformMessage } from '../engine/media/waveform.js';
import type { TranslationSession } from './translation-session.js';

export function useWaveform(session: TranslationSession) {
  const { source: file, duration, id, adapters } = session;
  const store = adapters.history.jobStore;
  const key = file ? fingerprintKey(file) : session.project.fingerprintKey;
  const warm = session.waveform;
  const cachedWaveform = useMemo<Waveform | undefined>(() => {
    if (warm?.fingerprint === key && warm.duration === duration && warm.peaks.length === waveformBins(duration)) {
      return { status: 'ready', duration, peaks: Array.from(warm.peaks, n => n / 255) };
    }
  }, [warm, key, duration]);
  const [waveform, setWaveform] = useState<Waveform>({ status: 'loading', peaks: [], duration });
  useEffect(() => {
    if (cachedWaveform) return;
    const controller = new AbortController();
    const { signal } = controller;
    let worker: Worker | undefined;
    const stop = () => { worker?.terminate(); worker = undefined; };
    const unavailable = () => {
      stop();
      if (!signal.aborted) setWaveform({ status: 'unavailable', duration, peaks: [] });
    };
    if (!file || !duration) return unavailable();
    const publish = (peaks: Uint8Array, status: 'loading' | 'ready', cached = false) => {
      if (signal.aborted) return;
      setWaveform({ peaks: Array.from(peaks, n => n / 255), status, duration });
      if (status === 'ready') {
        stop();
        session.waveform = { fingerprint: key, duration, peaks };
        if (id && !cached) void store.saveWaveform(id, key, duration, peaks).catch(() => undefined);
      }
    };
    const fallback = () => {
      stop();
      if (!signal.aborted) void fallbackWaveform(file, duration, signal)
        .then(peaks => peaks ? publish(peaks, 'ready') : unavailable()).catch(unavailable);
    };
    setWaveform({ status: 'loading', duration, peaks: [] });
    void (async () => {
      const cached = id && await store.loadWaveform(id, key, duration).catch(() => undefined);
      if (signal.aborted) return;
      if (cached && cached.length === waveformBins(duration)) return publish(cached, 'ready', true);
      worker = new Worker(new URL('../engine/workers/waveform-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<WaveformMessage>) => {
        if (data.type === 'fallback') fallback();
        else if ('peaks' in data) publish(data.peaks, data.type === 'ready' ? 'ready' : 'loading');
        else unavailable();
      };
      worker.onerror = worker.onmessageerror = fallback;
      worker.postMessage({ file, duration });
    })().catch(fallback);
    return () => { controller.abort(); stop(); };
  }, [file, duration, id, store, session, key, cachedWaveform]);
  return cachedWaveform ?? waveform;
}
