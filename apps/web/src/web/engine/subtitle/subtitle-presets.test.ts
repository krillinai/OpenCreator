import { expect, it } from 'vitest';
import { applySubtitlePreset, normalizeSubtitleStyle, subtitlePresets, webCinemaDefault } from './subtitle-presets.js';

it('defaults Web to cinema bilingual and keeps all eight desktop looks preserving placement and display', () => {
  expect(subtitlePresets.map(p => p.id)).toEqual([
    'cinema-bilingual', 'classic', 'highlight', 'soft', 'cinema', 'playful', 'neon', 'news', 'minimal'
  ]);
  expect(subtitlePresets[0]?.style).toEqual(webCinemaDefault);
  expect(subtitlePresets[0]?.style).toMatchObject({
    primaryColor: '#F4D914', secondaryColor: '#F2F4F6', backdropMode: 'scrim', outlineWidth: 0
  });
  expect(subtitlePresets.slice(1).map(p => p.style.outlineWidth)).toEqual([2.5, 3, .2, 1, 3.5, 2, 2.5, 1.5]);
  const position = { posX: .31, posY: .23, bottomMarginPct: 77, bilingual: false, displayMode: 'target' as const };
  for (const preset of subtitlePresets) {
    const result = applySubtitlePreset(normalizeSubtitleStyle(position), preset);
    expect(result).toMatchObject({ ...preset.style, ...position });
    expect(normalizeSubtitleStyle(result)).toEqual(result);
  }
});

it('migrates six-field projects and clamps unsafe values without losing zeroes', () => {
  const old = { bilingual: true, fontScale: 1.25, primaryColor: '#abcdef', secondaryColor: '#654321',
    backdropMode: 'pill' as const, bottomMarginPct: 2 };
  expect(normalizeSubtitleStyle(old)).toMatchObject({ ...old, shadowEnabled: false, posY: .98, posX: .5 });
  expect(normalizeSubtitleStyle({ ...old, backdropMode: 'stroke', outlineWidth: 0, shadowOpacity: 0 }))
    .toMatchObject({ backdropMode: 'none', outlineWidth: 0, shadowOpacity: 0 });
  expect(normalizeSubtitleStyle({ fontScale: NaN, posX: -10, primaryColor: 'bad' }))
    .toMatchObject({ fontScale: 1, posX: .05, primaryColor: '#F4D914', backdropMode: 'scrim', outlineWidth: 0 });
});
