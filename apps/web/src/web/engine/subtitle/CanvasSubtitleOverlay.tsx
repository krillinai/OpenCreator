import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocalizedCopy } from '../../../i18n/useLocalizedCopy.js';
import { defaultPosition, normalizeSubtitleStyle, subtitlePosition } from './subtitle-presets.js';
import { getContainedVideoRect } from './video-geometry.js';
import { findActiveCue, toRenderCue } from './srt.js';
import { drawSubtitleCue } from './subtitle-renderer.js';
import type { CaptionMode, CueItem, SubtitleStyle } from '../types/subtitle.js';

export interface CanvasSubtitleOverlayProps {
  videoRef: RefObject<HTMLVideoElement>;
  cues: CueItem[];
  width: number;
  height: number;
  style: SubtitleStyle;
  captionMode?: CaptionMode;
  timeSec?: number;
  onChange?(style: SubtitleStyle): void;
  readOnly?: boolean;
}

type Position = typeof defaultPosition;
type HitArea = { left: number; top: number; width: number; height: number; content: ReturnType<typeof getContainedVideoRect> };

export function CanvasSubtitleOverlay({ videoRef, cues, width, height, style, captionMode, timeSec, onChange, readOnly }: CanvasSubtitleOverlayProps) {
  const l = useLocalizedCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const redraw = useRef<() => void>();
  const rendered = useMemo(() => cues.map(toRenderCue), [cues]);
  const [area, setArea] = useState<HitArea>();
  const [preview, setPreview] = useState<Position & { guides: boolean }>();
  const drag = useRef<{ id: number; x: number; y: number; start: Position; latest?: Position; frame?: number }>();
  const editable = !!onChange && !readOnly && (captionMode ?? style.displayMode) !== 'off';
  const position = preview ?? normalizeSubtitleStyle(style);
  function cancel() {
    if (drag.current?.frame !== undefined) cancelAnimationFrame(drag.current.frame);
    drag.current = undefined;
    setPreview(undefined);
  }
  useLayoutEffect(() => {
    if (!editable || !area) cancel();
  }, [editable, !!area]);
  useLayoutEffect(() => () => {
    if (drag.current?.frame !== undefined) cancelAnimationFrame(drag.current.frame);
  }, []);

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d');
    const video = videoRef.current;
    if (!context) return;
    const options = { ...style, ...preview, displayMode: captionMode ?? style.displayMode };
    const draw = (seconds: number) => {
      const box = drawSubtitleCue(context, findActiveCue(rendered, seconds), width, height, options, { clearCanvas: true });
      if (!box || !editable || !canvas.current) return setArea(undefined);
      const bounds = canvas.current.getBoundingClientRect();
      const content = getContainedVideoRect(bounds.width, bounds.height, width, height);
      if (!content.scale) return setArea(undefined);
      const { scale } = content;
      setArea({ content, left: content.left + box.x * scale - 8, top: content.top + box.y * scale - 8,
        width: box.width * scale + 16, height: box.height * scale + 16 });
    };
    redraw.current = () => draw(timeSec ?? video?.currentTime ?? 0);
    redraw.current();
    return () => { redraw.current = undefined; };
  }, [videoRef, rendered, width, height, style, captionMode, timeSec, preview, editable]);

  useLayoutEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const update = () => redraw.current?.();
    const events = ['timeupdate', 'seeking', 'seeked', 'loadedmetadata', 'ended'];
    events.forEach(event => video.addEventListener(event, update));
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : undefined;
    observer?.observe(canvas.current!);
    document.fonts?.addEventListener('loadingdone', update);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', update);
      events.forEach(event => video.removeEventListener(event, update));
    };
  }, [videoRef]);

  const commit = (p: Position) => onChange?.({ ...style, ...p });
  return <>
    <canvas ref={canvas} aria-hidden="true" width={width} height={height}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }} />
    {editable && area && <>
      {preview?.guides && preview.posX === .5 && <i className="wt-snap-guide" aria-hidden
        style={{ top: area.content.top, left: area.content.left + area.content.width / 2, height: area.content.height }} />}
      {preview?.guides && (preview.posY === .5 || preview.posY === .93) && <i className="wt-snap-guide horizontal" aria-hidden
        style={{ left: area.content.left, top: area.content.top + preview.posY * area.content.height, width: area.content.width }} />}
      <div className="wt-subtitle-drag-handle" role="slider" tabIndex={0} data-dragging={!!preview}
        style={{ left: area.left, top: area.top, width: area.width, height: area.height }}
        aria-label={l('字幕位置', 'Subtitle position')} aria-valuenow={Math.round(position.posX * 100)}
        aria-valuetext={`X ${Math.round(position.posX * 100)}%, Y ${Math.round(position.posY * 100)}%`}
        onClick={e => e.stopPropagation()} onDoubleClick={e => { e.stopPropagation(); commit(defaultPosition); }}
        onPointerDown={e => {
          if (e.button !== 0 || drag.current) return;
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const start = subtitlePosition(position.posX, position.posY);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start };
          setPreview({ ...start, guides: false });
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          let x = d.start.posX + (e.clientX - d.x) / area.content.width;
          let y = d.start.posY + (e.clientY - d.y) / area.content.height;
          if (!e.altKey) {
            if (Math.abs(x - .5) < .015) x = .5;
            if (Math.abs(y - .5) < .015) y = .5;
            if (Math.abs(y - .93) < .012) y = .93;
          }
          d.latest = subtitlePosition(x, y);
          if (d.frame !== undefined) cancelAnimationFrame(d.frame);
          const guides = !e.altKey;
          d.frame = requestAnimationFrame(() => setPreview({ ...d.latest!, guides }));
        }}
        onPointerUp={e => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          e.stopPropagation();
          cancel();
          if (d.latest) commit(d.latest);
        }}
        onLostPointerCapture={cancel} onPointerCancel={cancel}
        onKeyDown={e => {
          const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
          const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
          if (!dx && !dy) return;
          e.preventDefault();
          e.stopPropagation();
          const step = e.shiftKey ? .05 : .01;
          commit(subtitlePosition(position.posX + dx * step, position.posY + dy * step));
        }} />
    </>}
  </>;
}
