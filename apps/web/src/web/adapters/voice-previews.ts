import type { VoiceChoice, VoiceModel } from '../engine/types.js';

const cache = new Map<VoiceModel, Promise<Record<string, string[]>>>();

export function fetchVoiceLanguages(model: VoiceModel) {
  const cached = cache.get(model);
  if (cached) return cached;
  const request = fetch(`/api/v1/voice-previews/languages?${new URLSearchParams({ model })}`, {
    credentials: 'omit', mode: 'same-origin'
  }).then(async res => {
    const voices = res.ok && (await res.json()).voices;
    if (!voices || typeof voices !== 'object' || Array.isArray(voices)) throw new Error('voices_unavailable');
    return Object.fromEntries(Object.entries(voices).map(([voice, languages]) => [
      voice, Array.isArray(languages)
        ? [...new Set(languages.filter((l): l is string => typeof l === 'string' && /^[a-z]{2,3}$/.test(l)))]
        : []
    ]));
  }).catch(err => {
    cache.delete(model);
    throw err;
  });
  cache.set(model, request);
  return request;
}

export function voicePreviewURL({ model, voiceId, language }: VoiceChoice) {
  return `/api/v1/voice-previews?${new URLSearchParams({ model, voice: voiceId, language })}`;
}
