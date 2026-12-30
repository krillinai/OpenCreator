import type { SubtitleCue } from './srt.js';
import type { CaptionMode } from '../types/subtitle.js';

export type BackdropMode = 'stroke' | 'pill';

export interface SubtitleStyle {
  bilingual: boolean;
  displayMode?: CaptionMode;
  fontScale: number;
  bottomMarginPct: number;
  backdropMode: BackdropMode;
  primaryColor: string;
  secondaryColor: string;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  bilingual: true,
  fontScale: 1.0,
  bottomMarginPct: 7,
  backdropMode: 'pill',
  primaryColor: '#FFFFFF',
  secondaryColor: '#F4D914'
};

export const SUBTITLE_FONT_FAMILY =
  "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', 'Microsoft YaHei', 'Helvetica Neue', Arial, sans-serif";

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
function buildKinsokuClusters(tokens: string[]): string[] {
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
  const scale = Math.min(2.0, Math.max(0.5, style.fontScale));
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
    primaryStrokeWidth: Math.max(2, Number((primaryFontSize * 0.145).toFixed(2))),
    secondaryStrokeWidth: Math.max(1.5, Number((secondaryFontSize * 0.135).toFixed(2))),
    maxTextWidth: Math.max(120, Math.round(width * (isPortrait ? 0.88 : 0.86))),
    bottomMarginPx: Math.round(height * (Math.min(40, Math.max(2, style.bottomMarginPct)) / 100)),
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

/**
 * Single shared subtitle renderer used identically by live <canvas> preview
 * and WebCodecs burn-in export so output pixels match 1:1.
 */
export function drawSubtitleCue(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cue: SubtitleCue | null,
  width: number,
  height: number,
  style: SubtitleStyle = DEFAULT_SUBTITLE_STYLE,
  options: DrawCueOptions = {}
): void {
  if (options.clearCanvas) {
    ctx.clearRect(0, 0, width, height);
  }
  const mode = style.displayMode ?? (style.bilingual ? 'bilingual' : 'target');
  if (!cue || mode === 'off') return;

  const primaryText = (mode === 'source' ? cue.secondary || cue.primary : cue.primary).trim();
  const secondaryText = mode === 'bilingual' ? cue.secondary.trim() : '';
  if (!primaryText && !secondaryText) return;

  const metrics = computeSubtitleMetrics(width, height, style);
  const primaryFont = `700 ${metrics.primaryFontSize}px ${SUBTITLE_FONT_FAMILY}`;
  const secondaryFont = `600 ${metrics.secondaryFontSize}px ${SUBTITLE_FONT_FAMILY}`;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.miterLimit = 2;

  ctx.font = primaryFont;
  const primaryLines = primaryText
    ? wrapSubtitleLines(primaryText, metrics.maxTextWidth, (s) => ctx.measureText(s).width)
    : [];
  const primaryWidths = primaryLines.map((line) => ctx.measureText(line).width);

  ctx.font = secondaryFont;
  const secondaryLines = secondaryText
    ? wrapSubtitleLines(secondaryText, metrics.maxTextWidth, (s) => ctx.measureText(s).width)
    : [];
  const secondaryWidths = secondaryLines.map((line) => ctx.measureText(line).width);

  if (primaryLines.length === 0 && secondaryLines.length === 0) {
    ctx.restore();
    return;
  }

  const primaryBlockHeight = primaryLines.length * metrics.primaryLineHeight;
  const secondaryBlockHeight = secondaryLines.length * metrics.secondaryLineHeight;
  const interGap = primaryLines.length > 0 && secondaryLines.length > 0 ? metrics.gapBetweenTracks : 0;
  const totalTextHeight = primaryBlockHeight + interGap + secondaryBlockHeight;

  const maxLineWidth = Math.max(0, ...primaryWidths, ...secondaryWidths);
  const boxBottomY = height - metrics.bottomMarginPx;
  const boxTopY = Math.max(
    metrics.pillPadY,
    boxBottomY - totalTextHeight - (style.backdropMode === 'pill' ? metrics.pillPadY * 2 : 0)
  );

  if (style.backdropMode === 'pill') {
    const pillWidth = Math.min(width - metrics.pillPadX, maxLineWidth + metrics.pillPadX * 2);
    const pillHeight = totalTextHeight + metrics.pillPadY * 2;
    const pillX = (width - pillWidth) / 2;
    const pillY = boxTopY;

    ctx.fillStyle = 'rgba(11, 14, 18, 0.74)';
    drawRoundedRect(ctx, pillX, pillY, pillWidth, pillHeight, metrics.pillRadius);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1, metrics.primaryFontSize * 0.03);
    ctx.stroke();
  }

  const centerX = width / 2;
  let cursorY = boxTopY + (style.backdropMode === 'pill' ? metrics.pillPadY : 0);

  if (primaryLines.length > 0) {
    ctx.font = primaryFont;
    ctx.lineWidth = metrics.primaryStrokeWidth;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.fillStyle = style.primaryColor;
    if (style.backdropMode === 'stroke') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = Math.round(metrics.primaryFontSize * 0.2);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(metrics.primaryFontSize * 0.06);
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }

    for (const line of primaryLines) {
      const lineY = cursorY + metrics.primaryLineHeight / 2;
      ctx.strokeText(line, centerX, lineY);
      ctx.fillText(line, centerX, lineY);
      cursorY += metrics.primaryLineHeight;
    }
  }

  if (secondaryLines.length > 0) {
    cursorY += interGap;
    ctx.font = secondaryFont;
    ctx.lineWidth = metrics.secondaryStrokeWidth;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.fillStyle = style.secondaryColor;
    if (style.backdropMode === 'stroke') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
      ctx.shadowBlur = Math.round(metrics.secondaryFontSize * 0.18);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(metrics.secondaryFontSize * 0.05);
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }

    for (const line of secondaryLines) {
      const lineY = cursorY + metrics.secondaryLineHeight / 2;
      ctx.strokeText(line, centerX, lineY);
      ctx.fillText(line, centerX, lineY);
      cursorY += metrics.secondaryLineHeight;
    }
  }

  ctx.restore();
}
