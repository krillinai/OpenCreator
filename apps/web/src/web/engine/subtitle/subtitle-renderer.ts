import type { SubtitleCue } from './srt.js';
import type { CaptionMode } from '../types/subtitle.js';

import { classic, normalizeSubtitleStyle, subtitleFonts, subtitleWeights, subtitleSizes } from './subtitle-presets.js';

export type BackdropMode = 'none' | 'stroke' | 'pill';

export interface SubtitleStyle {
  bilingual: boolean;
  displayMode?: CaptionMode;
  fontScale: number;
  bottomMarginPct: number;
  backdropMode: BackdropMode;
  primaryColor: string;
  secondaryColor: string;
  presetId?: string;
  fontFamily?: keyof typeof subtitleFonts;
  fontWeight?: keyof typeof subtitleWeights;
  sizePreset?: keyof typeof subtitleSizes;
  translationPosition?: 'top' | 'bottom';
  outlineColor?: string;
  outlineWidth?: number;
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowOpacity?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowBlur?: number;
  posX?: number;
  posY?: number;
}

export const DEFAULT_SUBTITLE_STYLE = classic;
export const SUBTITLE_FONT_FAMILY = subtitleFonts.sans;

// Characters forbidden at the start of a wrapped line (Chinese & Latin kinsoku).
export const NO_LINE_START_CHARS = new Set([
  ...'。，、；：！？）》】”’,.!?;:)]}',
  ...'」』〉〕〗〙〛%‰…—~·'
]);

// Opening punctuation kept attached to the following unit so it does not dangle at line end.
export const NO_LINE_END_CHARS = new Set([...'（《【“‘([{' + '「『〈〔〖']);

const CJK_OR_FULLWIDTH_RE = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFFEF\u3000-\u303F]/;
const WHITESPACE_RE = /\s/;

export type TextMeasurer = (text: string) => number;

/**
 * Splits mixed CJK + Latin text into raw typographic tokens:
 * - CJK / full-width / punctuation characters are individual tokens
 * - Contiguous Latin letters / digits / internal connectors (e.g. 1080p, 9:16, H.264, browser-native) stay grouped
 * - Whitespace runs collapse to a single space token
 */
export function tokenizeText(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, ' ').replace(/\t+/g, ' ').trim();
  if (!normalized) return [];

  const tokens: string[] = [];
  const chars = Array.from(normalized);
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    if (!ch) break;
    if (WHITESPACE_RE.test(ch)) {
      while (i < chars.length && WHITESPACE_RE.test(chars[i] ?? '')) i++;
      if (tokens.length > 0 && tokens[tokens.length - 1] !== ' ') {
        tokens.push(' ');
      }
      continue;
    }

    if (CJK_OR_FULLWIDTH_RE.test(ch) || NO_LINE_START_CHARS.has(ch) || NO_LINE_END_CHARS.has(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }

    // Collect Latin/digit/symbol word token, keeping internal . : / - ' when followed by alphanumeric (e.g. H.264, 9:16, 4K/1080p)
    let word = ch;
    i++;
    while (i < chars.length) {
      const next = chars[i];
      if (!next) break;
      if (WHITESPACE_RE.test(next) || CJK_OR_FULLWIDTH_RE.test(next) || NO_LINE_END_CHARS.has(next)) {
        break;
      }
      if (NO_LINE_START_CHARS.has(next)) {
        const after = chars[i + 1];
        const isInternalConnector =
          (next === '.' || next === ':' || next === ',' || next === "'") &&
          after !== undefined &&
          /[A-Za-z0-9]/.test(after);
        if (!isInternalConnector) break;
      }
      word += next;
      i++;
    }
    tokens.push(word);
  }

  return tokens;
}

/**
 * Groups raw tokens into atomic kinsoku clusters so that:
 * - No NO_LINE_START character starts a cluster (attached to previous unit)
 * - No NO_LINE_END character ends a cluster when followed by another non-space unit
 */
export function buildKinsokuClusters(tokens: string[]): string[] {
  const clusters: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    let token = tokens[i];
    if (token === undefined) break;
    if (token === ' ') {
      clusters.push(' ');
      i++;
      continue;
    }

    // Attach leading opening brackets/quotes to the following token
    while (NO_LINE_END_CHARS.has(token) && i + 1 < tokens.length && tokens[i + 1] !== ' ') {
      i++;
      token += tokens[i] ?? '';
    }

    // Attach any trailing NO_LINE_START punctuation onto the preceding cluster (or current token)
    if (
      clusters.length > 0 &&
      clusters[clusters.length - 1] !== ' ' &&
      Array.from(token).every((c) => NO_LINE_START_CHARS.has(c))
    ) {
      clusters[clusters.length - 1] = (clusters.at(-1) ?? '') + token;
      i++;
      continue;
    }

    // Also pull immediately following NO_LINE_START punctuation into this cluster
    while (i + 1 < tokens.length && Array.from(tokens[i + 1] ?? '').every((c) => NO_LINE_START_CHARS.has(c))) {
      i++;
      token += tokens[i] ?? '';
    }

    clusters.push(token);
    i++;
  }

  return clusters;
}

