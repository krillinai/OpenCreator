import type { CreatorDubbingShortCue } from '@opencreator/protocol';

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function graphemesOf(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), item => item.segment);
}

export function countGraphemes(text: string): number {
  let count = 0;
  for (const _ of graphemeSegmenter.segment(text)) count++;
  return count;
}

export function usesWordSpaces(targetLanguage = ''): boolean {
  const normalized = targetLanguage.trim().toLowerCase();
  if (!normalized) return true;
  if (/^(?:zh|ja|ko|th)|中文|日|韩|泰/.test(normalized)) return false;
  return true;
}

export function maxShortCueGraphemes(targetLanguage = ''): number {
  const normalized = targetLanguage.trim().toLowerCase();
  return /^(?:zh|ja|ko)|中文|日|韩/.test(normalized) ? 24 : 60;
}

function compactText(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '');
}

function countEnglishWordSyllables(word: string): number {
  if (/^[A-Z0-9]{1,5}$/.test(word)) return word.length;
  let normalized = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!normalized) return Math.max(1, word.length);
  if (normalized.length <= 3) return 1;
  if (normalized.endsWith('e') && !/[^aeiouy]le$/.test(normalized)) normalized = normalized.slice(0, -1);
  return Math.max(1, (normalized.match(/[aeiouy]+/g) ?? []).length);
}

