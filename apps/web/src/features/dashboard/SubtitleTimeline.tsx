import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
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

function WaveformCanvas({ peaks, width, left, span }: { peaks: number[]; width: number; left: number; span: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reference = useMemo(() => {
    const sorted = peaks.filter(Number.isFinite).sort((a, b) => a - b);
    return Math.max(.005, sorted[Math.floor(sorted.length * .98)] ?? 0);
  }, [peaks]);
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node || !peaks.length || !span) return;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const stride = span / peaks.length;
    const start = Math.max(0, Math.floor(left / stride));
    const end = Math.min(peaks.length, Math.ceil((left + width) / stride));
    ctx.clearRect(0, 0, width, 28);
    ctx.fillStyle = getComputedStyle(node).color;
    for (let i = start; i < end; i++) {
      const amplitude = Math.round(Math.min(1, peaks[i]! / reference) * 13);
      ctx.fillRect(Math.round(i * stride - left), 14 - amplitude, Math.max(1, Math.floor(stride * .55)), amplitude * 2 || 1);
    }
  }, [peaks, width, left, span, reference]);
  return <canvas ref={canvas} className="subtitle-timeline-waveform-canvas" width={width} height={28} />;
}

function useTimeDensity(enabled: boolean, scrollRef: RefObject<HTMLDivElement>, viewport: RefObject<HTMLDivElement>,
  duration: number, width: number, time: number, playing: boolean, selected?: SubtitleCue) {
  const [scale, setScale] = useState<number | 'fit'>(48);
  const [left, setLeft] = useState(0);
  const minimum = Math.max(.5, width / duration);
  const resolve = (value: typeof scale) => value === 'fit' ? minimum : Math.max(minimum, Math.min(240, value));
  const px = resolve(scale);
  const trackWidth = px === width / duration ? width : Math.max(width, Math.ceil(duration * px));
  const winStart = Math.max(0, (left - width / 2) / px);
  const winEnd = Math.min(duration, (left + width * 1.5) / px);
  const ticks: number[] = [];
  if (enabled) {
    const step = [.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s * px >= 84) ?? 300;
    for (let t = Math.ceil(winStart / step) * step; t < winEnd; t += step) ticks.push(t);
  }
  const manualPanUntilRef = useRef(0);
  const followingUntil = useRef(0);
  const pan = useRef<{ id: number; x: number; left: number }>();
  const space = useRef(false);
  const spacePanned = useRef(false);
  const pendingLeft = useRef<number>();
  const hold = () => { manualPanUntilRef.current = Date.now() + 2500; };
  function zoomTo(value: typeof scale, anchor = time) {
    const scroll = scrollRef.current;
    if (!scroll || resolve(value) === px) return;
    const offset = anchor * px - scroll.scrollLeft;
    pendingLeft.current = Math.max(0, anchor * resolve(value) - offset);
    setScale(value === 'fit' ? value : resolve(value));
  }
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!enabled || !scroll || pendingLeft.current === undefined) return;
    scroll.scrollLeft = Math.min(trackWidth - width, pendingLeft.current);
    pendingLeft.current = undefined;
    setLeft(scroll.scrollLeft);
  }, [enabled, px, trackWidth, width, scrollRef]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!enabled || !scroll) return;
    let frame = 0;
    function sync() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; setLeft(scroll!.scrollLeft); });
    }
    function wheel(event: WheelEvent) {
      if ((event.metaKey || event.ctrlKey) && event.deltaY) {
        event.preventDefault();
        const x = event.clientX - viewport.current!.getBoundingClientRect().left;
        zoomTo(px * (event.deltaY < 0 ? 1.25 : .8), Math.max(0, Math.min(duration, x / px)));
      } else if (event.shiftKey && event.deltaY) {
        event.preventDefault();
        hold();
        scroll!.scrollLeft += event.deltaY;
      } else if (event.deltaX) hold();
    }
    function key(event: globalThis.KeyboardEvent) {
      if (event.code !== 'Space' && event.key !== ' ') return;
      const editing = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable=true]');
      space.current = event.type === 'keydown' && !editing;
      if (space.current && !event.repeat) spacePanned.current = false;
      if (space.current && event.target === document.body) event.preventDefault();
      if (event.type === 'keyup' && spacePanned.current) event.preventDefault();
    }
    const reset = () => { space.current = false; };
    scroll.addEventListener('scroll', sync);
    scroll.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key, true);
    window.addEventListener('blur', reset);
    return () => {
      cancelAnimationFrame(frame);
      scroll.removeEventListener('scroll', sync);
      scroll.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key, true);
      window.removeEventListener('blur', reset);
    };
  }, [enabled, px, duration, width, scrollRef, viewport]);

  const previous = useRef<number>();
  useEffect(() => {
    const scroll = scrollRef.current;
    const changed = previous.current !== selected?.id;
    previous.current = selected?.id;
    if (!enabled || !scroll || pan.current || Date.now() < manualPanUntilRef.current) return;
    const start = scroll.scrollLeft, end = start + width;
    if (playing && Date.now() >= followingUntil.current && (time * px < start || time * px > end - 48)) {
      followingUntil.current = Date.now() + 500;
      scroll.scrollTo({ left: time * px - width * .2, behavior: 'smooth' });
    } else if (changed && !playing && selected) {
      const a = subtitleSeconds(selected.start) * px, b = subtitleSeconds(selected.end) * px;
      if (b < start || a > end) scroll.scrollTo({ left: (a + b - width) / 2, behavior: 'smooth' });
    }
  }, [enabled, playing, time, px, width, selected, scrollRef]);

  function startPan(event: PointerEvent<HTMLDivElement>) {
    const target = event.target as Element;
    if (event.button !== 1 && (event.button !== 0 || !space.current &&
      target.closest('.subtitle-timeline-clip, .subtitle-timeline-ruler, .subtitle-timeline-track-labels'))) return;
    const scroll = event.currentTarget;
    if (event.target === scroll) { hold(); return; } // Native scrollbar
    event.preventDefault();
    event.stopPropagation();
    if (space.current) spacePanned.current = true;
    scroll.setPointerCapture(event.pointerId);
    pan.current = { id: event.pointerId, x: event.clientX, left: scroll.scrollLeft };
    scroll.dataset.panning = 'true';
    hold();
  }
  function movePan(event: PointerEvent<HTMLDivElement>) {
    const active = pan.current;
    if (!active || active.id !== event.pointerId) return;
    event.currentTarget.scrollLeft = active.left + active.x - event.clientX;
    hold();
  }
  function finishPan(event: PointerEvent<HTMLDivElement>) {
    if (!pan.current || pan.current.id !== event.pointerId) return;
    pan.current = undefined;
    delete event.currentTarget.dataset.panning;
    hold();
  }
  return { px, minimum, trackWidth, left, winStart, winEnd, ticks, zoomTo, spacePanned,
    handlers: enabled ? { onPointerDownCapture: startPan, onPointerMove: movePan,
      onPointerUp: finishPan, onPointerCancel: finishPan, onLostPointerCapture: finishPan } : undefined };
}

