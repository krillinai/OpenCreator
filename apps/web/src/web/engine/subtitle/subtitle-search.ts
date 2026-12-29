import type { CueItem } from '../types/subtitle.js';

export type SubtitleSearchScope = 'targetText' | 'sourceText' | 'all';
export type SubtitleMatch = { cueId: string; cueIndex: number; field: 'targetText' | 'sourceText'; start: number; end: number };

export function findSubtitleMatches(cues: CueItem[], query: string, scope: SubtitleSearchScope, matchCase: boolean): SubtitleMatch[] {
  if (!query) return [];
  // Escape user text: punctuation and replacement tokens are always literal.
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');
  const fields = scope === 'all' ? ['sourceText', 'targetText'] as const : [scope];
  return cues.flatMap((cue, cueIndex) => fields.flatMap(field => {
    const text = cue[field];
    if (text === undefined) return [];
    return Array.from(text.matchAll(pattern), match => ({ cueId: cue.id, cueIndex, field,
      start: match.index, end: match.index + match[0].length }));
  }));
}

export function replaceSubtitleMatches(cues: CueItem[], matches: SubtitleMatch[], replacement: string): CueItem[] {
  const byCue = new Map<string, SubtitleMatch[]>();
  for (const match of matches) {
    const group = byCue.get(match.cueId);
    if (group) group.push(match);
    else byCue.set(match.cueId, [match]);
  }
  return cues.map(cue => {
    const found = byCue.get(cue.id);
    if (!found) return cue;
    const next = { ...cue };
    // Work backwards so replacements never invalidate the remaining offsets.
    for (const match of [...found].sort((a, b) => b.start - a.start)) {
      const text = next[match.field];
      next[match.field] = text.slice(0, match.start) + replacement + text.slice(match.end);
    }
    return next;
  });
}