function estimateSpokenUnits(text: string, targetLanguage = ''): number {
  if (!usesWordSpaces(targetLanguage)) {
    const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0;
    const latin = (text.match(/[A-Za-z0-9]+/g) ?? []).reduce((sum, token) => sum + countEnglishWordSyllables(token), 0);
    return Math.max(1, cjk + latin);
  }
  const tokens = text.match(/[A-Za-z0-9]+(?:'[A-Za-z]+)?/g) ?? [];
  if (tokens.length === 0) return Math.max(1, countGraphemes(text.trim()));
  return tokens.reduce((sum, token) => sum + countEnglishWordSyllables(token), 0);
}

function splitLongSpanByGraphemes(text: string, maxG: number): string[] {
  const g = graphemesOf(text);
  const out: string[] = [];
  for (let i = 0; i < g.length; i += maxG) {
    const chunk = g.slice(i, i + maxG).join('').trim();
    if (chunk) out.push(chunk);
  }
  return out;
}

function balanceChunksByWord(words: string[], maxG: number): string[] {
  if (words.length === 0) return [];
  const totalLen = countGraphemes(words.join(' '));
  if (totalLen <= maxG) return [words.join(' ')];

  const targetBins = Math.max(2, Math.ceil(totalLen / maxG));
  const softTarget = Math.min(maxG, Math.ceil(totalLen / targetBins) + 4);
  const chunks: string[] = [];
  let current: string[] = [];
  for (const word of words) {
    if (countGraphemes(word) > maxG) {
      if (current.length) {
        chunks.push(current.join(' '));
        current = [];
      }
      chunks.push(...splitLongSpanByGraphemes(word, maxG));
      continue;
    }
    const candidate = current.length ? `${current.join(' ')} ${word}` : word;
    const candLen = countGraphemes(candidate);
    if (current.length > 0 && (candLen > maxG || (candLen > softTarget && current.length >= 2))) {
      chunks.push(current.join(' '));
      current = [word];
    } else {
      current.push(word);
    }
  }
  if (current.length) chunks.push(current.join(' '));
  return chunks;
}

function packClauses(clauses: string[], maxG: number, joiner: string): string[] {
  const expanded: string[] = [];
  const spaced = joiner === ' ';
  for (const clause of clauses) {
    const trimmed = clause.trim();
    if (!trimmed) continue;
    if (countGraphemes(trimmed) <= maxG) {
      expanded.push(trimmed);
    } else if (spaced) {
      expanded.push(...balanceChunksByWord(trimmed.split(/\s+/).filter(Boolean), maxG));
    } else {
      expanded.push(...splitLongSpanByGraphemes(trimmed, maxG));
    }
  }

  const packed: string[] = [];
  for (const piece of expanded) {
    if (packed.length === 0) {
      packed.push(piece);
      continue;
    }
    const merged = `${packed[packed.length - 1]}${joiner}${piece}`;
    if (countGraphemes(merged) <= maxG) {
      packed[packed.length - 1] = merged;
    } else {
      packed.push(piece);
    }
  }
  return packed;
}

function splitAtClauses(text: string): string[] {
  const matches = text.match(/[^。！？!?.;；:：,，、]+[。！？!?.;；:：,，、]*/gu);
  if (!matches) return [text];
  return matches.map(m => m.trim()).filter(Boolean);
}

export function splitShortCuesStrict(text: string, targetLanguage = '', overrideMax?: number): string[] {
  const maxG = overrideMax && overrideMax > 0 ? overrideMax : maxShortCueGraphemes(targetLanguage);
  const spaced = usesWordSpaces(targetLanguage);
  const joiner = spaced ? ' ' : '';
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (countGraphemes(normalized) <= maxG) return [normalized];

  const clauses = splitAtClauses(normalized);
  let pieces = packClauses(clauses, maxG, joiner);

  if (
    pieces.length === 0
    || pieces.some(p => countGraphemes(p) < 1 || countGraphemes(p) > maxG)
    || compactText(pieces.join(joiner)) !== compactText(normalized)
  ) {
    if (spaced) {
      pieces = balanceChunksByWord(normalized.split(/\s+/).filter(Boolean), maxG);
    } else {
      pieces = splitLongSpanByGraphemes(normalized.replace(/\s+/g, ''), maxG);
    }
  }
  return pieces.filter(Boolean);
}

function splitSourceProportionally(sourceText: string, weights: number[]): string[] {
  const n = weights.length;
  const trimmed = sourceText.trim();
  if (n <= 1) return trimmed ? [trimmed] : [];
  const clusters = graphemesOf(trimmed);
  const m = clusters.length;
  const out = new Array<string>(n).fill('');
  if (m === 0) return out;
  if (m <= n) {
    for (let i = 0; i < m; i++) out[i] = clusters[i]!;
    return out;
  }
  const totalW = weights.reduce((acc, w) => acc + (w > 0 ? w : 1), 0);
  const isBreak = (g: string) => /^[\s,.;:!?，。！？；：、]$/.test(g);
  let prevCut = 0;
  let cumW = 0;
  for (let i = 0; i < n - 1; i++) {
    cumW += weights[i]! > 0 ? weights[i]! : 1;
    const minCut = prevCut + 1;
    const maxCut = m - (n - 1 - i);
    const ideal = Math.max(minCut, Math.min(maxCut, Math.round((m * cumW) / totalW)));
    let chosen = ideal;
    let bestDist = 100;
    for (let d = -3; d <= 3; d++) {
      const cand = ideal + d;
      if (cand < minCut || cand > maxCut) continue;
      if (isBreak(clusters[cand - 1]!) && Math.abs(d) < bestDist) {
        bestDist = Math.abs(d);
        chosen = cand;
      }
    }
    out[i] = clusters.slice(prevCut, chosen).join('').trim();
    prevCut = chosen;
  }
  out[n - 1] = clusters.slice(prevCut).join('').trim();
  return out;
}

export function buildTakeShortCues(input: {
  text: string;
  actualStartMs: number;
  actualEndMs: number;
  targetLanguage?: string;
  sourceText?: string;
  origCues?: ReadonlyArray<{ text: string; sourceText?: string }>;
}): CreatorDubbingShortCue[] {
  const spoken = input.text.replace(/\s+/g, ' ').trim();
  if (!spoken) return [];

  const targetLanguage = input.targetLanguage ?? '';
  const maxG = maxShortCueGraphemes(targetLanguage);
  const spaced = usesWordSpaces(targetLanguage);
  const joiner = spaced ? ' ' : '';

  let pieces: string[] = [];
  let pieceSources: Array<string | undefined> = [];

  if (input.origCues && input.origCues.length > 0) {
    const cleanedOrig = input.origCues.map(cue => ({
      text: cue.text.replace(/\s+/g, ' ').trim(),
      sourceText: cue.sourceText?.trim() || undefined
    }));
    const valid = cleanedOrig.every(cue => cue.text.length > 0 && countGraphemes(cue.text) <= maxG)
      && compactText(cleanedOrig.map(c => c.text).join(joiner)) === compactText(spoken);
    if (valid) {
      pieces = cleanedOrig.map(c => c.text);
      pieceSources = cleanedOrig.map(c => c.sourceText);
    }
  }

  if (pieces.length === 0) {
    pieces = splitShortCuesStrict(spoken, targetLanguage, maxG);
  }

  const startMs = Math.max(0, Math.round(input.actualStartMs));
  const minTotal = pieces.length * 50;
  const endMs = Math.max(startMs + minTotal, Math.round(input.actualEndMs));
  const totalMs = endMs - startMs;
  const weights = pieces.map(p => Math.max(1, estimateSpokenUnits(p, targetLanguage)));
  const weightSum = weights.reduce((a, b) => a + b, 0);

  if (pieceSources.length === 0) {
    const sharedSource = input.sourceText?.trim() || '';
    if (!sharedSource) {
      pieceSources = pieces.map(() => undefined);
    } else if (pieces.length <= 1) {
      pieceSources = [sharedSource];
    } else {
      pieceSources = splitSourceProportionally(sharedSource, weights).map(s => s || undefined);
    }
  }

  const out: CreatorDubbingShortCue[] = [];
  let cursor = startMs;
  for (let i = 0; i < pieces.length; i++) {
    let segEnd = endMs;
    if (i < pieces.length - 1) {
      const remainingMin = (pieces.length - 1 - i) * 50;
      const maxEnd = endMs - remainingMin;
      const dur = Math.max(80, Math.round((totalMs * weights[i]!) / weightSum));
      segEnd = Math.min(maxEnd, cursor + dur);
      if (segEnd <= cursor + 20) segEnd = Math.min(maxEnd, cursor + 50);
    }
    const pieceText = spaced ? pieces[i]! : pieces[i]!.trim();
    const src = pieceSources[i];
    out.push({
      startMs: cursor,
      endMs: segEnd,
      text: pieceText,
      ...(src ? { sourceText: src } : {}),
      timingMode: 'estimated_proportional'
    });
    cursor = segEnd;
  }
  return out;
}
