import { useEffect, useRef, useState } from 'react';
import type { WebAdapters } from '../adapters/web-adapters.js';
import { probeAudioLanguage } from '../adapters/web-gateway-http.js';
import { fingerprintKey } from '../adapters/web-job-store.js';
import { parseSrt } from '../engine/subtitle/srt.js';
import { languageFromScript } from '../engine/wasm/translation.js';

async function probe(file: File, adapters: WebAdapters, signal: AbortSignal) {
  if (/\.srt$/i.test(file.name)) {
    const text = await file.slice(0, 16_384).text();
    signal.throwIfAborted();
    return languageFromScript(parseSrt(text).filter(cue => !cue.secondary).map(cue => cue.primary).join(''));
  }
  const engine = await adapters.loadEngine();
  const sample = await engine.languageProbeInput(file, signal);
  signal.throwIfAborted();
  return typeof sample === 'string' || !sample ? sample : probeAudioLanguage(sample, signal);
}

type Probe = {
  controller: AbortController;
  begin?: () => void;
  language?: string;
  pending?: Promise<void>;
  timer?: number;
};

export function useLanguageProbe(file: File | undefined, adapters: WebAdapters, { deferUntilSubmit = false } = {}) {
  const cache = useRef(new Map<string, string>());
  const current = useRef<Probe | undefined>(undefined);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    setChecking(false);
    if (!file) return;
    const key = fingerprintKey(file);
    const entry: Probe = { controller: new AbortController(), language: cache.current.get(key) };
    current.current = entry;
    const { signal } = entry.controller;
    if (!entry.language) entry.begin = () => {
      entry.begin = undefined;
      entry.pending = probe(file, adapters, signal).catch(() => undefined).then(language => {
        if (!signal.aborted && language) {
          entry.language = language;
          cache.current.set(key, language);
        }
        entry.pending = undefined;
      });
    };
    if (!deferUntilSubmit) entry.begin?.();
    return () => {
      clearTimeout(entry.timer);
      current.current = undefined;
      entry.controller.abort();
    };
  }, [file, adapters, deferUntilSubmit]);

  function check(ready: (language?: string) => void) {
    const entry = current.current;
    entry?.begin?.();
    if (!entry?.pending) return ready(entry?.language);
    if (entry.timer !== undefined) return;
    setChecking(true);
    const finish = () => {
      if (current.current !== entry || entry.timer === undefined) return;
      clearTimeout(entry.timer);
      entry.timer = undefined;
      setChecking(false);
      ready(entry.language);
    };
    entry.timer = window.setTimeout(() => {
      entry.controller.abort();
      finish();
    }, 1500);
    void entry.pending.then(finish);
  }
  return { checking, check };
}
