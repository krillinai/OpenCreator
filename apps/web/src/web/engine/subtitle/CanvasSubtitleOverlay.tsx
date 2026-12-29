import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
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
}

export function CanvasSubtitleOverlay({ videoRef, cues, width, height, style, captionMode, timeSec }: CanvasSubtitleOverlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rendered = useMemo(() => {
    if (captionMode === 'off') return [];
    return cues.map(item => {
      const cue = toRenderCue(item);
      return captionMode === 'source' ? { ...cue, primary: item.sourceText, secondary: '' } : cue;
    });
  }, [cues, captionMode]);

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d');
    const video = videoRef.current;
    if (!context) return;
    const options = captionMode ? { ...style, bilingual: captionMode === 'bilingual' } : style;
    const draw = (seconds: number) =>
      drawSubtitleCue(context, findActiveCue(rendered, seconds), width, height, options, { clearCanvas: true });
    draw(timeSec ?? video?.currentTime ?? 0);
    if (!video) return;
    const update = () => draw(video.currentTime);
    const events = ['timeupdate', 'seeking', 'seeked', 'loadedmetadata', 'ended'];
    events.forEach(event => video.addEventListener(event, update));
    return () => events.forEach(event => video.removeEventListener(event, update));
  }, [videoRef, rendered, width, height, style, captionMode, timeSec]);

  return <canvas ref={canvas} aria-hidden="true" width={width} height={height}
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }} />;
}
