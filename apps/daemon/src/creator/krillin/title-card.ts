import type { CreatorSubtitleRenderRequest } from '@opencreator/protocol';

export const titleCardFrame = { width: 1280, height: 960, videoTop: 110, videoHeight: 718, background: '211C1A' } as const;

export function compileTitleCard(input: Pick<CreatorSubtitleRenderRequest, 'bilingual' | 'subtitlePosition' | 'cues'> & {
  titleCard: NonNullable<CreatorSubtitleRenderRequest['titleCard']>;
}): string {
  const { width, height, videoTop, videoHeight, background } = titleCardFrame;
  const amber = '57B5FF';
  const fill = background.match(/../g)!.reverse().join('');
  const staticEnd = '9:59:59.99';
  const line = (start: string, end: string, style: string, text: string, layer = 1) =>
    `Dialogue: ${layer},${start},${end},${style},,0,0,0,,${text}`;
  const staticLine = (style: string, text: string, layer?: number) => line('0:00:00.00', staticEnd, style, text, layer);
  const box = (x: number, y: number, w: number, h: number, color: string) =>
    staticLine('Title', `{\\an7\\pos(${x},${y})\\c&H${color}&\\p1}m 0 0 l ${w} 0 ${w} ${h} 0 ${h}{\\p0}`, 0);
  const timestamp = (ms: number) => {
    const units = Math.floor(ms / 10);
    return `${Math.floor(units / 360000)}:${String(Math.floor(units / 6000) % 60).padStart(2, '0')}:${String(Math.floor(units / 100) % 60).padStart(2, '0')}.${String(units % 100).padStart(2, '0')}`;
  };
  const text = (value: string) => value.replace(/[{}\\]/g, char => ({ '{': '｛', '}': '｝', '\\': '＼' })[char]!)
    .replace(/[\r\n]+/g, ' ').normalize('NFC').trim();
  // Like the regular subtitle compiler, choose the packaged Latin fallback
  // explicitly so browser libass does not depend on OS fonts for Vietnamese.
  const latinFont = (value: string, bold: boolean) => /(?=[^\x00-\x7f])\p{Script=Latin}/u.test(value)
    ? `{\\fnNoto Sans\\b${bold ? 1 : 0}}` : '';
  const units = (value: string) => [...value].reduce((sum, char) => sum + (/\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(char) ? 1 : 0.68), 0);
  const fit = (value: string, maxSize: number, pixels: number) => Math.min(maxSize, Math.floor(pixels / Math.max(1, units(value))));
  const title = text(input.titleCard.title);
  const source = text(input.titleCard.source);
  const events = [
    box(0, 0, width, videoTop, fill), box(0, videoTop + videoHeight, width, height - videoTop - videoHeight, fill),
    box(26, 30, 5, 50, amber), box(0, videoTop - 3, width, 3, amber)
  ];
  if (title) {
    const separator = title.search(/[:：]/u);
    const styledTitle = separator < 0 ? title : `${title.slice(0, separator + 1)}{\\c&H${amber}&}${title.slice(separator + 1)}`;
    events.push(staticLine('Title', `{\\an4\\pos(48,55)\\fs${fit(title, 56, 1184)}}${latinFont(title, true)}${styledTitle}`));
  }
  if (source) {
    events.push(box(48, 916, 1184, 1, '394A5D'),
      staticLine('Credit', `{\\an6\\pos(1232,938)\\fs${fit(source, 22, 1184)}}${latinFont(source, false)}${source}`));
  }
  for (const cue of input.cues) {
    const target = cue.text.split(/\r?\n/).map(text).filter(Boolean);
    const original = input.bilingual && cue.sourceText ? [text(cue.sourceText)] : [];
    const rows = input.subtitlePosition === 'top' ? [...target, ...original] : [...original, ...target];
    if (!rows.length || cue.endMs <= cue.startMs) continue;
    const fontSize = Math.min(Math.floor(76 / rows.length), ...rows.map(row => fit(row, 39, 1160)));
    if (fontSize < 1) continue;
    const styledRows = rows.map(row => `${latinFont(row, true) || '{\\fn\\b0}'}${row}`);
    events.push(line(timestamp(cue.startMs), timestamp(Math.max(cue.startMs + 10, cue.endMs)), 'Caption',
      `{\\an5\\pos(640,873)\\q2\\fs${fontSize}}${styledRows.join('\\N')}`));
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,OpenCreator Sans Bold,56,&H00F3F6FF,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,4,48,48,0,1
Style: Caption,OpenCreator Sans Bold,39,&H00F4F6FF,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,48,48,0,1
Style: Credit,OpenCreator Sans Medium,22,&H0057B5FF,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,6,48,48,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}
