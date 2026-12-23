import { describe, expect, it } from 'vitest';
import { assessTtsLanguageCompatibility, isLimitedMultilingualTtsModel } from './tts-language-compatibility.js';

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
});
