import { describe, expect, it } from 'vitest';
import { assessTtsLanguageCompatibility, defaultEdgeTtsVoiceForLanguage, isLimitedMultilingualTtsModel } from './tts-language-compatibility.js';

describe('tts-language-compatibility', () => {
  it('flags grok-tts, tts-1, and tts-1-hd for tonal and low-resource languages', () => {
    expect(isLimitedMultilingualTtsModel('grok-tts')).toBe(true);
    expect(isLimitedMultilingualTtsModel('xai/grok-tts')).toBe(true);
    expect(isLimitedMultilingualTtsModel('tts-1')).toBe(true);
    expect(isLimitedMultilingualTtsModel('tts-1-hd')).toBe(true);
    expect(isLimitedMultilingualTtsModel('gpt-4o-mini-tts')).toBe(false);

    expect(assessTtsLanguageCompatibility({
      ttsProvider: 'openai',
      ttsModel: 'grok-tts',
      targetLanguage: 'vi'
    })).toEqual({
      modelId: 'grok-tts',
      targetLanguage: 'vi',
      recommendedProvider: 'edge-tts',
      recommendedVoice: 'vi-VN-HoaiMyNeural'
    });

    expect(assessTtsLanguageCompatibility({
      ttsProvider: 'openai',
      ttsModel: 'tts-1-hd',
      targetLanguage: 'th-TH'
    })).toMatchObject({
      targetLanguage: 'th',
      recommendedProvider: 'edge-tts',
      recommendedVoice: 'th-TH-PremwadeeNeural'
    });
  });

  it('does not warn when already using edge-tts, high-resource languages, or other models', () => {
    expect(assessTtsLanguageCompatibility({
      ttsProvider: 'edge-tts',
      ttsModel: 'grok-tts',
      targetLanguage: 'vi'
    })).toBeUndefined();

    expect(assessTtsLanguageCompatibility({
      ttsProvider: 'openai',
      ttsModel: 'grok-tts',
      targetLanguage: 'en'
    })).toBeUndefined();

    expect(assessTtsLanguageCompatibility({
      ttsProvider: 'openai',
      ttsModel: 'grok-tts',
      targetLanguage: 'zh_cn'
    })).toBeUndefined();

    expect(assessTtsLanguageCompatibility({
      ttsProvider: 'openai',
      ttsModel: 'gpt-4o-mini-tts',
      targetLanguage: 'vi'
    })).toBeUndefined();
  });

  it('resolves language-matched default Edge-TTS voices for major and low-resource languages', () => {
    expect(defaultEdgeTtsVoiceForLanguage('en')).toBe('en-US-AriaNeural');
    expect(defaultEdgeTtsVoiceForLanguage('zh_cn')).toBe('zh-CN-XiaoxiaoNeural');
    expect(defaultEdgeTtsVoiceForLanguage('zh_tw')).toBe('zh-TW-HsiaoChenNeural');
    expect(defaultEdgeTtsVoiceForLanguage('ja')).toBe('ja-JP-NanamiNeural');
    expect(defaultEdgeTtsVoiceForLanguage('ko')).toBe('ko-KR-SunHiNeural');
    expect(defaultEdgeTtsVoiceForLanguage('es')).toBe('es-ES-ElviraNeural');
    expect(defaultEdgeTtsVoiceForLanguage('fr')).toBe('fr-FR-DeniseNeural');
    expect(defaultEdgeTtsVoiceForLanguage('de')).toBe('de-DE-KatjaNeural');
    expect(defaultEdgeTtsVoiceForLanguage('pt')).toBe('pt-BR-FranciscaNeural');
    expect(defaultEdgeTtsVoiceForLanguage('ru')).toBe('ru-RU-SvetlanaNeural');
    expect(defaultEdgeTtsVoiceForLanguage('ar')).toBe('ar-SA-ZariyahNeural');
    expect(defaultEdgeTtsVoiceForLanguage('hi')).toBe('hi-IN-SwaraNeural');
    expect(defaultEdgeTtsVoiceForLanguage('id')).toBe('id-ID-GadisNeural');
    expect(defaultEdgeTtsVoiceForLanguage('ms')).toBe('ms-MY-YasminNeural');
    expect(defaultEdgeTtsVoiceForLanguage('tr')).toBe('tr-TR-EmelNeural');
    expect(defaultEdgeTtsVoiceForLanguage('it')).toBe('it-IT-ElsaNeural');
    expect(defaultEdgeTtsVoiceForLanguage('vi')).toBe('vi-VN-HoaiMyNeural');
    expect(defaultEdgeTtsVoiceForLanguage('th-TH')).toBe('th-TH-PremwadeeNeural');
    expect(defaultEdgeTtsVoiceForLanguage('unknown-lang')).toBe('en-US-AriaNeural');
  });
});
