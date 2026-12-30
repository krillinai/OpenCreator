import { describe, expect, it } from 'vitest';
import { audioTrackLanguage } from '../../src/creator/validators/media.js';
import { detectLocalSpeechLanguage } from '../../src/creator/source-language.js';

describe('uploaded audio language', () => {
  it.each([
    ['eng', 'en'], ['jpn', 'ja'], ['zho', 'zh_cn'], ['zh-Hant', 'zh_tw'], ['chi', 'zh_cn'],
    ['und', undefined], ['mul', undefined], ['invalid tag', undefined], ['auto', undefined]
  ])('normalizes the %s audio tag without guessing', (tag, expected) => {
    expect(audioTrackLanguage(tag)).toBe(expected);
  });

  it('skips speech detection if no local model is installed', async () => {
    await expect(detectLocalSpeechLanguage('unreadable.wav', 'missing-ffmpeg', 'missing-runtime')).resolves.toBeUndefined();
  });
});
