import type { CueItem, ProjectState } from '../types.js';

export function projectTimeline(project: ProjectState): CueItem[] {
  const offset = project.firstAudioPtsSec ?? 0;
  const limit = Math.min(project.durationSec ?? Infinity, project.clipLimitSec ?? Infinity);
  const captions = project.voiceCaptions?.[`${project.voiceModel}:${project.voiceId}`];
  return project.cues.map(cue => ({
    ...cue, ...(captions?.[cue.id] === '' && !cue.targetText && { silentTarget: true }),
    startSec: Math.max(0, cue.startSec + offset), endSec: Math.min(limit, cue.endSec + offset)
  })).filter(cue => cue.endSec > cue.startSec);
}

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  primary: string;
  secondary: string;
}

export function toRenderCue(item: CueItem & { silentTarget?: boolean }): SubtitleCue {
  const { id, startSec, endSec, sourceText, targetText } = item;
  return targetText.trim() || item.silentTarget
    ? { id, startSec, endSec, primary: targetText, secondary: sourceText }
    : { id, startSec, endSec, primary: sourceText, secondary: '' };
}

export function serializeSrtVariant(cues: CueItem[], mode: 'bilingual' | 'target' | 'source'): string {
  return serializeSrt(cues.map(item => {
    const cue = toRenderCue(item);
    if (mode === 'source' || (mode === 'bilingual' && !cue.primary)) {
      cue.primary = item.sourceText;
      cue.secondary = '';
    }
    if (mode !== 'bilingual') cue.secondary = '';
    return cue;
  }).filter(cue => cue.primary.trim()));
}

const TIMESTAMP_LINE_RE =
  /^\s*((?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[,.]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[,.]\d{1,3})?)/;

export function parseTimestampToSec(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }

  const normalized = trimmed.replace(',', '.');
  const parts = normalized.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    minutes < 0 ||
    seconds < 0
  ) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

export function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

export function formatCompactTime(sec: number): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(m)}:${pad2(s)}.${pad3(ms)}`;
}

export function parseSrt(input: string): SubtitleCue[] {
  const cleaned = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!cleaned) return [];

  const blocks = cleaned.split(/\n[ \t]*\n+/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const rawLines = block.split('\n');
    let tsIndex = -1;
    let match: RegExpMatchArray | null = null;
    for (let i = 0; i < Math.min(rawLines.length, 3); i++) {
      const m = rawLines[i]?.match(TIMESTAMP_LINE_RE);
      if (m) {
        tsIndex = i;
        match = m;
        break;
      }
    }
    if (tsIndex === -1 || !match?.[1] || !match[2]) continue;

    const startSec = parseTimestampToSec(match[1]);
    const endSecRaw = parseTimestampToSec(match[2]);
    if (startSec === null || endSecRaw === null) continue;

    const endSec = endSecRaw > startSec ? endSecRaw : Number((startSec + 0.1).toFixed(3));
    const textLines = rawLines
      .slice(tsIndex + 1)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (!textLines[0]) continue;

    const primary = textLines[0];
    const secondary = textLines.length > 1 ? textLines.slice(1).join(' ') : '';
    cues.push({
      id: `cue-${cues.length + 1}`,
      startSec,
      endSec,
      primary,
      secondary
    });
  }

  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  return cues.map((cue, idx) => ({ ...cue, id: `cue-${idx + 1}` }));
}

export function serializeSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue, idx) => {
      const lines = [
        String(idx + 1),
        `${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}`,
        cue.primary.trim()
      ];
      if (cue.secondary.trim()) lines.push(cue.secondary.trim());
      return lines.join('\n');
    })
    .join('\n\n');
}

export function findActiveCue(cues: SubtitleCue[], timeSec: number): SubtitleCue | null {
  if (!Number.isFinite(timeSec) || cues.length === 0) return null;
  for (const cue of cues) {
    if (timeSec >= cue.startSec && timeSec < cue.endSec) {
      return cue;
    }
  }
  return null;
}

export function createSampleBilingualCues(
  durationSec: number, captions: ReadonlyArray<Pick<SubtitleCue, 'primary' | 'secondary'>>
): SubtitleCue[] {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0.5 ? durationSec : 10;
  const startOffset = Math.min(0.12, safeDuration * 0.02);
  const endLimit = Math.max(startOffset + 0.4, safeDuration - Math.min(0.1, safeDuration * 0.015));
  const usableSpan = endLimit - startOffset;
  const segLen = usableSpan / captions.length;

  let cursor = startOffset;
  return captions.map((tpl, idx) => {
    const startSec = Number(cursor.toFixed(3));
    const endSec = Number(
      (idx === captions.length - 1 ? endLimit : cursor + segLen).toFixed(3)
    );
    cursor += segLen;
    return {
      id: `cue-${idx + 1}`,
      startSec,
      endSec: Math.max(endSec, Number((startSec + 0.1).toFixed(3))),
      primary: tpl.primary,
      secondary: tpl.secondary
    };
  });
}
