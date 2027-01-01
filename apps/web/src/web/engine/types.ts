import { DEFAULT_SUBTITLE_STYLE, type SubtitleStyle } from './subtitle/subtitle-renderer.js';
import type { WhisperVerboseResponse } from './pipeline/segmenter.js';

export interface Alignment {
  sentenceId?: number;
  subSegmentIndex?: number;
  protectedBefore?: boolean;
  protectedAfter?: boolean;
}

export interface CueItem extends Alignment {
  id: string;
  startSec: number;
  endSec: number;
  sourceText: string;
  targetText: string;
  targetEdited?: boolean;
}

export interface TranslationTerm {
  src: string;
  tgt: string;
  note: string;
}

export interface TranslationBrief {
  terms: TranslationTerm[];
  guide?: { tone: string; register: string; context: string };
}

export type VoiceModel = 'grok-tts' | 'tts-1';
export interface VoiceChoice {
  model: VoiceModel;
  voiceId: string;
  language: string;
}

export type ExportMode = 'stream-copy-dub' | 'burn-in-dub';
export const budgetClipLimitSec = 180;
export const webFullLengthLimitSec = 1800;

export interface FittedDubbingSegment {
  unitId?: string;
  cueIds?: string[];
  spokenText?: string;
  previousSpokenText?: string;
  previousCueTexts?: string[];
  previousTake?: {
    wav?: Blob;
    actualStartSec: number;
    actualEndSec?: number;
    borrowedWindowMs: number;
    speedFactor: number;
    previousSpokenText?: string;
  };
  skipTts?: boolean;
  actualEndSec?: number;
  cueId: string;
  text: string;
  wav: Blob;
  samples: Float32Array;
  sampleRate: number;
  actualStartSec: number;
  naturalDurationMs: number;
  borrowedWindowMs: number;
  speedFactor: number;
  status: 'pending_fit' | 'ok' | 'needs_shorten';
}

export function isDubbingOverrun(take?: FittedDubbingSegment) {
  return take?.status === 'needs_shorten' && !take.skipTts &&
    take.naturalDurationMs / take.borrowedWindowMs > 1.10;
}

export interface TimedTranscript {
  chunks: WhisperVerboseResponse[];
  portrait: boolean;
  confirmedTarget?: string;
}

export interface ProjectState {
  thumbnail?: Blob;
  confirmedTarget?: string;
  subtitleProgress?: number;
  sourceLanguage?: string;
  transcript?: TimedTranscript;
  partialAsr?: { key: string; chunks: WhisperVerboseResponse[] };
  chatCache?: Record<string, string>;
  fingerprintKey: string;
  firstAudioPtsSec?: number;
  durationSec?: number;
  dubbing?: boolean;
  cues: CueItem[];
  /** Only rows synchronized from a voice-specific script differ between tracks. */
  voiceCaptions?: Record<string, Record<string, string>>;
  brief: TranslationBrief;
  targetLanguage: string;
  voiceModel: VoiceModel;
  voiceId: string;
  style: SubtitleStyle;
  clipLimitSec: number | null;
  originalVolume: 0;
  updatedAt: number;
}

export function createProject(fingerprintKey: string, targetLanguage: string): ProjectState {
  return {
    fingerprintKey, cues: [], brief: { terms: [] }, targetLanguage,
    voiceModel: 'grok-tts', voiceId: '', style: { ...DEFAULT_SUBTITLE_STYLE },
    clipLimitSec: null, originalVolume: 0, updatedAt: Date.now()
  };
}

export function effectiveDurationSec(durationSec: number, clipLimitSec: number | null): number {
  return Math.min(durationSec, clipLimitSec ?? Infinity);
}