export default function SubtitleTimeline(props: {
  timeScaleMode?: 'legacy' | 'density';
  hideTransport?: boolean;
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
  const density = props.timeScaleMode === 'density';
  const cueDuration = useMemo(() => Math.max(1, ...props.cues.map(cue => subtitleSeconds(cue.end) || 0)), [props.cues]);
  const duration = Math.max(cueDuration, props.duration, waveform.duration,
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
  const scale = useTimeDensity(density && !collapsed, scrollRef, trackViewportRef, duration, viewportWidth,
    props.currentTime, props.playing, selected);
  const { px, winStart, winEnd } = scale;
  const clipStyle = (start: number, length: number): CSSProperties => density
    ? { left: start * px, width: Math.max(4, length * px) }
    : { left: `${start / duration * 100}%`, width: `${length / duration * 100}%` };
  const canSplit = selected && props.currentTime - subtitleSeconds(selected.start) >= 0.08
    && subtitleSeconds(selected.end) - props.currentTime >= 0.08;
  const canMerge = selected && props.cues.findIndex(cue => cue.id === selected.id) < props.cues.length - 1;
  const { positioned, lanes, laneById } = useMemo(() => {
    const lanes: number[] = [];
    const laneById = new Map<number, number>();
    const positioned = props.cues.map(original => {
      const cue = dragCue?.id === original.id ? dragCue : original;
      const start = subtitleSeconds(cue.start), end = subtitleSeconds(cue.end);
      let lane = lanes.findIndex(until => until <= start);
      if (lane === -1) lane = lanes.length;
      lanes[lane] = end;
      laneById.set(cue.id, lane);
      return { cue, start, end, lane };
    });
    return { positioned, lanes, laneById };
  }, [props.cues, dragCue]);
  const visibleCues = useMemo(() => positioned.filter(({ start, end, cue }) => Number.isFinite(start) && end > start &&
    (!density || (end >= winStart && start <= winEnd) || cue.id === props.selectedId || cue.id === dragCue?.id)),
    [positioned, density, winStart, winEnd, props.selectedId, dragCue]);
  const visibleDubbing = useMemo(() => dubbing?.segments.flatMap((segment, index) => {
    const start = segment.adopted?.actualStartMs ?? segment.startMs;
    const end = segment.adopted?.actualEndMs ?? segment.endMs;
    if (density && (end < winStart * 1000 || start > winEnd * 1000) && segment.cueIndex !== props.selectedId &&
        segment.cueIndex !== dragCue?.id && segment.id !== dubbing.selectedId) return [];
    return [{ segment, index }];
  }), [dubbing?.segments, dubbing?.selectedId, density, winStart, winEnd, props.selectedId, dragCue]);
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
  const waveformPath = useMemo(() => density ? '' : waveformSvgPath(waveform.peaks), [density, waveform.peaks]);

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
    if (density || !external || !scroll) return;
    function wheel(e: WheelEvent) {
      if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
      e.preventDefault();
      setZoom(value => Math.max(1, Math.min(16, value * (e.deltaY < 0 ? 2 : .5))));
    }
    scroll.addEventListener('wheel', wheel, { passive: false });
    return () => scroll.removeEventListener('wheel', wheel);
  }, [external, collapsed, density]);
  const lastZoom = useRef(zoom);
  useEffect(() => {
    if (!external || zoom === lastZoom.current || !scrollRef.current || !trackRef.current) return;
    lastZoom.current = zoom;
    scrollRef.current.scrollLeft = Math.max(0, props.currentTime / duration * trackRef.current.scrollWidth - viewportWidth / 2);
  }, [external, zoom, props.currentTime, duration, viewportWidth]);

  useEffect(() => {
    if (density || scrub.current || !props.playing || !scrollRef.current || !trackRef.current) return;
    const scroll = scrollRef.current;
    const x = props.currentTime / duration * trackRef.current.scrollWidth;
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + viewportWidth - 40) scroll.scrollLeft = Math.max(0, x - 80);
  }, [props.currentTime, props.playing, duration, viewportWidth, density]);

  function pointTime(clientX: number) {
    const rect = trackRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, density ? (clientX - rect.left) / px : (clientX - rect.left) / rect.width * duration));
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
      if (!event.repeat && !scrub.current && (!density || event.key !== ' ')) props.onTogglePlay();
    }
  }

  function beginDrag(event: PointerEvent<HTMLElement>, cue: SubtitleCue, mode: 'move' | 'start' | 'end') {
    if (event.button !== 0 || props.readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    props.onSelect(cue.id);
    props.onSeek(subtitleSeconds(cue.start));
    drag.current = { cue, x: event.clientX, mode, pixelsPerSecond: density ? px : trackRef.current!.getBoundingClientRect().width / duration };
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
    const seconds = subtitleSeconds(selected[field]);
    const formatted = density ? seconds.toFixed(3) : String(seconds);
    const label = field === 'start' ? l('开始时间', 'Start time') : l('结束时间', 'End time');
    return <label className="subtitle-timeline-time-field">{label}<input key={`${selected.id}-${selected[field]}`} type="number" min={0} step="0.001"
      aria-label={label} disabled={props.readOnly} defaultValue={formatted} dir="ltr"
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={event => {
        const value = event.currentTarget.value === '' ? Number.NaN : event.currentTarget.valueAsNumber;
        const next = retimeSubtitle(props.cues, selected.id, field === 'start' ? value : subtitleSeconds(selected.start), field === 'end' ? value : subtitleSeconds(selected.end));
        if (next === props.cues) {
          event.currentTarget.value = formatted;
          setError(l('结束时间须晚于开始时间至少 0.08 秒。', 'End time must be at least 0.08 seconds after start time.'));
        } else {
          if (density) event.currentTarget.value = value.toFixed(3);
          setError(''); props.onChange(next);
        }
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
      {!props.hideTransport && props.src ? <button type="button" onClick={props.onTogglePlay} title={l('播放 / 暂停', 'Play / pause')} aria-label={l('播放 / 暂停', 'Play / pause')}>
        {props.playing ? <Pause size={16} /> : <Play size={16} />}
      </button> : null}
      {!props.hideTransport && <span className="subtitle-timeline-time" dir="ltr">{subtitleTimestamp(props.currentTime)} <span>/ {subtitleTimestamp(duration)}</span></span>}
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
      {collapsed && !props.hideTransport ? <input className="subtitle-timeline-compact-seek" type="range" min={0} max={duration} step="0.01"
        value={Math.min(props.currentTime, duration)} aria-label={l('字幕预览进度', 'Subtitle preview progress')}
        onChange={event => props.onSeek(event.currentTarget.valueAsNumber)} /> : null}
      {!collapsed && timing ? <div className="subtitle-timeline-tools">
        <button type="button" disabled={props.readOnly || !canSplit} onClick={() => selected && props.onChange(splitSubtitle(props.cues, selected.id, props.currentTime))}
          title={l('在播放位置拆分', 'Split at playhead')}><Scissors size={15} /><span>{l('拆分', 'Split')}</span></button>
        <button type="button" disabled={props.readOnly || !canMerge} onClick={() => selected && props.onChange(mergeSubtitle(props.cues, selected.id))}
          title={l('与下一条合并', 'Merge with next')}><Merge size={15} /><span>{l('合并', 'Merge')}</span></button>
      </div> : null}
      {!collapsed && timing ? <div className="subtitle-timeline-timing">{timingInput('start')}{timingInput('end')}</div> : null}
      {!collapsed && density ? <div className="subtitle-timeline-zoom">
        <button type="button" aria-label={l('缩小时间轴', 'Zoom out timeline')} disabled={px <= scale.minimum} onClick={() => scale.zoomTo(px / 1.35)}><ZoomOut size={15} /></button>
        <button type="button" title={l('恢复默认密度', 'Reset timeline density')} onClick={() => scale.zoomTo(48)}>{Number(px.toFixed(1))} px/s</button>
        <button type="button" aria-label={l('放大时间轴', 'Zoom in timeline')} disabled={px >= 240} onClick={() => scale.zoomTo(px * 1.35)}><ZoomIn size={15} /></button>
        <button type="button" aria-pressed={px === scale.minimum} onClick={() => scale.zoomTo(px === scale.minimum ? 48 : 'fit')}>{l('全片', 'Fit')}</button>
      </div> : !collapsed ? <div className="subtitle-timeline-zoom">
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
    {!collapsed ? <div className="subtitle-timeline-scroll" ref={scrollRef} dir="ltr" {...scale.handlers}>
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
      <div className="subtitle-timeline-track" ref={trackRef} style={{ width: density ? scale.trackWidth : `${zoom * 100}%`, minHeight: trackHeight }}>
        <div className="subtitle-timeline-seek" role="slider" tabIndex={0} aria-label={l('播放位置', 'Playback position')}
          aria-valuemin={0} aria-valuemax={duration} aria-valuenow={props.currentTime} aria-valuetext={subtitleTimestamp(props.currentTime)}
          aria-keyshortcuts={props.src ? 'Space Enter ArrowLeft ArrowRight Home End' : 'ArrowLeft ArrowRight Home End'}
          onPointerDown={beginScrub}
          onPointerMove={event => { if (scrub.current?.pointerId === event.pointerId) props.onSeek(pointTime(event.clientX)); }}
          onPointerUp={event => finishScrub(event, true)} onPointerCancel={event => finishScrub(event)}
          onLostPointerCapture={event => finishScrub(event)}
          onDoubleClick={() => { if (props.src) props.onTogglePlay(); }}
          onKeyUp={density ? event => {
            if (event.key === ' ' && !event.altKey && !event.ctrlKey && !event.metaKey &&
                !scale.spacePanned.current && !scrub.current && props.src) props.onTogglePlay();
          } : undefined}
          onKeyDown={positionKeyDown}>
          <div className="subtitle-timeline-ruler" data-segmented={Boolean(review) || undefined} aria-hidden="true">
            {density ? scale.ticks.map(t => <span key={t} style={{ left: t * px }}>{subtitleTimestamp(t).replace(/^00:/, '').replace(/,000$/, '').replace(',500', '.5')}</span>)
              : review ? rulerWindows.map(({ key, start, end }, index) => {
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
          <div className="subtitle-timeline-waveform" aria-hidden="true" style={{ width: density ? '100%' : `${(waveform.duration || duration) / duration * 100}%` }}>
            {density ? <WaveformCanvas peaks={waveform.peaks} width={viewportWidth} left={scale.left} span={(waveform.duration || duration) * px} />
              : waveform.status === 'ready' || props.externalWaveform?.peaks.length ? <svg viewBox="0 0 10000 60" preserveAspectRatio="none"><path d={waveformPath} /></svg> : null}
          </div>
          {waveform.status !== 'ready' ? <span className="subtitle-timeline-waveform-status" role="status">
            {!waveformSrc ? l('仅字幕时间轴', 'Subtitle timing only') : waveform.status === 'loading' ? l('正在生成音频波形…', 'Generating audio waveform…')
              : l('无法生成此媒体的波形，仍可调整字幕时间。', 'Waveform unavailable for this media. Subtitle timing is still editable.')}
          </span> : null}
        </div>
        {showCues ? visibleCues.map(({ cue, start, end, lane }) => <div key={cue.id}
          className="subtitle-timeline-clip" data-selected={props.selectedId === cue.id} data-active={props.currentTime >= start && props.currentTime < end}
          data-focused={props.playing || props.selectedId === undefined
            ? props.currentTime >= start && props.currentTime < end
            : props.selectedId === cue.id}
          style={{ ...clipStyle(start, end - start), top: `${clipTop + lane * laneHeight}px` }}>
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
          {visibleDubbing?.map(({ segment, index }) => {
            const subtitleLane = review ? 0 : laneById.get(segment.cueIndex) ?? 0;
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
                ...clipStyle(clipStartMs / 1000, clipWidthMs / 1000),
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
        <div className="subtitle-timeline-playhead" style={{ left: density ? props.currentTime * px : `${props.currentTime / duration * 100}%` }} aria-hidden="true" />
      </div>
      </div>
    </div> : null}
  </section>;
}
