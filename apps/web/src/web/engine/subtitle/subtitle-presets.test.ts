import { expect, it } from 'vitest';
import { applySubtitlePreset, normalizeSubtitleStyle, subtitlePresets } from './subtitle-presets.js';

it('includes all eight desktop looks and preserves placement and display on switch', () => {
  expect(subtitlePresets.map(p => p.id)).toEqual(['classic','highlight','soft','cinema','playful','neon','news','minimal']);
  expect(subtitlePresets.map(p => p.style.outlineWidth)).toEqual([2.5, 3, .2, 1, 3.5, 2, 2.5, 1.5]);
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
    .toMatchObject({ fontScale: 1, posX: .05, primaryColor: '#FFFFFF' });
});
