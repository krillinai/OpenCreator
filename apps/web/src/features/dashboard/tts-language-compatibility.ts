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

export const DEFAULT_EDGE_TTS_VOICE_BY_LANGUAGE: Readonly<Record<string, string>> = {
  en: 'en-US-AriaNeural',
  zh_cn: 'zh-CN-XiaoxiaoNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  zh_tw: 'zh-TW-HsiaoChenNeural',
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  es: 'es-ES-ElviraNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  pt: 'pt-BR-FranciscaNeural',
  ru: 'ru-RU-SvetlanaNeural',
  ar: 'ar-SA-ZariyahNeural',
  hi: 'hi-IN-SwaraNeural',
  id: 'id-ID-GadisNeural',
  ms: 'ms-MY-YasminNeural',
  tr: 'tr-TR-EmelNeural',
  it: 'it-IT-ElsaNeural'
};

export function defaultEdgeTtsVoiceForLanguage(language: string): string {
  const normalized = normalizeCreatorLanguage(language).toLowerCase();
  const base = normalized.split(/[-_]/)[0] ?? normalized;
  return NATIVE_EDGE_TTS_VOICE_BY_LANGUAGE[normalized]
    ?? DEFAULT_EDGE_TTS_VOICE_BY_LANGUAGE[normalized]
    ?? NATIVE_EDGE_TTS_VOICE_BY_LANGUAGE[base]
    ?? DEFAULT_EDGE_TTS_VOICE_BY_LANGUAGE[base]
    ?? 'en-US-AriaNeural';
}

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