function hardBreakCluster(cluster: string, maxWidth: number, measureText: TextMeasurer): string[] {
  const chars = Array.from(cluster);
  const parts: string[] = [];
  let current = '';

  for (const ch of chars) {
    const candidate = current + ch;
    if (current && measureText(candidate) > maxWidth && !NO_LINE_START_CHARS.has(ch)) {
      parts.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Deterministic mixed CJK/Latin line wrapper with Chinese kinsoku protection.
 */
export function wrapSubtitleLines(
  text: string,
  maxWidth: number,
  measureText: TextMeasurer
): string[] {
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  const allLines: string[] = [];

  for (const paragraph of paragraphs) {
    const tokens = tokenizeText(paragraph);
    if (tokens.length === 0) continue;

    const clusters = buildKinsokuClusters(tokens);
    let currentLine = '';

    for (let i = 0; i < clusters.length; i++) {
      const cluster = clusters[i];
      if (!cluster) continue;
      if (cluster === ' ') {
        if (!currentLine) continue;
        // Peek ahead: only append space if next cluster fits or we decide later
        const next = clusters[i + 1];
        if (!next) continue;
        const candidateWithNext = currentLine + ' ' + next;
        if (measureText(candidateWithNext) <= maxWidth) {
          currentLine += ' ';
        } else {
          allLines.push(currentLine.trimEnd());
          currentLine = '';
        }
        continue;
      }

      const candidate = currentLine + cluster;
      if (!currentLine) {
        if (measureText(cluster) <= maxWidth) {
          currentLine = cluster;
        } else {
          const broken = hardBreakCluster(cluster, maxWidth, measureText);
          allLines.push(...broken.slice(0, -1));
          currentLine = broken[broken.length - 1] ?? '';
        }
      } else if (measureText(candidate) <= maxWidth) {
        currentLine = candidate;
      } else {
        allLines.push(currentLine.trimEnd());
        if (measureText(cluster) <= maxWidth) {
          currentLine = cluster;
        } else {
          const broken = hardBreakCluster(cluster, maxWidth, measureText);
          allLines.push(...broken.slice(0, -1));
          currentLine = broken[broken.length - 1] ?? '';
        }
      }
    }

    if (currentLine.trim()) {
      allLines.push(currentLine.trimEnd());
    }
  }

  return allLines;
}

export interface SubtitleLayoutMetrics {
  primaryFontSize: number;
  secondaryFontSize: number;
  primaryLineHeight: number;
  secondaryLineHeight: number;
  primaryStrokeWidth: number;
  secondaryStrokeWidth: number;
  maxTextWidth: number;
  bottomMarginPx: number;
  gapBetweenTracks: number;
  pillPadX: number;
  pillPadY: number;
  pillRadius: number;
}

export function computeSubtitleMetrics(
  width: number,
  height: number,
  style: SubtitleStyle
): SubtitleLayoutMetrics {
  const shortSide = Math.max(160, Math.min(width, height));
  const scale = Math.min(1.6, Math.max(0.6, style.fontScale));
  const outline = style.outlineWidth ?? 2.5;
  const stroke = outline > 0 ? Math.max(.5, outline * 1.45 * shortSide / 720) : 0;
  const isPortrait = height > width;

  // Slightly compact relative ratio on portrait so bilingual lines wrap gracefully within narrow width.
  const basePrimaryRatio = isPortrait ? 0.048 : 0.052;
  const baseSecondaryRatio = isPortrait ? 0.034 : 0.036;

  const primaryFontSize = Math.round(shortSide * basePrimaryRatio * scale);
  const secondaryFontSize = Math.round(shortSide * baseSecondaryRatio * scale);

  return {
    primaryFontSize,
    secondaryFontSize,
    primaryLineHeight: Math.round(primaryFontSize * 1.28),
    secondaryLineHeight: Math.round(secondaryFontSize * 1.3),
    primaryStrokeWidth: stroke,
    secondaryStrokeWidth: stroke,
    maxTextWidth: Math.max(120, Math.round(width * (isPortrait ? 0.88 : 0.86))),
    bottomMarginPx: Math.round(height * (Math.min(95, Math.max(2, style.bottomMarginPct)) / 100)),
    gapBetweenTracks: Math.round(primaryFontSize * 0.22),
    pillPadX: Math.round(primaryFontSize * 0.56),
    pillPadY: Math.round(primaryFontSize * 0.34),
    pillRadius: Math.round(primaryFontSize * 0.3)
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}

export interface DrawCueOptions {
  clearCanvas?: boolean;
}

type DrawingContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface SubtitleBox { x: number; y: number; width: number; height: number }

export function layoutSubtitleCue(ctx: DrawingContext, cue: SubtitleCue | null, width: number, height: number,
  raw: SubtitleStyle = DEFAULT_SUBTITLE_STYLE) {
  const style = normalizeSubtitleStyle(raw);
  const mode = style.displayMode ?? (style.bilingual ? 'bilingual' : 'target');
  if (!cue || mode === 'off') return;

  const primaryText = (mode === 'source' ? cue.secondary || cue.primary : cue.primary).trim();
  const secondaryText = mode === 'bilingual' ? cue.secondary.trim() : '';
  if (!primaryText && !secondaryText) return;

  const metrics = computeSubtitleMetrics(width, height, style);
  const weight = subtitleWeights[style.fontWeight];
  const family = subtitleFonts[style.fontFamily];
  let widest = 0;
  // Measure independently of the anchor so dragging never changes line breaks.
  function track(text: string, size: number, lineHeight: number, bold: number, color: string) {
    const font = `${bold} ${size}px ${family}`;
    ctx.font = font;
    const lines = wrapSubtitleLines(text, metrics.maxTextWidth, s => ctx.measureText(s).width);
    for (const line of lines) widest = Math.max(widest, ctx.measureText(line).width);
    return { lines, lineHeight, font, color };
  }
  ctx.save();
  const tracks = [
    track(primaryText, metrics.primaryFontSize, metrics.primaryLineHeight, weight, style.primaryColor),
    track(secondaryText, metrics.secondaryFontSize, metrics.secondaryLineHeight, weight === 700 ? 600 : 400, style.secondaryColor)
  ].filter(t => t.lines.length);
  ctx.restore();
  if (!tracks.length) return;
  if (style.translationPosition === 'bottom') tracks.reverse();

  const safeX = Math.round(width * .03), safeY = Math.round(height * .02);
  const pill = style.backdropMode === 'pill';
  const padX = pill ? metrics.pillPadX : metrics.primaryStrokeWidth;
  const padY = pill ? metrics.pillPadY : metrics.primaryStrokeWidth;
  const textHeight = tracks.reduce((sum, t) => sum + t.lines.length * t.lineHeight, 0)
    + (tracks.length - 1) * metrics.gapBetweenTracks;
  // Fit oversized manual captions as one block, including their padding.
  const scale = Math.min(1, (height - 2 * safeY) / (textHeight + 2 * padY),
    (width - 2 * safeX) / (widest + 2 * metrics.primaryStrokeWidth));
  const boxWidth = Math.min(width - safeX * 2, (widest + 2 * padX) * scale);
  const boxHeight = (textHeight + 2 * padY) * scale;
  const x = Math.max(safeX, Math.min(width - safeX - boxWidth, style.posX * width - boxWidth / 2));
  const y = Math.max(safeY, Math.min(height - safeY, style.posY * height) - boxHeight);
  return { style, metrics, scale, tracks, padY, boxRect: { x, y, width: boxWidth, height: boxHeight } };
}

export function drawSubtitleCue(ctx: DrawingContext, cue: SubtitleCue | null, width: number, height: number,
  raw: SubtitleStyle = DEFAULT_SUBTITLE_STYLE, options: DrawCueOptions = {}): SubtitleBox | undefined {
  if (options.clearCanvas) ctx.clearRect(0, 0, width, height);
  if (!cue) return;
  const layout = layoutSubtitleCue(ctx, cue, width, height, raw);
  if (!layout) return;
  const { style, metrics, tracks, scale, boxRect, padY } = layout;
  const refScale = Math.max(160, Math.min(width, height)) / 720;
  const rgb = parseInt(style.shadowColor.slice(1), 16);
  const shadow = style.shadowEnabled && style.shadowOpacity > 0
    ? `rgba(${rgb >> 16}, ${rgb >> 8 & 255}, ${rgb & 255}, ${style.shadowOpacity})` : 'transparent';
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'transparent';
  if (style.backdropMode === 'pill') {
    ctx.fillStyle = 'rgba(11, 14, 18, 0.74)';
    drawRoundedRect(ctx, boxRect.x, boxRect.y, boxRect.width, boxRect.height, metrics.pillRadius);
    ctx.fill();
  }
  if (scale < 1) ctx.scale(scale, scale);
  const center = (boxRect.x + boxRect.width / 2) / scale;
  let top = boxRect.y / scale + padY;
  ctx.strokeStyle = style.outlineColor;
  ctx.lineWidth = metrics.primaryStrokeWidth;
  ctx.shadowBlur = style.shadowBlur * 1.5 * refScale * scale;
  ctx.shadowOffsetX = style.shadowOffsetX * refScale * scale;
  ctx.shadowOffsetY = style.shadowOffsetY * refScale * scale;
  for (const track of tracks) {
    ctx.font = track.font;
    ctx.fillStyle = track.color;
    for (const line of track.lines) {
      const y = top + track.lineHeight / 2;
      ctx.shadowColor = shadow;
      if (metrics.primaryStrokeWidth > 0) {
        ctx.strokeText(line, center, y);
        ctx.shadowColor = 'transparent';
      }
      ctx.fillText(line, center, y);
      top += track.lineHeight;
    }
    top += metrics.gapBetweenTracks;
  }
  ctx.restore();
  return boxRect;
}
