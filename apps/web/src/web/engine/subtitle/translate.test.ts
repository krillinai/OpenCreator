import { describe, expect, it } from 'vitest';
import {
  createSampleBilingualCues,
  findActiveCue,
  formatSrtTimestamp,
  parseSrt,
  parseTimestampToSec,
  serializeSrt
} from './srt.js';
import {
  computeSubtitleMetrics,
  DEFAULT_SUBTITLE_STYLE,
  NO_LINE_START_CHARS,
  tokenizeText,
  wrapSubtitleLines
} from './subtitle-renderer.js';
import { computeTargetDimensions, normalizeFrameTiming, toEvenDimension } from './video-geometry.js';

// Deterministic monospace-like measurer: CJK = 20px, Latin/digit = 11px, space = 6px
const mockMeasure = (text: string): number => {
  let width = 0;
  for (const ch of Array.from(text)) {
    if (ch === ' ') width += 6;
    else if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFFEF\u3000-\u303F]/.test(ch)) width += 20;
    else width += 11;
  }
  return width;
};

describe('SRT parser and serializer', () => {
  it('parses bilingual and monolingual SRT with BOM, CRLF, and dot/comma ms', () => {
    const raw =
      '\uFEFF1\r\n00:00:01,250 --> 00:00:03,500\r\n你好 OpenCreator\r\nHello OpenCreator\r\n\r\n' +
      '2\n00:00:04.000 --> 00:00:06.200\n单语字幕行\n\n' +
      '00:07.500 --> 00:09.000\n缺少序号行\nLine 2\nLine 3';

    const cues = parseSrt(raw);
    expect(cues).toHaveLength(3);
    expect(cues[0]).toMatchObject({
      startSec: 1.25,
      endSec: 3.5,
      primary: '你好 OpenCreator',
      secondary: 'Hello OpenCreator'
    });
    expect(cues[1]).toMatchObject({
      startSec: 4,
      endSec: 6.2,
      primary: '单语字幕行',
      secondary: ''
    });
    expect(cues[2]).toMatchObject({
      startSec: 7.5,
      endSec: 9,
      primary: '缺少序号行',
      secondary: 'Line 2 Line 3'
    });

    const roundTrip = parseSrt(serializeSrt(cues));
    expect(roundTrip).toEqual(cues);
  });

  it('guards zero/inverted cue duration and sorts cues chronologically', () => {
    const raw = `
2
00:00:05,000 --> 00:00:05,000
Same timestamp

1
00:00:01,000 --> 00:00:02,000
Earlier cue
`;
    const cues = parseSrt(raw);
    expect(cues).toHaveLength(2);
    expect(cues[0]?.primary).toBe('Earlier cue');
    expect(cues[1]?.primary).toBe('Same timestamp');
    expect(cues[1]?.endSec).toBeGreaterThan(cues[1]?.startSec ?? NaN);
  });

  it('matches active cue on half-open [start, end) interval without boundary flicker', () => {
    const cues = parseSrt(`
1
00:00:00,000 --> 00:00:02,000
First

2
00:00:02,000 --> 00:00:04,000
Second
`);
    expect(findActiveCue(cues, 0)?.primary).toBe('First');
    expect(findActiveCue(cues, 1.999)?.primary).toBe('First');
    expect(findActiveCue(cues, 2.0)?.primary).toBe('Second');
    expect(findActiveCue(cues, 4.0)).toBeNull();
  });

  it('generates sample bilingual cues scaled to video duration', () => {
    const cues = createSampleBilingualCues(8, Array(6).fill({ primary: 'One', secondary: 'Uno' }));
    expect(cues.length).toBeGreaterThanOrEqual(5);
    expect(cues[0]?.startSec).toBeGreaterThanOrEqual(0);
    expect(cues.at(-1)!.endSec).toBeLessThanOrEqual(8);
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i]?.startSec).toBeGreaterThanOrEqual((cues[i - 1]?.endSec ?? NaN) - 0.002);
    }
    expect(formatSrtTimestamp(3661.045)).toBe('01:01:01,045');
    expect(parseTimestampToSec('12.5')).toBe(12.5);
  });
});

