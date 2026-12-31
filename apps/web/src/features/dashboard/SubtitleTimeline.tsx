import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { AudioLines, Captions, ChevronDown, ChevronUp, Merge, Mic2, Pause, Play, Scissors, ZoomIn, ZoomOut } from 'lucide-react';
import type { CreatorDubbingSegment } from '@opencreator/protocol';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { SubtitleCue } from './VideoTranslationResultWorkspace.js';
import { DubbingRatio, dubbingRatioTone, dubbingTakeRatio, formatDubbingRatio, matchesDubbingWindow } from './TimelineDubbing.js';
import { mergeSubtitle, retimeSubtitle, splitSubtitle, subtitleCueShortTime, subtitleSeconds, subtitleTimestamp, waveformPeaks } from './subtitle-editing.js';

// Keep waveform decoding bounded while allowing normal high-bitrate videos.
const MAX_WAVEFORM_BYTES = 256 * 1024 * 1024;

function waveformSvgPath(peaks: number[]) {
  const sortedPeaks = peaks.filter(Number.isFinite).sort((left, right) => left - right);
  const reference = sortedPeaks[Math.floor(Math.max(0, sortedPeaks.length - 1) * .98)] ?? 0;
  // Ignore a small noise floor while preserving useful differences between speech levels.
  const floor = Math.min(reference, Math.max(.005, reference * .04));
  const range = reference - floor;
  return peaks.map((peak, i, all) => {
    const x = i * 10000 / Math.max(1, all.length - 1);
    const normalized = range > 0
      ? Math.pow(Math.min(1, Math.max(0, (peak - floor) / range)), 1.1)
      : 0;
    return `M${x.toFixed(1)},${(30 - normalized * 28).toFixed(1)}v${(normalized * 56).toFixed(1)}`;
  }).join('');
}

function useWaveform(src: string | undefined, duration: number) {
  const [result, setResult] = useState<{ src?: string; peaks: number[]; duration: number; status: 'loading' | 'ready' | 'unavailable' }>({ peaks: [], duration: 0, status: 'loading' });
  useEffect(() => {
    if (!src) return;
    const controller = new AbortController();
    if (duration > 1800) {
      setResult({ src, peaks: [], duration: 0, status: 'unavailable' });
      return;
    }
    setResult({ src, peaks: [], duration: 0, status: 'loading' });
    void (async () => {
      const response = await fetch(src, { signal: controller.signal });
      if (!response.ok || Number(response.headers.get('content-length')) > MAX_WAVEFORM_BYTES || !response.body) throw new Error('Waveform input unavailable');
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_WAVEFORM_BYTES) throw new Error('Waveform input too large');
          chunks.push(value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      if (controller.signal.aborted) return;
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      // Decode at a low sample rate: the waveform needs amplitude, not playback-quality PCM.
      const context = new OfflineAudioContext(1, 1, 8000);
      const audio = await context.decodeAudioData(bytes.buffer);
      if (controller.signal.aborted) return;
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
      // Keep enough detail for zooming without drawing many sub-pixel bars in the default view.
      setResult({ src, peaks: waveformPeaks(channels, Math.min(4000, Math.ceil(audio.duration * 6))), duration: audio.duration, status: 'ready' });
    })().catch(() => {
      if (!controller.signal.aborted) setResult({ src, peaks: [], duration: 0, status: 'unavailable' });
    });
    return () => controller.abort();
  }, [src, duration > 1800]);
  return result.src === src ? result : { peaks: [], duration: 0, status: 'loading' as const };
}

