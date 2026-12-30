import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic2, Redo2, Search, Undo2, Wand2 } from 'lucide-react';
import SubtitleFindReplace from '../../features/dashboard/SubtitleFindReplace.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { formatCompactTime, formatSrtTimestamp } from '../engine/subtitle/srt.js';
import type { CueItem } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';

export function WebSubtitleEditorPane({ session, activeId, seek }: {
  session: TranslationSession; activeId?: string; seek(cue: CueItem): void;
}) {
  const l = useLocalizedCopy();
  const { project, step } = session;
  const { cues, firstAudioPtsSec: offset = 0 } = project;
  const [find, setFind] = useState(false);
  const [match, setMatch] = useState<number>();
  const list = useRef<HTMLDivElement>(null);
  const searchable = useMemo(() => find ? cues.map((cue, index) => ({
    id: index + 1, text: cue.targetText, sourceText: cue.sourceText,
    start: formatSrtTimestamp(cue.startSec + offset), end: formatSrtTimestamp(cue.endSec + offset)
  })) : [], [find, cues, offset]);
  useEffect(() => {
    const row = list.current?.querySelector(match === undefined ? '[data-active=true]' : '[data-selected=true]');
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [activeId, match]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || event.defaultPrevented || session.step) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, dialog, .subtitle-editor-settings, [contenteditable=true]')) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && !(event.ctrlKey && key === 'y')) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) session.redo();
      else session.undo();
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [session]);
  const edit = (cue: CueItem, patch: Partial<CueItem>) =>
    session.change({ cues: cues.map(c => c === cue ? { ...cue, ...patch } : c) });
  const close = () => { setFind(false); setMatch(undefined); };
  return <section className="video-result-output-column" aria-label={l('字幕列表', 'Subtitle editor')}>
    <header className="subtitle-review-pane-heading">
      <h3>{l('字幕列表', 'Subtitles')} <small>({cues.length})</small></h3>
      <div className="subtitle-review-list-actions">
        <button aria-expanded={find} disabled={!cues.length} onClick={() => find ? close() : setFind(true)}>
          <Search size={15} />{l('查找', 'Find')}</button>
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
      {cues.map((cue, index) => {
        const segment = session.segments.get(cue.id);
        const needsShortening = segment?.status === 'needs_shorten';
        const start = formatCompactTime(cue.startSec + offset);
        const end = formatCompactTime(cue.endSec + offset);
        return <div key={cue.id} role="listitem" className="video-subtitle-cue" data-active={cue.id === activeId}
          data-selected={match === index} data-focused={cue.id === activeId || match === index}>
          <button className="video-subtitle-cue-time" disabled={!session.url} onClick={() => seek(cue)} title={`${start}–${end}`}>
            <strong>{String(index + 1).padStart(2, '0')}</strong>
            <small>{start.split('.')[0]}–{end.split('.')[0]}</small>
          </button>
          <div className="video-subtitle-cue-lines">
            <div className="video-subtitle-cue-pair">
              <textarea rows={2} dir="auto" className="video-subtitle-cue-source" aria-label={l(`原文 ${index + 1}`, `Source ${index + 1}`)}
                readOnly={!!step} value={cue.sourceText} onChange={event => edit(cue, { sourceText: event.target.value })} />
              <textarea rows={2} dir="auto" className="video-subtitle-cue-translation" aria-label={l(`译文 ${index + 1}`, `Translation ${index + 1}`)}
                readOnly={!!step} value={cue.targetText} onChange={event => edit(cue, { targetText: event.target.value })} />
            </div>
            {(project.dubbing || segment) && <div className="subtitle-review-list-actions wt-retake" data-attention={needsShortening}>
              {segment && <span className="subtitle-dubbing-ratio" data-tone={needsShortening ? 'danger' : segment.speedFactor > 1.1 ? 'warning' : 'normal'}>
                {segment.speedFactor.toFixed(2)}×{needsShortening && l(' · 建议缩字', ' · Shorten')}</span>}
              <button disabled={!!step || !cue.targetText.trim()} onClick={() => void session.generate(cue, true)}>
                <Wand2 size={13} />{l('缩字重配', 'Shorten and redub')}</button>
              <button disabled={!!step || !cue.targetText.trim()} onClick={() => void session.generate(cue)}>
                <Mic2 size={13} />{l('重新配音', 'Redub')}</button>
            </div>}
          </div>
        </div>;
      })}
    </div>
  </section>;
}
