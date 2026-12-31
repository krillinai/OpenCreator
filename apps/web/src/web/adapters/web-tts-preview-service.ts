import type { TtsVoice, VoiceChoice, VoiceModel } from '../engine/types/voice.js';
import type { CreatorTtsPreviewRequest, CreatorTtsProvider, CreatorTtsVoicesResponse } from '@opencreator/protocol';
import { gatewayModelDisplayName } from '@opencreator/protocol';
import { fetchVoiceLanguages, voicePreviewURL } from './voice-previews.js';

type Fields = Record<string, unknown>;
const object = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown) => typeof value === 'string' ? value : undefined;
const strings = (value: unknown) => Array.isArray(value)
  ? value.filter((item): item is string => typeof item === 'string') : undefined;

function localized<T>(value: unknown, parse: (raw: unknown) => T | undefined) {
  const result: Record<string, T> = {};
  for (const [key, raw] of Object.entries(object(value) ? value : { en: value })) {
    const item = parse(raw);
    if (item !== undefined) result[key] = item;
  }
  return Object.keys(result).length ? result : undefined;
}

const cache = new Map<VoiceModel, Promise<TtsVoice[]>>();
let catalog: Promise<Fields[]> | undefined;

function loadCatalog() {
  return catalog ??= fetch('/api/v1/models/catalog?sizeLabels=1', { credentials: 'omit', mode: 'same-origin', signal: AbortSignal.timeout(5000) })
    .then(async response => {
      const data = response.ok && await response.json();
      if (!Array.isArray(data?.models)) throw new Error();
      return (data.models as unknown[]).filter(object);
    }).catch(() => {
      catalog = undefined;
      return [];
    });
}

function speechEntry(models: Fields[], model: VoiceModel, previewIds: string[]) {
  const speech = models.filter(item => item.modality === 'speech');
  const exact = speech.find(item => item.id === model || item.model === model);
  if (exact) return exact;
  const normalize = (value: string) => value.replace(/^.*\//, '').toLowerCase().replace(/[\s_-]/g, '');
  const named = speech.find(item => {
    const name = text(item.name) ?? '';
    const display = gatewayModelDisplayName({ id: text(item.id) ?? '', name }, '');
    return [display, name].some(value => normalize(value) === normalize(model));
  });
  if (named || !previewIds.length) return named;
  const matches = speech.filter(item => {
    const ids = new Set(strings(item.voices));
    return previewIds.filter(id => ids.has(id)).length >= previewIds.length / 2;
  });
  return matches.length === 1 ? matches[0] : undefined;
}

async function mergeVoices(model: VoiceModel) {
  const [languages, models] = await Promise.all([fetchVoiceLanguages(model), loadCatalog()]);
  const entry = speechEntry(models, model, Object.keys(languages));
  const profiles = entry?.voiceProfiles;
  const byId = new Map<string, Fields>();
  if (Array.isArray(profiles)) {
    for (const profile of profiles.filter(object)) {
      const id = text(profile.id) ?? text(profile.voiceId) ?? text(profile.voice);
      if (id) byId.set(id, profile);
    }
  } else if (object(profiles)) {
    for (const [id, profile] of Object.entries(profiles)) if (object(profile)) byId.set(id, profile);
  }
  return Object.entries(languages).map(([id, previewLanguages]): TtsVoice => {
    const profile = byId.get(id);
    return {
      id, previewLanguages, name: text(profile?.name)?.trim() || id.charAt(0).toUpperCase() + id.slice(1),
      gender: text(profile?.gender),
      scenario: text(profile?.scenario), traits: localized(profile?.traits, strings),
      useCases: localized(profile?.useCases, strings), description: localized(profile?.description, text),
      recommended: profile?.recommended === true || entry?.defaultVoice === id
    };
  });
}

export function getTtsVoices(model: VoiceModel, refresh = false): Promise<TtsVoice[]> {
  if (refresh) {
    cache.delete(model);
    catalog = undefined;
  }
  let request = cache.get(model);
  if (!request) {
    request = mergeVoices(model).catch(error => {
      if (cache.get(model) === request) cache.delete(model);
      throw error;
    });
    cache.set(model, request);
  }
  return request;
}

export async function previewTtsVoice(choice: VoiceChoice, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(voicePreviewURL(choice), { credentials: 'omit', mode: 'same-origin', signal });
  if (!response.ok) throw new Error('voice_preview_failed');
  return response.blob();
}

function voiceModel(model = 'grok-tts'): VoiceModel {
  if (model !== 'grok-tts' && model !== 'tts-1') throw new Error('unsupported_voice_model');
  return model;
}

export const webTtsPreviewService = {
  async getTtsVoices(provider: CreatorTtsProvider, model?: string): Promise<CreatorTtsVoicesResponse> {
    const selected = voiceModel(model);
    const voices = (await getTtsVoices(selected)).map(voice => ({ ...voice, provider }));
    return { provider, model: selected, voices, previewCatalogStatus: voices.length ? 'ready' : 'empty' };
  },
  async previewTtsVoice({ model, voiceId, language }: CreatorTtsPreviewRequest, signal?: AbortSignal): Promise<Response> {
    const selected = voiceModel(model);
    const code = language?.split('-')[0] || (await fetchVoiceLanguages(selected))[voiceId]?.[0];
    if (!code) throw new Error('preview_unavailable');
    return new Response(await previewTtsVoice({ model: selected, voiceId, language: code }, signal));
  }
};
