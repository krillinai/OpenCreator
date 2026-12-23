import { normalizeCreatorLanguage, type CreatorTtsProvider } from '@opencreator/protocol';

export const NATIVE_EDGE_TTS_VOICE_BY_LANGUAGE: Readonly<Record<string, string>> = {
  vi: 'vi-VN-HoaiMyNeural',
  th: 'th-TH-PremwadeeNeural',
  lo: 'lo-LA-KeomanyNeural',
  my: 'my-MM-NilarNeural',
  km: 'km-KH-SreymomNeural',
  bn: 'bn-BD-NabanitaNeural',
  ta: 'ta-IN-PallaviNeural',
  te: 'te-IN-ShrutiNeural',
  ur: 'ur-PK-UzmaNeural',
  ne: 'ne-NP-HemkalaNeural',
  si: 'si-LK-ThiliniNeural',
  fil: 'fil-PH-BlessicaNeural',
  fa: 'fa-IR-DilaraNeural',
  he: 'he-IL-HilaNeural',
  sw: 'sw-KE-ZuriNeural',
  am: 'am-ET-MekdesNeural'
};

const LIMITED_MULTILINGUAL_TTS_MODEL_PATTERN = /^(?:[^/]+\/)?(?:grok-tts(?:[-_].*)?|tts-1(?:-hd)?)$/i;

export function isLimitedMultilingualTtsModel(modelId: string): boolean {
  return LIMITED_MULTILINGUAL_TTS_MODEL_PATTERN.test(modelId.trim());
}

export type TtsLanguageCompatibilityWarning = {
  modelId: string;
  targetLanguage: string;
  recommendedProvider: 'edge-tts';
  recommendedVoice: string;
};

export function assessTtsLanguageCompatibility(input: {
  ttsProvider: CreatorTtsProvider;
  ttsModel: string;
  targetLanguage: string;
}): TtsLanguageCompatibilityWarning | undefined {
  if (input.ttsProvider !== 'openai') return undefined;
  const modelId = input.ttsModel.trim();
  if (!isLimitedMultilingualTtsModel(modelId)) return undefined;
  const normalizedLang = normalizeCreatorLanguage(input.targetLanguage).toLowerCase();
  const recommendedVoice = NATIVE_EDGE_TTS_VOICE_BY_LANGUAGE[normalizedLang];
  if (!recommendedVoice) return undefined;
  return {
    modelId,
    targetLanguage: normalizedLang,
    recommendedProvider: 'edge-tts',
    recommendedVoice
  };
}
