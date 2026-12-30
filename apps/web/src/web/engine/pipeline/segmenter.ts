import { idempotentCall, sha256Hex, type ModelOptions } from '../../adapters/web-gateway-http.js';
import type { ExtractedAudioChunk } from '../media/extract-audio.js';
import type { CueItem } from '../types.js';

interface Span { start: number; end: number }
export interface WhisperVerboseResponse {
  chunkStartSec: number;
  text?: string;
  language?: string;
  words?: (Span & { word: string })[];
  segments?: (Span & { text: string })[];
}

export interface TranscriptionOptions extends ModelOptions {
  language?: string;
  prompt?: string;
  onUploadProgress?: (ratio: number) => void;
  onStageChange?: (stage: 'uploading' | 'transcribing') => void;
}

export async function transcribeChunk(
  chunk: ExtractedAudioChunk, options: TranscriptionOptions
): Promise<WhisperVerboseResponse> {
  const chunkStartSec = chunk.startSec;
  if (chunk.skippedSilent) return { chunkStartSec, words: [], segments: [] };
  const hash = await sha256Hex(await chunk.blob.arrayBuffer());
  const language = options.language?.split('_')[0] || undefined;
  const prompt = options.prompt?.trim() || undefined;
  let uploaded = false;
  options.onStageChange?.('uploading');
  return idempotentCall({
    ...options, operation: 'audio/transcriptions',
    onUploadProgress: options.onUploadProgress || options.onStageChange ? ratio => {
      if (uploaded) return;
      options.onUploadProgress?.(ratio);
      if (ratio >= 1) {
        uploaded = true;
        options.onStageChange?.('transcribing');
      }
    } : undefined,
    canonicalPayload: JSON.stringify({ model: 'whisper-1', hash, durationSec: chunk.durationSec, language, prompt }),
    buildRequest() {
      const body = new FormData();
      body.set('model', 'whisper-1');
      if (language) body.set('language', language);
      if (prompt) body.set('prompt', prompt);
      body.set('response_format', 'verbose_json');
      body.append('timestamp_granularities[]', 'word');
      body.append('timestamp_granularities[]', 'segment');
      body.set('file', chunk.blob, `audio.${chunk.format === 'aac' ? 'm4a' : 'wav'}`);
      return { url: '/v1/audio/transcriptions', body };
    },
    parseResponse: async res => ({ ...await res.json(), chunkStartSec })
  });
}

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const limit = (text: string) => cjk.test(text) ? 36 : 84;
function joinWords(left: string, right: string) {
  if (!left || cjk.test(left.slice(-1)) || cjk.test(right.charAt(0)) || /^[.,;:!?，。？！；：、'’]/.test(right)) {
    return left + right;
  }
  return `${left} ${right}`;
}

type Token = Span & { text: string; separate: boolean };
function valid(span: Span, text: string) {
  return Number.isFinite(span.start) && Number.isFinite(span.end) && span.end > span.start && text?.trim();
}

// Imported segment-only responses can contain a whole paragraph in one interval.
function splitLong(token: Token): Token[] {
  const { start, end, text } = token;
  const chars = [...text];
  const parts = Math.max(Math.ceil((end - start) / 6.5), Math.ceil(chars.length / limit(text)));
  if (parts <= 1) return [token];
  const count = Math.min(parts, chars.length);
  return Array.from({ length: count }, (_, i) => ({
    start: start + (end - start) * i / parts,
    end: start + (end - start) * (i + 1) / parts,
    text: chars.slice(Math.floor(chars.length * i / count), Math.floor(chars.length * (i + 1) / count)).join('').trim(),
    separate: true
  }));
}

export function segmentWhisper(chunks: WhisperVerboseResponse[]): CueItem[] {
  const tokens = chunks.flatMap(({ chunkStartSec, words, segments }) => {
    const timed = (words ?? []).filter(w => valid(w, w.word));
    const spans = timed.length ? timed.map(w => ({ ...w, text: w.word })) :
      (segments ?? []).filter(s => valid(s, s.text));
    return spans.flatMap(s => splitLong({
      start: s.start + chunkStartSec, end: s.end + chunkStartSec,
      text: s.text.trim(), separate: !timed.length
    }));
  }).sort((a, b) => a.start - b.start || a.end - b.end);

  const cues: CueItem[] = [];
  let current: Token | undefined;
  function flush() {
    if (!current) return;
    const previous = cues.at(-1);
    const startSec = Math.max(current.start, previous ? previous.endSec + 0.01 : 0);
    if (current.end > startSec) {
      cues.push({
        id: `cue-${cues.length + 1}`, startSec, endSec: current.end,
        sourceText: current.text, targetText: ''
      });
    }
    current = undefined;
  }
  for (const token of tokens) {
    if (!token.text || !Number.isFinite(token.start) || token.end <= 0) continue;
    if (current) {
      const joined = joinWords(current.text, token.text);
      if (token.separate || token.start - current.end >= 0.45 - 1e-9 ||
          token.end - current.start > 6.5 || [...joined].length > limit(joined)) flush();
      else {
        current.text = joined;
        current.end = Math.max(current.end, token.end);
      }
    }
    current ??= token;
    const text = current.text;
    const soft = /[,;:，；：]$/.test(text) &&
      (text.split(/\s+/).length > 14 || [...text].filter(ch => cjk.test(ch)).length > 28);
    if (token.separate || /[.?!。？！]["'”’」』]*$/.test(text) || soft) flush();
  }
  flush();
  return cues;
}
