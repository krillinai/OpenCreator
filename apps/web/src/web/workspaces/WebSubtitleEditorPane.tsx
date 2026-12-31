import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, CircleAlert, Redo2, RefreshCw, Search, Undo2 } from 'lucide-react';
import { DubbingReview, useSegmentPreview } from './DubbingReview.js';
import SubtitleFindReplace from '../../features/dashboard/SubtitleFindReplace.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { formatCompactTime, formatSrtTimestamp } from '../engine/subtitle/srt.js';
import type { CueItem, FittedDubbingSegment } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';

function groupCues(cues: CueItem[], segments: Map<string, FittedDubbingSegment>) {
  const groups: { start: number; rows: CueItem[]; segment?: FittedDubbingSegment }[] = [];
  cues.forEach((cue, start) => {
    const segment = segments.get(cue.id);
    const last = groups.at(-1);
    if (segment && last?.segment === segment) last.rows.push(cue);
    else groups.push({ start, rows: [cue], segment });
  });
  return groups;
}

export function WebSubtitleEditorPane({ session, activeId, selected, seek, reviewTarget, pauseVideo, select }: {
  session: TranslationSession; activeId?: string; selected?: string; seek(cue: CueItem): void;
  reviewTarget?: CueItem; pauseVideo(): void;
  select(id: string): void;
}) {
  const l = useLocalizedCopy();
  const { project, step, segments } = session;
  const { cues, firstAudioPtsSec: offset = 0 } = project;
  const groups = useMemo(() => groupCues(cues, segments), [cues, segments, segments.size]);
  const [find, setFind] = useState(false);
  const [match, setMatch] = useState<number>();
  const [filtered, setFiltered] = useState(false);
  const preview = useSegmentPreview(session, pauseVideo);
  const over = session.overruns;
  const failures = session.failedDubbingCueIds;
  const issues = new Set([...failures, ...over.map(c => c.id)]);
  const onlyIssues = filtered && !!issues.size;
  const [jump, setJump] = useState(0);
  function locate(index: number) {
    setMatch(index);
    setJump(n => n + 1);
  }
  useEffect(() => {
    if (reviewTarget) {
      setFind(false);
      setFiltered(false);
      locate(cues.findIndex(c => c.id === reviewTarget.id));
    }
  }, [reviewTarget]);
  useEffect(() => { if (!issues.size) setFiltered(false); }, [issues.size]);
  useEffect(() => { if (activeId && !find) setMatch(undefined); }, [activeId]);
  function selectRow(id: string) {
    if (!find) setMatch(undefined);
    select(id);
  }
  const list = useRef<HTMLDivElement>(null);
  const searchable = useMemo(() => find ? cues.map((cue, index) => ({
    id: index + 1, text: cue.targetText, sourceText: cue.sourceText,
    start: formatSrtTimestamp(cue.startSec + offset), end: formatSrtTimestamp(cue.endSec + offset)
  })) : [], [find, cues, offset]);
  useEffect(() => {
    const row = list.current?.querySelector(match === undefined ? '[data-active=true]' : '.video-subtitle-cue[data-selected=true]');
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [activeId, match, jump]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || event.defaultPrevented || session.step) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, dialog, .wt-script, .subtitle-editor-settings, [contenteditable=true]')) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && !(event.ctrlKey && key === 'y')) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) session.redo();
      else session.undo();
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [session]);
  // Editing a paid line retires its recording and can move the textarea out of the card.
  const caret = useRef<{ field: HTMLTextAreaElement; index: number; pos: number }>();
  useLayoutEffect(() => {
    const saved = caret.current;
    caret.current = undefined;
    if (!saved || saved.field.isConnected) return;
    const field = list.current?.querySelectorAll<HTMLTextAreaElement>(`.${saved.field.className}`)[saved.index];
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(saved.pos, saved.pos);
  }, [cues]);
  function edit(index: number, field: HTMLTextAreaElement, key: 'sourceText' | 'targetText') {
    if (field === document.activeElement && segments.has(cues[index]!.id)) {
      caret.current = { field, index, pos: field.selectionStart };
    }
    session.change({ cues: cues.map((c, i) => i === index ? { ...c, [key]: field.value } : c) });
  }
  const focusedId = match === undefined ? activeId ?? selected : cues[match]?.id;
  function row(cue: CueItem, index: number, hidden: boolean) {
    const start = formatCompactTime(cue.startSec + offset);
    const end = formatCompactTime(cue.endSec + offset);
    return <div key={cue.id} role="listitem" className="video-subtitle-cue" hidden={hidden} data-active={cue.id === activeId && !hidden}
      data-selected={match === index || (match === undefined && selected === cue.id)} data-focused={cue.id === focusedId}
      onClick={() => selectRow(cue.id)}>
      <button className="video-subtitle-cue-time" disabled={!session.url} onClick={() => seek(cue)} title={`${start}–${end}`}>
        <strong>{String(index + 1).padStart(2, '0')}</strong>
        <small>{start.split('.')[0]}–{end.split('.')[0]}</small>
      </button>
      <div className="video-subtitle-cue-lines" onFocus={() => selectRow(cue.id)}>
        <div className="video-subtitle-cue-pair">
          <textarea rows={2} dir="auto" className="video-subtitle-cue-source" aria-label={l(`原文 ${index + 1}`, `Source ${index + 1}`)}
            readOnly={!!step} value={cue.sourceText} onChange={event => edit(index, event.currentTarget, 'sourceText')} />
          <textarea rows={2} dir="auto" className="video-subtitle-cue-translation" aria-label={l(`译文 ${index + 1}`, `Translation ${index + 1}`)}
            readOnly={!!step} value={cue.targetText} onChange={event => edit(index, event.currentTarget, 'targetText')} />
        </div>
      </div>
    </div>;
  }
  const close = () => { setFind(false); setMatch(undefined); };
  const filterLabel = onlyIssues ? l('全部', 'Show all') : l('仅看异常', 'Issues only');
  return <section className="video-result-output-column" aria-label={l('字幕列表', 'Subtitle editor')}>
    <header className="subtitle-review-pane-heading">
      <h3>{l('字幕列表', 'Subtitles')} <small>({cues.length})</small></h3>
      {issues.size > 0 && <div className="wt-issues subtitle-review-list-actions">
        <button aria-pressed={onlyIssues} aria-label={filterLabel} title={filterLabel}
          onClick={() => {
            close();
            preview.stop();
            setFiltered(!onlyIssues);
            if (!onlyIssues) locate(cues.findIndex(c => issues.has(c.id)));
          }}>
          <CircleAlert size={13} />
          {over.length > 0 && <strong>{l(`${over.length} 段超出 1.10×`, `${over.length} over 1.10×`)}</strong>}
          {failures.length > 0 && <strong className="wt-issue">{l(`${failures.length} 行配音失败`, `${failures.length} ${failures.length === 1 ? 'line' : 'lines'} failed`)}</strong>}
        </button>
        <button title={l('下一处异常', 'Next issue')} onClick={() => {
          const next = cues.findIndex((c, i) => i > (match ?? -1) && issues.has(c.id));
          setFind(false);
          locate(next < 0 ? cues.findIndex(c => issues.has(c.id)) : next);
        }}><ArrowDown size={13} /></button>
        {!!failures.length && <button disabled={!!step} aria-label={l('仅重试失败行', 'Retry failed lines')}
          title={l('仅重试失败行', 'Retry failed lines')} onClick={() => void session.retryFailed()}>
          <RefreshCw size={13} /><span>{l('重试失败行', 'Retry failed')}</span></button>}
      </div>}
      <div className="subtitle-review-list-actions">
        <button aria-expanded={find} title={l('查找', 'Find')} disabled={!cues.length} onClick={() => { setFiltered(false); find ? close() : setFind(true); }}>
          <Search size={15} /></button>
        <button title={l('撤销', 'Undo')} aria-label={l('撤销', 'Undo')} disabled={!session.canUndo} onClick={() => session.undo()}><Undo2 size={15} /></button>
        <button title={l('重做', 'Redo')} aria-label={l('重做', 'Redo')} disabled={!session.canRedo} onClick={() => session.redo()}><Redo2 size={15} /></button>
      </div>
    </header>
    {find && <div className="subtitle-review-find"><SubtitleFindReplace cues={searchable} readOnly={!!step}
      onClose={close} onLocate={result => setMatch(result?.cueIndex)}
      onChange={updated => session.change({ cues: cues.map((cue, index) => {
        const next = updated[index];
        return !next || next === searchable[index] ? cue :
          { ...cue, sourceText: next.sourceText ?? cue.sourceText, targetText: next.text };
      }) })} /></div>}
    <div className="subtitle-editor-column-labels"><span>{l('时间', 'Time')}</span>
      <span>{l('原文', 'Source')}</span><span>{l('译文', 'Translation')}</span></div>
    <div ref={list} className="video-subtitle-editor" role="list">
      {groups.map(({ rows, start, segment }) => {
        const cue = rows[0]!;
        const hidden = onlyIssues && !rows.some(c => issues.has(c.id));
        if (!segment && !issues.has(cue.id) && !session.needsRedubFor(cue.id)) return row(cue, start, hidden);
        return <div key={cue.id} className="wt-take-group" role="presentation" hidden={hidden}
          data-current={rows.some(c => c.id === focusedId)}>
          {rows.map((c, i) => row(c, start + i, false))}
          <DubbingReview session={session} cue={cue} index={start} preview={preview} segment={segment} />
        </div>;
      })}
    </div>
  </section>;
}
