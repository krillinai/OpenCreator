import { chatJson, sha256Hex } from '../../adapters/web-gateway-http.js';
import type { ProjectState, TimedTranscript } from '../types.js';
import type { SubtitleRequest } from './client.js';

export function subtitleEngine() {
  const query = new URLSearchParams(location.search).get('subtitle_engine')
    ?? new URLSearchParams(location.hash.split('?')[1]).get('subtitle_engine');
  if (query === 'legacy' || query === 'wasm') return query;
  try {
    if (localStorage.getItem('oc_web_subtitle_engine') === 'legacy') return 'legacy';
  } catch { /* Storage is optional in private browsing. */ }
  return 'wasm';
}

export const languages = ['zh_cn', 'zh_tw', 'en', 'ja', 'ko', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ar', 'hi', 'th', 'vi', 'id', 'tr', 'nl', 'pl'];

function normalizeLanguage(language?: string) {
  const detected = language?.trim().toLowerCase() ?? '';
  if (!detected || detected === 'auto') return;
  if (/^zh[-_](tw|hant|hk|mo)\b|^traditional chinese/.test(detected)) return 'zh_tw';
  if (/^(zh\b|zh_|chinese|simplified chinese|mandarin|cantonese|yue|中文)/.test(detected)) return 'zh_cn';
  const tag = /^([a-z]{2,3})(?:[-_][a-z]+)*$/.exec(detected);
  if (tag) return tag[1];
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  return languages.find(code => !code.includes('_') && names.of(code)?.toLowerCase() === detected);
}

export function sameLanguage(source: string | undefined, target: string, detected = false) {
  const from = normalizeLanguage(source);
  const to = normalizeLanguage(target);
  // Whisper's Chinese script is unreliable, even for clearly Mandarin audio.
  return !!from && (from === to || (detected && from.startsWith('zh_') && !!to?.startsWith('zh_')));
}

export function languageFromScript(text: string) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh_cn';
}

function limits(code: string, portrait: boolean) {
  if (/^(zh|ja|ko)/.test(code)) return portrait ? [16, 18] as const : [22, 25] as const;
  return portrait ? [42, 48] as const : [48, 54] as const;
}

export function subtitleInput({ chunks, portrait }: TimedTranscript, duration: number, target: string, source?: string): SubtitleRequest {
  const parts = chunks.map(chunk => chunk.text?.trim() || chunk.segments?.map(s => s.text).join('').trim()
    || chunk.words?.map(w => w.word).join('').trim() || '');
  const origin = source || normalizeLanguage(chunks.find(c => c.language)?.language) || languageFromScript(parts.join('')) || 'en';
  const text = parts.join(/^(zh|ja|th)/.test(origin) ? '' : ' ');
  const words = chunks.flatMap(({ words, segments, chunkStartSec }) => {
    const timed = words?.filter(w => w.end > w.start && w.word.trim());
    const spans = timed?.length ? timed.map(w => ({ text: w.word, start: w.start, end: w.end }))
      : segments?.filter(s => s.end > s.start && s.text.trim()) ?? [];
    return spans.map(s => ({ text: s.text, start: s.start + chunkStartSec, end: s.end + chunkStartSec }));
  });
  const [maxSourceCharacters, hardSourceCharacters] = limits(origin, portrait);
  const [maxTargetCharacters, hardTargetCharacters] = limits(target, portrait);
  return { transcript: { text, words }, duration, origin, target, maxOutputTokens: 4096, parallelism: 3,
    maxSourceCharacters, hardSourceCharacters, maxTargetCharacters, hardTargetCharacters };
}

// Number identical prompts separately (including repair passes). Unrelated
// requests may be reordered by Go without changing their checkpoint keys.
export function checkpointChat(project: ProjectState, owner: string, scheduleSave: () => void,
  resume: (work: (account: string) => Promise<unknown>) => Promise<unknown>) {
  const occurrences = new Map<string, number>();
  return async (stage: string, system: string, input: string | object, tokens: number, signal: AbortSignal) => {
    signal.throwIfAborted();
    const hash = await sha256Hex(JSON.stringify([owner, project.fingerprintKey, project.targetLanguage, stage, system, input, tokens]));
    const sequence = (occurrences.get(hash) ?? 0) + 1;
    occurrences.set(hash, sequence);
    const logicalKey = `${stage}:${hash}:${sequence}`;
    const cache = project.chatCache ??= {};
    if (cache[logicalKey] !== undefined) return cache[logicalKey];
    const result = await resume(accountId => chatJson({ accountId, signal, logicalKey }, system, input, tokens));
    const text = JSON.stringify(result);
    cache[logicalKey] = text;
    scheduleSave();
    return text;
  };
}
