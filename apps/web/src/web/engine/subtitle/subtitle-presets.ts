import type { CSSProperties } from 'react';
import type { SubtitleStyle } from './subtitle-renderer.js';

export const subtitleFonts = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  sans: '"Inter Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Noto Sans CJK SC", "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif',
  rounded: '"SF Pro Rounded", "Hiragino Maru Gothic ProN", "PingFang SC", "YouYuan", "Microsoft YaHei UI", ui-rounded, sans-serif'
};
export const subtitleWeights = { regular: 400, medium: 500, semibold: 600, bold: 700 };
export const subtitleSizes = { small: .84, medium: 1, large: 1.18 };
export const defaultPosition = { posX: .5, posY: .93, bottomMarginPct: 7 };
export type NormalizedStyle = Required<Omit<SubtitleStyle, 'displayMode' | 'presetId'>> & Pick<SubtitleStyle, 'displayMode' | 'presetId'>;
export const classic: NormalizedStyle = {
  ...defaultPosition, presetId: 'classic', fontFamily: 'sans', fontWeight: 'bold', sizePreset: 'medium', fontScale: 1,
  primaryColor: '#FFFFFF', secondaryColor: '#D1D5DB', bilingual: true, translationPosition: 'top', backdropMode: 'none',
  outlineColor: '#000000', outlineWidth: 2.5, shadowEnabled: true, shadowColor: '#000000', shadowOpacity: .6,
  shadowOffsetX: 1.5, shadowOffsetY: 1.5, shadowBlur: .5
};
export const webCinemaDefault: NormalizedStyle = {
  ...defaultPosition, presetId: 'cinema-bilingual', fontFamily: 'sans', fontWeight: 'semibold', sizePreset: 'medium', fontScale: 1,
  primaryColor: '#F4D914', secondaryColor: '#F2F4F6', bilingual: true, translationPosition: 'top', backdropMode: 'scrim',
  outlineColor: '#000000', outlineWidth: 0, shadowEnabled: true, shadowColor: '#000000', shadowOpacity: .75,
  shadowOffsetX: 0, shadowOffsetY: 1, shadowBlur: 5.5
};

function preset(id: string, name: [string, string], overrides: Partial<SubtitleStyle>) {
  return { id, name, style: { ...classic, ...overrides, presetId: id, fontScale: subtitleSizes[overrides.sizePreset ?? 'medium'] } };
}
export const subtitlePresets = [
  preset('cinema-bilingual', ['电影双语', 'Cinema bilingual'], {
    fontWeight: 'semibold', primaryColor: '#F4D914', secondaryColor: '#F2F4F6',
    backdropMode: 'scrim', outlineWidth: 0, shadowOpacity: .75, shadowOffsetX: 0, shadowOffsetY: 1, shadowBlur: 5.5
  }),
  preset('classic', ['经典', 'Classic'], {}),
  preset('highlight', ['醒目黄字', 'Bold yellow'], {
    sizePreset: 'large', primaryColor: '#FFE45C', secondaryColor: '#FFFFFF', outlineWidth: 3
  }),
  preset('soft', ['柔和阴影', 'Soft shadow'], {
    fontWeight: 'medium', outlineWidth: .2, shadowOpacity: .45, shadowOffsetX: 0, shadowOffsetY: .5, shadowBlur: 3
  }),
  preset('cinema', ['电影感', 'Cinematic'], {
    fontFamily: 'serif', fontWeight: 'regular', primaryColor: '#F5F0E6', secondaryColor: '#BFB8AA',
    outlineWidth: 1, shadowOpacity: .5, shadowOffsetX: 1, shadowOffsetY: 1, shadowBlur: 1.5
  }),
  preset('playful', ['活泼圆体', 'Playful'], {
    fontFamily: 'rounded', sizePreset: 'large', secondaryColor: '#7EE7FF', outlineColor: '#1F2937',
    outlineWidth: 3.5, shadowOpacity: .4, shadowOffsetX: 2, shadowOffsetY: 2, shadowBlur: 0
  }),
  preset('neon', ['霓虹', 'Neon'], {
    primaryColor: '#7EE7FF', secondaryColor: '#E0F7FF', outlineColor: '#0B1F33', outlineWidth: 2,
    shadowColor: '#7EE7FF', shadowOpacity: .7, shadowOffsetX: 0, shadowOffsetY: 0, shadowBlur: 6
  }),
  preset('news', ['新闻播报', 'Broadcast'], {
    fontWeight: 'medium', secondaryColor: '#FFE45C', outlineColor: '#0B2545', shadowEnabled: false
  }),
  preset('minimal', ['极简', 'Minimal'], {
    fontFamily: 'system', fontWeight: 'regular', sizePreset: 'small', secondaryColor: '#E5E7EB',
    outlineWidth: 1.5, shadowEnabled: false
  })
];

