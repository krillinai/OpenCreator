import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, Mic2, Play, Square, Undo2, Wand2 } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { CueItem, FittedDubbingSegment } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';

// One context for all rows in this editor. No seeking or playback-rate changes.
export function useSegmentPreview(session: TranslationSession, pauseVideo: () => void) {
  const context = useRef<AudioContext>();
  const source = useRef<AudioBufferSourceNode>();
  const [playing, setPlaying] = useState<FittedDubbingSegment>();
  const [failed, setFailed] = useState<FittedDubbingSegment>();
  const stop = useCallback(() => {
    if (source.current) {
      source.current.onended = null;
      source.current.stop();
      source.current.disconnect();
      source.current = undefined;
    }
    setPlaying(undefined);
  }, []);
  useEffect(() => {
    document.addEventListener('play', stop, true);
    return () => {
      document.removeEventListener('play', stop, true);
      stop();
      void context.current?.close();
      context.current = undefined;
    };
  }, [stop]);
  useEffect(() => {
    if (playing && (session.step || session.segments.get(playing.cueId) !== playing)) stop();
  });
  function toggle(segment: FittedDubbingSegment) {
    stop();
    setFailed(undefined);
    if (segment === playing) return;
    pauseVideo();
    try {
      const ctx = context.current ??= new AudioContext();
      const node = source.current = ctx.createBufferSource();
      node.buffer = session.engine!.speechBuffer(ctx, segment);
      node.connect(ctx.destination);
      node.onended = () => {
        node.disconnect();
        if (source.current === node) { source.current = undefined; setPlaying(undefined); }
      };
      void ctx.resume().catch(() => {
        if (source.current === node) { stop(); setFailed(segment); }
      });
      node.start();
      setPlaying(segment);
    } catch {
      source.current?.disconnect();
      source.current = undefined;
      setFailed(segment);
    }
  }
  return { playing, failed, toggle, stop };
}

export function DubbingReview({ session, cue, index, preview, segment }: {
  session: TranslationSession; cue: CueItem; index: number;
  preview: ReturnType<typeof useSegmentPreview>; segment?: FittedDubbingSegment;
}) {
  const l = useLocalizedCopy();
  const [expanded, setExpanded] = useState(false);
  const spoken = segment?.spokenText ?? segment?.text ?? '';
  const [draft, setDraft] = useState(spoken);
  useEffect(() => setDraft(spoken), [segment, spoken]);
  const count = segment?.cueIds?.length ?? 1;
  const number = (n: number) => String(n).padStart(2, '0');
  const range = count > 1 ? `${number(index + 1)}–${number(index + count)}` : number(index + 1);
  const display = session.project.cues.slice(index, index + count).map(c => c.targetText.trim())
    .join(/^(zh|ja|ko)/.test(session.project.targetLanguage) ? '' : ' ');
  const busy = !!session.step;
  const dirty = draft.trim() !== spoken;
  const playing = !!segment && preview.playing === segment;
  const overrun = segment?.status === 'needs_shorten';
  const failed = session.failedDubbingCueIds.includes(cue.id);
  if (segment?.skipTts) return <small className="wt-silent">{l('静音', 'Silent')}</small>;
  return <div className="wt-review">
    <div className="subtitle-review-list-actions wt-retake">
      {count > 1 && <span className="wt-range">{range}</span>}
      {failed && <span className="wt-issue">{l('配音失败', 'Failed')}</span>}
      {segment && <>
        <span className="subtitle-dubbing-ratio" data-tone={overrun ? 'danger' : 'normal'}
          title={overrun ? l(`建议缩字，实际播放 ${segment.speedFactor.toFixed(2)}×`, `Shorten this segment. Plays at ${segment.speedFactor.toFixed(2)}×`) : undefined}>
          {overrun ? l(`需 ${(segment.naturalDurationMs / segment.borrowedWindowMs).toFixed(2)}×`,
            `Needs ${(segment.naturalDurationMs / segment.borrowedWindowMs).toFixed(2)}×`) : `${segment.speedFactor.toFixed(2)}×`}</span>
        <button disabled={busy} aria-pressed={playing} onClick={() => preview.toggle(segment)}>
          {playing ? <Square size={12} /> : <Play size={12} />}{playing ? l('停止', 'Stop') : l('试听本段', 'Play')}</button>
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <AudioLines size={14} />{l('朗读稿', 'Script')}{dirty && ' *'}</button>
      </>}
      <button disabled={busy || dirty || !cue.targetText.trim()} onClick={() => void session.generate(cue, true)}>
        <Wand2 size={13} />{l('缩字重配', 'Shorten and redub')}</button>
      <button disabled={busy || (segment ? !draft.trim() : !cue.targetText.trim())}
        onClick={() => void (dirty ? session.redubDialogue(cue, draft) : session.generate(cue))}>
        <Mic2 size={13} />{l('重新配音', 'Redub')}</button>
    </div>
    {segment && (expanded || spoken !== display || segment.previousSpokenText) &&
      <div className="wt-script" data-expanded={expanded}>
        {expanded && <textarea rows={2} dir="auto" aria-label={l(`朗读稿 ${range}`, `Dubbing script ${range}`)}
          readOnly={busy} value={draft} onChange={e => setDraft(e.target.value)} />}
        <div className="subtitle-review-list-actions">
          {(spoken !== display || dirty) && <small>{dirty ? l('重配后生效', 'Redub to apply changes')
            : l('配音台词与画面字幕不同', 'Dialogue differs from subtitles')}</small>}
          {segment.previousSpokenText && <button disabled={busy} onClick={() => void session.undoRewrite(cue)}
            title={segment.previousSpokenText}><Undo2 size={13} />{l('撤销 AI 改写', 'Undo AI rewrite')}</button>}
        </div>
      </div>}
    {segment && preview.failed === segment && <small role="alert">{l('无法试听本段', 'Could not play segment')}</small>}
  </div>;
}
