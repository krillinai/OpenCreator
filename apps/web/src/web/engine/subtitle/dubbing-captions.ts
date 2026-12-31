import type { CueItem } from '../types.js';
import { buildKinsokuClusters, tokenizeText } from './subtitle-renderer.js';

// Split only at word boundaries or between CJK characters. Keep punctuation attached.
export function distributeDialogue(text: string, cues: CueItem[]): string[] {
  if (cues.length === 1) return [text.trim()];
  const clusters = buildKinsokuClusters(tokenizeText(text));
  const script = clusters.join('');
  const ends: number[] = [];
  let offset = 0;
  for (const token of clusters) {
    offset += token.length;
    if (token === ' ') continue;
    // Some typographic clusters (such as curly apostrophes) fall inside a word.
    if (/[\p{Script=Latin}\d’'-]$/u.test(token) && /^[\p{Script=Latin}\d]/u.test(script.slice(offset))) continue;
    ends.push(offset);
  }
  if (ends.length < cues.length) {
    return cues.map((_, i) => i < ends.length ? script.slice(ends[i - 1] ?? 0, ends[i]).trim() : '');
  }
  const lengths = cues.map(c => c.targetText.trim().length);
  const weights = lengths.every(Boolean) ? lengths : cues.map(c => Math.max(.001, c.endSec - c.startSec));
  const total = weights.reduce((sum, n) => sum + n, 0);
  let cumulative = 0, start = 0, first = 0;
  return cues.map((_, i) => {
    if (i === cues.length - 1) return script.slice(start).trim();
    cumulative += weights[i]!;
    const target = script.length * cumulative / total;
    const radius = Math.min(16, script.length / cues.length * .55);
    let best = first, score = Infinity;
    for (let j = first; j <= ends.length - (cues.length - i); j++) {
      const end = ends[j]!;
      const pause = /[,;.!?，。；！？]/.test(script[end - 1]!);
      const cost = Math.abs(end - target) - (pause ? radius : 0);
      if (cost < score) { best = j; score = cost; }
      if (end > target + radius) break;
    }
    const line = script.slice(start, ends[best]).trim();
    start = ends[best]!;
    first = best + 1;
    return line;
  });
}

export function matchesDialogue(text: string, rows: CueItem[]) {
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ');
  const spoken = normalize(text);
  const lines = rows.map(c => c.targetText.trim());
  return spoken === normalize(lines.join(' ')) || spoken === normalize(lines.join(''));
}
