import type { ProjectState } from '../types.js';

export type { VoiceChoice, VoiceModel } from '../types.js';

export interface TtsVoice {
  id: string;
  name: string;
  previewLanguages: string[];
  gender?: string;
  traits?: Record<string, string[]>;
  useCases?: Record<string, string[]>;
  description?: Record<string, string>;
  scenario?: string;
  recommended?: boolean;
}

export type DubbingSettings = Pick<ProjectState, 'voiceModel' | 'voiceId' | 'originalVolume'> & {
  voiceLanguage: string;
  autoDub: boolean;
};