export default function SubtitleTimeline(props: {
  externalWaveform?: { peaks: number[]; duration: number; status: 'loading' | 'ready' | 'unavailable' };
  extraToolbarActions?: ReactNode;
  defaultCollapsed?: boolean;
  defaultHeight?: number;
  onLayoutChange?(layout: { collapsed: boolean; height: number }): void;
  cues: SubtitleCue[];
  src?: string;
  renderedAudio?: boolean;
  voiceSrc?: string;
  review?: { timing: boolean; onToggleTiming(): void };
  dubbing?: {
    visible: boolean;
    segments: CreatorDubbingSegment[];
    selectedId?: string;
    onToggle(): void;
    onSelect(id: string): void;
  };
  currentTime: number;
  duration: number;
  playing: boolean;
  selectedId?: number;
  readOnly: boolean;
  onSelect(id: number): void;
  onSeek(time: number): void;
  onTogglePlay(): void;
  onPlaybackChange(playing: boolean): void;
  onChange(cues: SubtitleCue[]): void;
}) {
  const l = useLocalizedCopy();
  const [zoom, setZoom] = useState(1);
  const [collapsed, setCollapsed] = useState(Boolean(props.defaultCollapsed));
  const [height, setHeight] = useState(props.defaultHeight ?? 200);
  const [viewportWidth, setViewportWidth] = useState(900);
  const [error, setError] = useState('');
  const [dragCue, setDragCue] = useState<SubtitleCue>();
  const drag = useRef<{ cue: SubtitleCue; x: number; mode: 'move' | 'start' | 'end'; pixelsPerSecond: number }>();
  const scrub = useRef<{ pointerId: number; resume: boolean }>();
  const trackRef = useRef<HTMLDivElement>(null);
  const trackViewportRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const waveformSrc = props.voiceSrc ?? props.src;
  const external = !!props.externalWaveform;
  const internal = useWaveform(collapsed || external ? undefined : waveformSrc, props.duration);
  const waveform = props.externalWaveform ?? internal;
  const minHeight = external ? 152 : 160;
  const maxHeight = external ? 360 : window.innerHeight * .5;
  const duration = Math.max(1, props.duration, waveform.duration, ...props.cues.map(cue => subtitleSeconds(cue.end) || 0),
    ...(props.review ? props.dubbing?.segments.map(segment => segment.endMs / 1000) ?? [] : []));
  const review = props.review;
  const showCues = !review || review.timing || !props.dubbing?.segments.length;
  const timing = !review || review.timing;
  const clipTop = review ? 30 : external ? 54 : 98;
  const laneHeight = external ? 26 : 40;
  const dubbing = props.dubbing?.visible && (!review || !review.timing) && (!review || props.dubbing.segments.length > 0) ? props.dubbing : undefined;
  const compareDubbing = Boolean(review && dubbing);
  const selectedDubbingIndex = compareDubbing
    ? dubbing?.segments.findIndex(segment => segment.id === dubbing.selectedId) ?? -1 : -1;
  const selectedDubbing = dubbing?.segments[selectedDubbingIndex];
  const sourceLabel = l('原文', 'Original', 'Original');
  const dubbingLabel = review || external ? l('配音', 'Dubbing', 'Dubbning') : l('配音片段', 'Dubbing segments', 'Dubbningssegment');
  const selected = props.cues.find(cue => cue.id === props.selectedId);
  const canSplit = selected && props.currentTime - subtitleSeconds(selected.start) >= 0.08
    && subtitleSeconds(selected.end) - props.currentTime >= 0.08;
  const canMerge = selected && props.cues.findIndex(cue => cue.id === selected.id) < props.cues.length - 1;
  const displayed = dragCue ? props.cues.map(cue => cue.id === dragCue.id ? dragCue : cue) : props.cues;
  const lanes: number[] = [];
  const positioned = displayed.map(cue => {
    const start = subtitleSeconds(cue.start), end = subtitleSeconds(cue.end);
    let lane = lanes.findIndex(until => until <= start);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = end;
    return { cue, start, end, lane };
  });
  const rulerWindows = review ? (compareDubbing && dubbing
    ? dubbing.segments.map(segment => ({ key: segment.id, start: segment.startMs / 1000, end: segment.endMs / 1000 }))
    : positioned.map(({ cue, start, end }) => ({ key: cue.id, start, end })))
    .filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && end > start)
    .sort((a, b) => a.start - b.start || b.end - a.end) : [];
  const selectedWindow = selectedDubbing
    ? { start: selectedDubbing.startMs / 1000, end: selectedDubbing.endMs / 1000 }
    : selected && { start: subtitleSeconds(selected.start), end: subtitleSeconds(selected.end) };
  const hasSelectedWindow = selectedWindow && Number.isFinite(selectedWindow.start) && Number.isFinite(selectedWindow.end);
  const tickCount = Math.max(2, Math.round(Math.floor(viewportWidth / 110) * zoom));
  const dubbingTop = clipTop + (compareDubbing ? 32 : showCues ? Math.max(1, lanes.length) * laneHeight : 0);
  const waveformTop = review ? compareDubbing ? dubbingTop + 32 : clipTop + Math.max(1, lanes.length) * 40 : 33;
  const trackHeight = review ? waveformTop + 38 : clipTop + (external ? 0 : 7) + Math.max(1, lanes.length) * laneHeight * (dubbing ? 2 : 1);
  const waveformPath = useMemo(() => waveformSvgPath(waveform.peaks), [waveform.peaks]);

  useEffect(() => { props.onLayoutChange?.({ collapsed, height }); }, [collapsed, height, props.onLayoutChange]);

  useEffect(() => {
    const viewport = trackViewportRef.current;
    if (!viewport || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setViewportWidth(viewport.clientWidth));
    observer.observe(viewport);
    setViewportWidth(viewport.clientWidth);
    return () => observer.disconnect();
  }, [collapsed]);

  useEffect(() => { setError(''); }, [props.selectedId]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!external || !scroll) return;
    function wheel(e: WheelEvent) {
      if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
      e.preventDefault();
      setZoom(value => Math.max(1, Math.min(16, value * (e.deltaY < 0 ? 2 : .5))));
    }
    scroll.addEventListener('wheel', wheel, { passive: false });
    return () => scroll.removeEventListener('wheel', wheel);
  }, [external, collapsed]);
  const lastZoom = useRef(zoom);
  useEffect(() => {
    if (!external || zoom === lastZoom.current || !scrollRef.current || !trackRef.current) return;
    lastZoom.current = zoom;
    scrollRef.current.scrollLeft = Math.max(0, props.currentTime / duration * trackRef.current.scrollWidth - viewportWidth / 2);
  }, [external, zoom, props.currentTime, duration, viewportWidth]);

  useEffect(() => {
    if (scrub.current || !props.playing || !scrollRef.current || !trackRef.current) return;
    const scroll = scrollRef.current;
    const x = props.currentTime / duration * trackRef.current.scrollWidth;
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + viewportWidth - 40) scroll.scrollLeft = Math.max(0, x - 80);
  }, [props.currentTime, props.playing, duration, viewportWidth]);

  function pointTime(clientX: number) {
    const rect = trackRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, (clientX - rect.left) / rect.width * duration));
  }

  function beginScrub(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || scrub.current) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    scrub.current = { pointerId: event.pointerId, resume: Boolean(props.src && props.playing) };
    if (scrub.current.resume) props.onPlaybackChange(false);
    props.onSeek(pointTime(event.clientX));
  }

  function finishScrub(event: PointerEvent<HTMLDivElement>, seek = false) {
    const active = scrub.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (seek) props.onSeek(pointTime(event.clientX));
    scrub.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (active.resume) props.onPlaybackChange(true);
  }

  function positionKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      props.onSeek(event.key === 'Home' ? 0 : event.key === 'End' ? duration : Math.max(0, Math.min(duration, props.currentTime + (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 5 : .1))));
    } else if (props.src && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      if (!event.repeat && !scrub.current) props.onTogglePlay();
    }
  }

  function beginDrag(event: PointerEvent<HTMLElement>, cue: SubtitleCue, mode: 'move' | 'start' | 'end') {
    if (event.button !== 0 || props.readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    props.onSelect(cue.id);
    props.onSeek(subtitleSeconds(cue.start));
    drag.current = { cue, x: event.clientX, mode, pixelsPerSecond: trackRef.current!.getBoundingClientRect().width / duration };
  }

  function moveDrag(event: PointerEvent<HTMLElement>, commit = false) {
    const active = drag.current;
    if (!active) return;
    const delta = (event.clientX - active.x) / active.pixelsPerSecond;
    const start = subtitleSeconds(active.cue.start), end = subtitleSeconds(active.cue.end);
    const shift = Math.max(-start, Math.min(duration - end, delta));
    const nextStart = active.mode === 'move' ? start + shift : active.mode === 'start' ? Math.max(0, Math.min(end - .08, start + delta)) : start;
    const nextEnd = active.mode === 'move' ? end + shift : active.mode === 'end' ? Math.min(duration, Math.max(start + .08, end + delta)) : end;
    const next = retimeSubtitle(props.cues, active.cue.id, nextStart, nextEnd);
    if (commit) { drag.current = undefined; setDragCue(undefined); props.onChange(next); }
    else setDragCue(next.find(cue => cue.id === active.cue.id));
  }

  function timingInput(field: 'start' | 'end') {
    if (!selected) return null;
    const label = field === 'start' ? l('开始时间', 'Start time') : l('结束时间', 'End time');
    return <label className="subtitle-timeline-time-field">{label}<input key={`${selected.id}-${selected[field]}`} type="number" min={0} step="0.001"
      aria-label={label} disabled={props.readOnly} defaultValue={subtitleSeconds(selected[field])} dir="ltr"
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={event => {
        const value = event.currentTarget.value === '' ? Number.NaN : event.currentTarget.valueAsNumber;
        const next = retimeSubtitle(props.cues, selected.id, field === 'start' ? value : subtitleSeconds(selected.start), field === 'end' ? value : subtitleSeconds(selected.end));
        if (next === props.cues) {
          event.currentTarget.value = String(subtitleSeconds(selected[field]));
          setError(l('结束时间须晚于开始时间至少 0.08 秒。', 'End time must be at least 0.08 seconds after start time.'));
        } else { setError(''); props.onChange(next); }
      }} /></label>;
  }

  return <section className="subtitle-timeline" style={{ '--subtitle-timeline-height': `${height}px`, '--subtitle-waveform-top': `${waveformTop}px` } as CSSProperties}
    data-collapsed={collapsed} data-dubbing={Boolean(dubbing)} data-review={Boolean(review)} data-timing={review?.timing} aria-label={l('字幕时间轴', 'Subtitle timeline', 'Tidslinje för undertexter')}>
    {!collapsed ? <div className="subtitle-timeline-resizer" role="separator" tabIndex={0} aria-orientation="horizontal"
      aria-label={l('调整时间轴高度', 'Resize timeline')} aria-valuemin={minHeight} aria-valuemax={Math.max(minHeight, Math.round(maxHeight))} aria-valuenow={height}
      onKeyDown={event => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault(); setHeight(value => Math.max(minHeight, Math.min(maxHeight, value + (event.key === 'ArrowUp' ? 20 : -20))));
        }
      }}
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.dataset.dragY = String(event.clientY); event.currentTarget.dataset.dragHeight = String(height); }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) setHeight(Math.max(minHeight, Math.min(maxHeight, Number(event.currentTarget.dataset.dragHeight) + Number(event.currentTarget.dataset.dragY) - event.clientY)));
      }} onPointerUp={event => event.currentTarget.releasePointerCapture(event.pointerId)} /> : null}
    <div className="subtitle-timeline-toolbar">
      {props.src ? <button type="button" onClick={props.onTogglePlay} title={l('播放 / 暂停', 'Play / pause')} aria-label={l('播放 / 暂停', 'Play / pause')}>
        {props.playing ? <Pause size={16} /> : <Play size={16} />}
      </button> : null}
      <span className="subtitle-timeline-time" dir="ltr">{subtitleTimestamp(props.currentTime)} <span>/ {subtitleTimestamp(duration)}</span></span>
      {!collapsed && review && hasSelectedWindow ? <span className="subtitle-timeline-window-time" dir="ltr"
        title={`${subtitleTimestamp(selectedWindow.start)} \u2013 ${subtitleTimestamp(selectedWindow.end)}`}>
        {subtitleCueShortTime(subtitleTimestamp(selectedWindow.start))}{'\u2013'}{subtitleCueShortTime(subtitleTimestamp(selectedWindow.end))}
      </span> : null}
      {!collapsed && selectedDubbing ? <span className="subtitle-timeline-selected-ratio">
        {l(`第 ${selectedDubbingIndex + 1} 段配音`, `Segment ${selectedDubbingIndex + 1} dubbing`, `Dubbning för klipp ${selectedDubbingIndex + 1}`)}
        <DubbingRatio ratio={dubbingTakeRatio(selectedDubbing, selectedDubbing.adopted)} />
      </span> : null}
      {review ? <button type="button" aria-pressed={review.timing} onClick={() => { setCollapsed(false); review.onToggleTiming(); }}>
        <Captions size={15} aria-hidden="true" />{l('字幕时序', 'Subtitle timing', 'Undertexttider')}
      </button> : props.dubbing ? <button className="subtitle-timeline-dubbing-action" type="button" aria-expanded={props.dubbing.visible} onClick={() => {
        if (!props.dubbing!.visible) setCollapsed(false);
        props.dubbing!.onToggle();
      }}>
        <Mic2 size={15} />{external
          ? props.dubbing.visible ? l('隐藏配音轨', 'Hide dubbing') : l('显示配音轨', 'Show dubbing')
          : props.dubbing.visible
          ? l('收起分段配音', 'Close segment dubbing', 'Stäng segmentdubbning')
          : l('编辑本段配音', 'Edit segment dubbing', 'Redigera segmentets dubbning')}
      </button> : null}
      {collapsed ? <input className="subtitle-timeline-compact-seek" type="range" min={0} max={duration} step="0.01"
        value={Math.min(props.currentTime, duration)} aria-label={l('字幕预览进度', 'Subtitle preview progress')}
        onChange={event => props.onSeek(event.currentTarget.valueAsNumber)} /> : null}
      {!collapsed && timing ? <div className="subtitle-timeline-tools">
        <button type="button" disabled={props.readOnly || !canSplit} onClick={() => selected && props.onChange(splitSubtitle(props.cues, selected.id, props.currentTime))}
          title={l('在播放位置拆分', 'Split at playhead')}><Scissors size={15} /><span>{l('拆分', 'Split')}</span></button>
        <button type="button" disabled={props.readOnly || !canMerge} onClick={() => selected && props.onChange(mergeSubtitle(props.cues, selected.id))}
          title={l('与下一条合并', 'Merge with next')}><Merge size={15} /><span>{l('合并', 'Merge')}</span></button>
      </div> : null}
      {!collapsed && timing ? <div className="subtitle-timeline-timing">{timingInput('start')}{timingInput('end')}</div> : null}
      {!collapsed ? <div className="subtitle-timeline-zoom">
        <button type="button" aria-label={l('缩小时间轴', 'Zoom out timeline')} disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value / 1.5))}><ZoomOut size={15} /></button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label={l('放大时间轴', 'Zoom in timeline')} disabled={zoom >= 16} onClick={() => setZoom(value => Math.min(16, value * 1.5))}><ZoomIn size={15} /></button>
      </div> : null}
      {props.extraToolbarActions}
      <button type="button" aria-label={collapsed ? l('展开时间轴', 'Expand timeline') : l('收起时间轴', 'Collapse timeline')} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>
        {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        {collapsed ? <span>{l('调整时间', 'Adjust timing')}</span> : null}
      </button>
    </div>
    {error ? <p className="subtitle-timeline-error" role="alert">{error}</p> : null}
    {!collapsed && review?.timing && props.dubbing?.segments.some(segment => segment.adopted) ? (
      <p className="subtitle-timeline-notice" role="status">
        {l(
          '调整字幕时间窗或拆分/合并字幕后，变更片段的配音需要重新生成。',
          'Changing subtitle timing or splitting/merging cues requires regenerating dubbing for affected segments.',
          'Ändrade undertexttider eller delade/sammanslagna rader kräver att dubbningen genereras om.'
        )}
      </p>
    ) : null}
    {!collapsed ? <div className="subtitle-timeline-scroll" ref={scrollRef} dir="ltr">
      <div className="subtitle-timeline-track-labels" style={{ minHeight: trackHeight }}>
        <span className="subtitle-timeline-track-label" style={{ top: waveformTop, height: review ? 36 : 56 }}><AudioLines size={14} aria-hidden="true" />
          <span dir="auto">{review ? l('音频波形', 'Audio waveform', 'Ljudvågform') : props.voiceSrc ? l('配音音频', 'Dubbing audio', 'Dubbljud')
            : props.renderedAudio ? l('成片音频', 'Rendered audio', 'Renderat ljud')
              : props.src ? l('源音频', 'Source audio', 'Källjud') : l('音频', 'Audio', 'Ljud')}</span></span>
        {showCues ? <span className="subtitle-timeline-track-label" style={{ top: clipTop }}><Captions size={14} aria-hidden="true" />
          <span dir="auto">{external ? l('字幕', 'Subtitles') : review && !timing ? dubbingLabel : l('译文字幕', 'Translated subtitles', 'Översatta undertexter')}</span></span> : null}
        {compareDubbing ? <span className="subtitle-timeline-track-label" style={{ top: clipTop }}><Captions size={14} aria-hidden="true" />
          <span dir="auto">{sourceLabel} <small dir="ltr">1.0x</small></span></span> : null}
        {dubbing ? <span className="subtitle-timeline-track-label" style={{ top: dubbingTop }}><Mic2 size={14} aria-hidden="true" />
          <span dir="auto">{dubbingLabel}</span></span> : null}
      </div>
      <div className="subtitle-timeline-viewport" ref={trackViewportRef}>
      <div className="subtitle-timeline-track" ref={trackRef} style={{ width: `${zoom * 100}%`, minHeight: trackHeight }}>
        <div className="subtitle-timeline-seek" role="slider" tabIndex={0} aria-label={l('播放位置', 'Playback position')}
          aria-valuemin={0} aria-valuemax={duration} aria-valuenow={props.currentTime} aria-valuetext={subtitleTimestamp(props.currentTime)}
          aria-keyshortcuts={props.src ? 'Space Enter ArrowLeft ArrowRight Home End' : 'ArrowLeft ArrowRight Home End'}
          onPointerDown={beginScrub}
          onPointerMove={event => { if (scrub.current?.pointerId === event.pointerId) props.onSeek(pointTime(event.clientX)); }}
          onPointerUp={event => finishScrub(event, true)} onPointerCancel={event => finishScrub(event)}
          onLostPointerCapture={event => finishScrub(event)}
          onDoubleClick={() => { if (props.src) props.onTogglePlay(); }}
          onKeyDown={positionKeyDown}>
          <div className="subtitle-timeline-ruler" data-segmented={Boolean(review) || undefined} aria-hidden="true">
            {review ? rulerWindows.map(({ key, start, end }, index) => {
              const startTime = subtitleTimestamp(start), endTime = subtitleTimestamp(end);
              const visibleEnd = Math.min(end, rulerWindows[index + 1]?.start ?? end);
              if (visibleEnd <= start) return null;
              return <div className="subtitle-timeline-ruler-window" key={key}
                style={{ left: `${start / duration * 100}%`, width: `${(visibleEnd - start) / duration * 100}%` }}
                title={`${startTime} \u2013 ${endTime}`}>
                <span><span>{subtitleCueShortTime(startTime)}</span><span className="subtitle-timeline-ruler-dash">{'\u2013'}</span><span>{subtitleCueShortTime(endTime)}</span></span>
              </div>;
            }) : Array.from({ length: tickCount }, (_, i) => <span key={i} style={{ left: `${i / tickCount * 100}%` }}>{subtitleTimestamp(duration * i / tickCount).replace(/^00:/, '').replace(',', '.')}</span>)}
          </div>
          <div className="subtitle-timeline-waveform" aria-hidden="true" style={{ width: `${(waveform.duration || duration) / duration * 100}%` }}>
            {waveform.status === 'ready' || props.externalWaveform?.peaks.length ? <svg viewBox="0 0 10000 60" preserveAspectRatio="none"><path d={waveformPath} /></svg> : null}
          </div>
          {waveform.status !== 'ready' ? <span className="subtitle-timeline-waveform-status" role="status">
            {!waveformSrc ? l('仅字幕时间轴', 'Subtitle timing only') : waveform.status === 'loading' ? l('正在生成音频波形…', 'Generating audio waveform…')
              : l('无法生成此媒体的波形，仍可调整字幕时间。', 'Waveform unavailable for this media. Subtitle timing is still editable.')}
          </span> : null}
        </div>
        {showCues ? positioned.filter(({ start, end }) => Number.isFinite(start) && end > start).map(({ cue, start, end, lane }) => <div key={cue.id}
          className="subtitle-timeline-clip" data-selected={props.selectedId === cue.id} data-active={props.currentTime >= start && props.currentTime < end}
          data-focused={props.playing || props.selectedId === undefined
            ? props.currentTime >= start && props.currentTime < end
            : props.selectedId === cue.id}
          style={{ left: `${start / duration * 100}%`, width: `${(end - start) / duration * 100}%`, top: `${clipTop + lane * laneHeight}px` }}>
          <button type="button" className="subtitle-timeline-clip-body" title={`${cue.start} – ${cue.end}\n${cue.text}`}
            onFocus={() => props.onSelect(cue.id)} onClick={() => { props.onSelect(cue.id); props.onSeek(start); }}
            onPointerDown={timing ? event => beginDrag(event, cue, 'move') : undefined} onPointerMove={event => moveDrag(event)} onPointerUp={event => moveDrag(event, true)}
            onPointerCancel={() => { drag.current = undefined; setDragCue(undefined); }}
            onKeyDown={event => {
              if (timing && !props.readOnly && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                event.preventDefault(); const delta = Math.max(-start, Math.min(duration - end, (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? .5 : .05)));
                props.onChange(retimeSubtitle(props.cues, cue.id, start + delta, end + delta));
              }
            }} dir="auto">{cue.text}</button>
          {timing && !props.readOnly ? (['start', 'end'] as const).map(edge => <span key={edge} role="slider" tabIndex={0}
            className={`subtitle-timeline-clip-handle subtitle-timeline-clip-${edge}`} aria-label={edge === 'start' ? l('开始时间', 'Start time') : l('结束时间', 'End time')}
            aria-valuemin={edge === 'start' ? 0 : start + .08} aria-valuemax={edge === 'start' ? end - .08 : duration} aria-valuenow={edge === 'start' ? start : end}
            onPointerDown={event => beginDrag(event, cue, edge)} onPointerMove={event => moveDrag(event)} onPointerUp={event => moveDrag(event, true)}
            onPointerCancel={() => { drag.current = undefined; setDragCue(undefined); }}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault(); const delta = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? .5 : .05);
              props.onChange(retimeSubtitle(props.cues, cue.id, edge === 'start' ? Math.max(0, start + delta) : start, edge === 'end' ? Math.min(duration, end + delta) : end));
            }} />) : null}
        </div>) : null}
        {compareDubbing && dubbing ? <div role="group" aria-label={`${sourceLabel} 1.0x`}>
          {dubbing.segments.map((segment, index) => {
            const source = props.cues.filter(cue => matchesDubbingWindow(cue, segment)).map(cue => cue.sourceText).filter(Boolean).join(' ');
            const label = `${sourceLabel} ${index + 1}: 1.0x`;
            return <div key={segment.id} className="subtitle-timeline-clip subtitle-timeline-original" data-focused={dubbing.selectedId === segment.id}
              style={{ left: `${segment.startMs / 10 / duration}%`, width: `${(segment.endMs - segment.startMs) / 10 / duration}%`, top: clipTop }}>
              <button type="button" className="subtitle-timeline-clip-body" aria-label={label} aria-pressed={dubbing.selectedId === segment.id}
                title={source ? `${label}\n${source}` : label}
                onClick={() => { dubbing.onSelect(segment.id); props.onSeek(segment.startMs / 1000); }}>{index + 1}{source ? ` · ${source}` : ''}</button>
            </div>;
          })}
        </div> : null}
        {dubbing ? <div role="group" aria-label={dubbingLabel}>
          {dubbing.segments.map((segment, index) => {
            const subtitleLane = review ? 0 : positioned.find(item => item.cue.id === segment.cueIndex)?.lane ?? 0;
            const status = segment.candidate ? l('待采用', 'Awaiting adoption', 'Väntar på godkännande') : segment.adopted ? l('已采用', 'Adopted', 'Godkänd') : l('未生成', 'Not generated', 'Inte genererad');
            const label = review ? l(`片段 ${index + 1}：${status}`, `Segment ${index + 1}: ${status}`, `Klipp ${index + 1}: ${status}`)
              : l(`配音第 ${index + 1} 段：${status}`, `Dubbing segment ${index + 1}: ${status}`);
            const clipStartMs = segment.adopted?.actualStartMs ?? segment.startMs;
            const clipEndMs = segment.adopted?.actualEndMs ?? segment.endMs;
            const clipWidthMs = Math.max(50, clipEndMs - clipStartMs);
            const ratio = external ? segment.adopted?.speedFactor : compareDubbing ? dubbingTakeRatio(segment, segment.adopted) : undefined;
            const ratioTone = segment.adopted?.issueState === 'needs_action_overrun'
              ? 'danger'
              : ratio === undefined ? undefined : dubbingRatioTone(ratio);
            const ratioText = ratio === undefined ? undefined : formatDubbingRatio(ratio);
            const text = segment.adopted?.text ?? segment.text;
            const ratioDescription = ratioText === undefined ? l('暂无倍率', 'Ratio unavailable', 'Talhastighet saknas')
              : ratio! > 1.105 || segment.adopted?.issueState === 'needs_action_overrun'
                ? l(`${ratioText} · 超出 1.10x 倍速上限`, `${ratioText} · Exceeds 1.10x speed limit`, `${ratioText} · Överskrider maxgränsen på 1,10x`)
                : ratio! > 1 ? l(`${ratioText} · 超出原文时长`, `${ratioText} · Longer than source window`, `${ratioText} · Längre än originalet`) : ratioText;
            return <div key={segment.id} className="subtitle-timeline-clip subtitle-timeline-dubbing" data-focused={dubbing.selectedId === segment.id}
              data-ready={Boolean(segment.adopted)} data-pending={Boolean(segment.candidate)}
              data-tone={ratioTone} style={{
                left: `${clipStartMs / 10 / duration}%`, width: `${clipWidthMs / 10 / duration}%`,
                top: `${dubbingTop + subtitleLane * laneHeight}px`,
                '--dubbing-fill': ratio === undefined ? undefined : `${Math.min(100, ratio * 100)}%`,
                '--dubbing-overflow': ratio !== undefined && ratio > 1 ? `${Math.min(100, (ratio - 1) * 100)}%` : undefined
              } as CSSProperties}>
              <button className="subtitle-timeline-clip-body" type="button" aria-label={label} aria-pressed={dubbing.selectedId === segment.id}
                aria-description={compareDubbing ? ratioDescription : undefined}
                title={`${label}${compareDubbing ? ` · ${ratioDescription}` : ''}\n${text}`}
                onClick={() => { dubbing.onSelect(segment.id); props.onSeek(clipStartMs / 1000); }}>
                {compareDubbing ? <span className="subtitle-timeline-ratio-text">{ratioText ?? index + 1}</span> : `${index + 1} · ${text}`}
              </button>
            </div>;
          })}
        </div> : null}
        <div className="subtitle-timeline-playhead" style={{ left: `${props.currentTime / duration * 100}%` }} aria-hidden="true" />
      </div>
      </div>
    </div> : null}
  </section>;
}