function bounded(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
function color(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}
function choice<T extends string>(value: unknown, options: readonly T[], fallback: T) {
  return options.find(option => option === value) ?? fallback;
}
export function subtitlePosition(x: number, y: number) {
  const posY = bounded(y, .05, .98, .93);
  return { posX: bounded(x, .05, .95, .5), posY, bottomMarginPct: Math.round((1 - posY) * 100) };
}

export function normalizeSubtitleStyle(raw?: Partial<SubtitleStyle> | null): NormalizedStyle {
  if (!raw) return { ...webCinemaDefault };
  const margin = bounded(raw.bottomMarginPct, 2, 95, 7);
  const fontScale = bounded(raw.fontScale, .6, 1.6, 1);
  const displayMode = raw.displayMode;
  const backdropMode = raw.backdropMode === 'pill' ? 'pill'
    : raw.backdropMode === 'scrim' ? 'scrim'
    : raw.backdropMode === undefined ? webCinemaDefault.backdropMode : 'none';
  return {
    ...subtitlePosition(raw.posX ?? .5, raw.posY ?? Number((1 - margin / 100).toFixed(4))),
    presetId: typeof raw.presetId === 'string' ? raw.presetId.slice(0, 80) : undefined,
    bilingual: typeof raw.bilingual === 'boolean' ? raw.bilingual : true,
    displayMode: displayMode && ['bilingual', 'target', 'source', 'off'].includes(displayMode) ? displayMode : undefined,
    fontFamily: choice(raw.fontFamily, ['system', 'sans', 'serif', 'rounded'] as const, 'sans'),
    fontWeight: choice(raw.fontWeight, ['regular', 'medium', 'semibold', 'bold'] as const, webCinemaDefault.fontWeight),
    fontScale, sizePreset: fontScale < .92 ? 'small' : fontScale > 1.09 ? 'large' : 'medium',
    translationPosition: raw.translationPosition === 'bottom' ? 'bottom' : 'top',
    backdropMode,
    primaryColor: color(raw.primaryColor, webCinemaDefault.primaryColor),
    secondaryColor: color(raw.secondaryColor, webCinemaDefault.secondaryColor),
    outlineColor: color(raw.outlineColor, webCinemaDefault.outlineColor),
    outlineWidth: bounded(raw.outlineWidth, 0, 8, webCinemaDefault.outlineWidth),
    shadowEnabled: typeof raw.shadowEnabled === 'boolean' ? raw.shadowEnabled : raw.backdropMode !== 'pill',
    shadowColor: color(raw.shadowColor, webCinemaDefault.shadowColor),
    shadowOpacity: bounded(raw.shadowOpacity, 0, 1, webCinemaDefault.shadowOpacity),
    shadowOffsetX: bounded(raw.shadowOffsetX, -20, 20, webCinemaDefault.shadowOffsetX),
    shadowOffsetY: bounded(raw.shadowOffsetY, -20, 20, webCinemaDefault.shadowOffsetY),
    shadowBlur: bounded(raw.shadowBlur, 0, 10, webCinemaDefault.shadowBlur)
  };
}

export function applySubtitlePreset(current: NormalizedStyle, template: { id: string; style: NormalizedStyle }) {
  const { posX, posY, bottomMarginPct, bilingual, displayMode } = current;
  return { ...template.style, presetId: template.id, posX, posY, bottomMarginPct, bilingual, displayMode };
}

export function subtitleStyleThumbnailCss(s: NormalizedStyle): CSSProperties {
  const alpha = Math.round(255 * s.shadowOpacity).toString(16).padStart(2, '0');
  return {
    fontFamily: subtitleFonts[s.fontFamily], fontWeight: subtitleWeights[s.fontWeight], color: s.primaryColor,
    fontSize: `${13 * s.fontScale}px`,
    WebkitTextStroke: s.outlineWidth > 0 ? `${s.outlineWidth * .65}px ${s.outlineColor}` : '0px transparent',
    textShadow: s.shadowEnabled ? `${s.shadowOffsetX}px ${s.shadowOffsetY}px ${s.shadowBlur * 1.5}px ${s.shadowColor}${alpha}` : 'none',
    flexDirection: s.translationPosition === 'top' ? 'column' : 'column-reverse'
  };
}
