import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, Captions, Mic2, Play, Square, Undo2, Wand2 } from 'lucide-react';
import { distributeDialogue } from '../engine/subtitle/dubbing-captions.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { isDubbingOverrun, type CueItem, type FittedDubbingSegment } from '../engine/types.js';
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
  const rows = session.project.cues.slice(index, index + count);
  const display = rows.map(c => c.targetText.trim()).join(' ');
  const busy = !!session.step;
  const dirty = draft.trim() !== spoken;
  const playing = !!segment && preview.playing === segment;
  const overrun = isDubbingOverrun(segment);
  const ratio = segment ? segment.naturalDurationMs / segment.borrowedWindowMs : 0;
  const required = ratio.toFixed(2);
  const speedHint = ratio > 1.25
    ? l(`超出 1.25× 最高加速上限（需 ${required}×），末尾可能在下句起点衔接裁切；建议点「缩短并重配」`,
      `Exceeds the 1.25× speed cap (needs ${required}×); the tail may trim at the next cue. Click Shorten & redub.`)
    : l(`已按 ${required}× 加速完整播放（无截断）；可点「缩短并重配」精简台词以恢复自然语速`,
      `Playing complete audio at ${required}× speed (no cutoff). Click Shorten & redub to tighten wording for natural pace.`);
  const failed = (segment?.cueIds ?? [cue.id]).some(id => session.failedDubbingCueIds.includes(id));
  const normalized = (s: string) => s.replace(/\s+/g, ' ').trim();
  const edited = normalized(spoken) !== normalized(display) &&
    normalized(spoken) !== normalized(rows.map(c => c.targetText.trim()).join(''));
  const canSync = expanded && edited && !!distributeDialogue(spoken, rows);
  const script = edited ? l('已改配音稿', 'Script edited') : l('配音稿', 'Script');
  const shorten = l('缩短并重配', 'Shorten & redub');
  const redub = failed ? l('重试', 'Retry') : l('重配', 'Redub');
  if (segment?.skipTts) return <small className="wt-silent">{l('静音', 'Silent')}</small>;
  return <div className="wt-review" data-expanded={expanded} data-disclosure={segment && !overrun && !failed ? 'auto' : 'always'}>
    <div className="subtitle-review-list-actions wt-retake">
      <div className="wt-take-info">
        {segment && <button className="wt-listen" title={playing ? l('停止', 'Stop') : l('试听本段', 'Play')}
          disabled={busy} aria-pressed={playing} onClick={() => preview.toggle(segment)}>
          {playing ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
          <span className="wt-sr">{playing ? l('停止', 'Stop') : l('试听本段', 'Play')}</span></button>}
        {count > 1 && <span className="wt-range">{l(`合句配音 ${range}`, `Combined ${range}`)}</span>}
        {failed && <span className="wt-issue">{l('配音失败', 'Failed')}</span>}
        {!failed && !segment && <span className="wt-issue">{l('需重新配音', 'Needs redub')}</span>}
        {segment && <span className="subtitle-dubbing-ratio" data-tone={overrun ? 'warning' : 'normal'}
          title={overrun ? speedHint : undefined}>
          {segment.status === 'pending_fit' ? l('待对齐', 'Pending fit') : overrun ? l(`偏快 ${required}×`,
            `${required}× fast`) : `${segment.speedFactor.toFixed(2)}×`}</span>}
      </div>
      <div className="wt-take-actions">
        {segment && <button data-urgent={overrun} title={shorten} aria-label={shorten}
          disabled={busy || dirty || !cue.targetText.trim()} onClick={() => void session.generate(cue, true)}>
          <Wand2 size={13} /><span>{shorten}</span></button>}
        {segment && <button data-edited={edited} title={script} aria-label={script} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <AudioLines size={14} /><span>{script}{dirty && ' *'}</span></button>}
        <button title={redub} aria-label={redub} disabled={busy || (segment ? !draft.trim() : !cue.targetText.trim())}
          onClick={() => void (dirty ? session.redubDialogue(cue, draft) : session.generate(cue))}>
          <Mic2 size={13} /><span>{redub}</span></button>
        {segment?.previousSpokenText && <button disabled={busy || session.refitting} onClick={() => void session.undoRewrite(cue)}
          aria-label={l('撤销配音稿修改', 'Undo script edit')} title={segment.previousTake
            ? segment.previousTake.wav ? l('恢复原字幕和原配音，不扣积分', 'Restore subtitles and audio at no cost')
              : l('恢复同步前的字幕，保留当前配音', 'Undo subtitle sync and keep the current audio')
            : l(`撤销，恢复「${segment.previousSpokenText}」`, `Undo and restore “${segment.previousSpokenText}”`)}>
          <Undo2 size={13} /><span>{l('撤销', 'Undo')}</span></button>}
      </div>
    </div>
    {segment && expanded &&
      <div className="wt-script" data-expanded={expanded}>
        <small>{l('仅影响 AI 配音口播，不改画面字幕', 'Affects AI dubbing only; on-screen subtitles stay unchanged')}</small>
        <textarea rows={2} dir="auto" aria-label={l(`配音稿 ${range}`, `Dubbing script ${range}`)}
          readOnly={busy} value={draft} onChange={e => setDraft(e.target.value)} />
        {edited && <div className="subtitle-review-list-actions wt-sync">
          <small>{canSync ? l('当前口播与画面字幕不同', 'Audio differs from subtitles.')
            : l('口播过短，无法分配到每一行，已保留原字幕。', 'Too few words for every line. Original subtitles kept.')}</small>
          <button disabled={busy || session.refitting || dirty || !canSync} onClick={() => void session.syncToSubtitles(cue)}>
            <Captions size={14} />{l('同步到字幕', 'Sync to subtitles')}</button>
        </div>}
        {dirty && <small>{l('重配后生效', 'Redub to apply changes')}</small>}
      </div>}
    {segment && preview.failed === segment && <small role="alert">{l('无法试听本段', 'Could not play segment')}</small>}
  </div>;
}