describe('Subtitle wrapping and kinsoku punctuation rules', () => {
  it('keeps English words and technical tokens intact while splitting CJK per character', () => {
    const tokens = tokenizeText('支持 WebCodecs 1080p 与 H.264 烧录');
    expect(tokens).toContain('WebCodecs');
    expect(tokens).toContain('1080p');
    expect(tokens).toContain('H.264');
    expect(tokens).toContain('支');
    expect(tokens).toContain('持');
  });

  it('never places Chinese or Latin forbidden punctuation at the start of any wrapped line', () => {
    const samples = [
      '“注意避头尾规则（中英文标点）”，行首绝不出现逗号、句号、感叹号！确保《双语字幕》清晰锐利。',
      '测试连续标点）”，。！？；：）】】”’,.!?;:)]}不会掉到下一行开头。',
      '"Notice kinsoku punctuation rules (CJK & Latin)," keeping round strokes crisp, clean, and sharp!'
    ];

    for (const sample of samples) {
      for (const maxWidth of [120, 140, 160, 180, 220, 260]) {
        const lines = wrapSubtitleLines(sample, maxWidth, mockMeasure);
        expect(lines.length).toBeGreaterThan(0);
        for (let i = 1; i < lines.length; i++) {
          const firstChar = Array.from(lines[i] ?? '')[0] ?? '';
          expect(
            NO_LINE_START_CHARS.has(firstChar),
            `Forbidden char "${firstChar}" started line ${i} ("${lines[i]}") at width ${maxWidth}`
          ).toBe(false);
        }
      }
    }
  });

  it('hard-breaks overly long single tokens safely without hanging', () => {
    const lines = wrapSubtitleLines('Supercalifragilisticexpialidocious1234567890', 90, mockMeasure);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('')).toBe('Supercalifragilisticexpialidocious1234567890');
  });

  it('scales typography metrics proportionally for 16:9 and 9:16 resolutions', () => {
    const hd = computeSubtitleMetrics(1280, 720, DEFAULT_SUBTITLE_STYLE);
    const fhd = computeSubtitleMetrics(1920, 1080, DEFAULT_SUBTITLE_STYLE);
    const vertical = computeSubtitleMetrics(720, 1280, DEFAULT_SUBTITLE_STYLE);

    expect(fhd.primaryFontSize).toBeGreaterThan(hd.primaryFontSize);
    expect(Math.abs(fhd.primaryFontSize / hd.primaryFontSize - 1.5)).toBeLessThan(0.05);
    expect(vertical.maxTextWidth).toBeLessThan(720);
    expect(vertical.primaryFontSize).toBeLessThanOrEqual(hd.primaryFontSize);
  });
});

describe('Video geometry & frame timing guardrails', () => {
  it('forces odd portrait 721x1280 dimensions to even 720x1280 without rotating sideways', () => {
    const dims = computeTargetDimensions({
      displayWidth: 721,
      displayHeight: 1280
    });
    expect(dims.width).toBe(720);
    expect(dims.height).toBe(1280);
    expect(dims.width % 2).toBe(0);
    expect(dims.height % 2).toBe(0);
    expect(dims.wasEvenAdjusted).toBe(true);
    expect(dims.wasScaled).toBe(false);
    expect(dims.orientation).toBe('portrait');
  });

  it('caps 4K landscape and portrait within 1920 long edge with even dimensions', () => {
    const landscape4k = computeTargetDimensions({ displayWidth: 3840, displayHeight: 2160 });
    expect(landscape4k.width).toBe(1920);
    expect(landscape4k.height).toBe(1080);
    expect(landscape4k.wasScaled).toBe(true);

    const portrait4k = computeTargetDimensions({ displayWidth: 2160, displayHeight: 3840 });
    expect(portrait4k.width).toBe(1080);
    expect(portrait4k.height).toBe(1920);
    expect(portrait4k.orientation).toBe('portrait');
  });

  it('respects 90/270 rotation when falling back to coded dimensions and enforces minimum 2px', () => {
    const rotated = computeTargetDimensions({
      codedWidth: 1920,
      codedHeight: 1080,
      rotation: 90
    });
    expect(rotated.width).toBe(1080);
    expect(rotated.height).toBe(1920);
    expect(rotated.orientation).toBe('portrait');
    expect(toEvenDimension(1)).toBe(2);
    expect(toEvenDimension(721)).toBe(720);
  });

  it('normalizes zero/negative final-frame duration and non-monotonic VFR timestamps', () => {
    const first = normalizeFrameTiming({
      timestamp: -0.02,
      duration: 0,
      previousTimestamp: null,
      fallbackDuration: 1 / 24
    });
    expect(first.timestamp).toBe(0);
    expect(first.duration).toBeCloseTo(1 / 24, 5);
    expect(first.adjustedTimestamp).toBe(true);
    expect(first.adjustedDuration).toBe(true);

    const vfrDup = normalizeFrameTiming({
      timestamp: 0.04,
      duration: -0.1,
      previousTimestamp: 0.04,
      fallbackDuration: 1 / 30
    });
    expect(vfrDup.timestamp).toBeGreaterThan(0.04);
    expect(vfrDup.duration).toBeCloseTo(1 / 30, 5);
  });
});
