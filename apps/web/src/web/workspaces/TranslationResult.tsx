import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { beginPaneResize, paneInlineDirection } from '../../components/layout/pane-resize-2026-07-29.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { LiveAudioPlayer } from '../engine/media/live-audio-player.js';
import { projectTimeline } from '../engine/subtitle/srt.js';
import type { CueItem } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';
import { WebExportDialog } from './WebExportDialog.js';
import { WebSubtitleEditorPane } from './WebSubtitleEditorPane.js';
import { WebVideoPreviewPane } from './WebVideoPreviewPane.js';

export function TranslationResult({ session, recovery }: {
  session: TranslationSession; recovery?: ReactNode;
}) {
  const l = useLocalizedCopy();
  const { engine, url, project, segments, step, previewDubbed } = session;
  const { firstAudioPtsSec } = project;
  const layout = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const player = useRef<LiveAudioPlayer>();
  const [activeId, setActiveId] = useState<string>();
  const [playbackError, setPlaybackError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<CueItem>();
  const [width, setWidth] = useState(42);
  const resize = (value: number) => setWidth(Math.max(35, Math.min(65, value)));
  const timeline = useMemo(() => projectTimeline(project), [project.cues, project.durationSec, firstAudioPtsSec, project.clipLimitSec]);
  const current = useRef(timeline);
  current.current = timeline;
  useEffect(() => {
    const node = video.current;
    if (!node || !engine) return;
    const audio = player.current = new engine.LiveAudioPlayer(node, time => {
      setActiveId(current.current.find(c => c.startSec <= time && time < c.endSec)?.id);
    }, () => setActiveId(undefined));
    const pauseOnPreview = (event: Event) => {
      if (event.target instanceof HTMLAudioElement) node.pause();
    };
    document.addEventListener('play', pauseOnPreview, true);
    return () => {
      document.removeEventListener('play', pauseOnPreview, true);
      audio.dispose();
      player.current = undefined;
    };
  }, [engine, url]);
  useEffect(() => {
    player.current?.update(previewDubbed ? [...segments.values()] : [], firstAudioPtsSec ?? 0, session.duration);
  }, [session, timeline, segments, segments.size, previewDubbed, firstAudioPtsSec, url]);
  useEffect(() => {
    if (step && video.current && !video.current.paused) video.current.pause();
  }, [step]);
  function seek(cue: CueItem) {
    const node = video.current;
    if (!node) return;
    player.current?.unlock();
    node.currentTime = Math.max(0, cue.startSec + (firstAudioPtsSec ?? 0));
    void node.play().catch(() => setPlaybackError(true));
  }
  return <section className="video-result-workspace" data-immersive="true" data-workbench="true">
    <div ref={layout} className="video-result-subtitle-preview-layout" style={{ '--subtitle-editor-width': `${width}%` } as CSSProperties}>
      <WebSubtitleEditorPane session={session} activeId={activeId} seek={seek} reviewTarget={reviewTarget}
        pauseVideo={() => { if (video.current && !video.current.paused) video.current.pause(); }} />
      <div className="subtitle-editor-divider" role="separator" aria-orientation="vertical" tabIndex={0}
        aria-label={l('调整字幕和预览宽度', 'Resize subtitles and preview')} aria-valuemin={35} aria-valuemax={65} aria-valuenow={Math.round(width)}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          resize(width + (event.key === 'ArrowRight' ? 2 : -2) * paneInlineDirection(layout.current));
        }} onMouseDown={event => beginPaneResize(event, x => {
          const rect = layout.current?.getBoundingClientRect();
          if (rect?.width) resize((paneInlineDirection(layout.current) === -1 ? rect.right - x : x - rect.left) / rect.width * 100);
        })} />
      <WebVideoPreviewPane session={session} recovery={recovery} video={video} timeline={timeline}
        unlock={() => player.current?.unlock()} playbackError={playbackError} onError={() => setPlaybackError(true)}
        openExport={() => setExporting(true)} />
    </div>
    {exporting && <WebExportDialog session={session} close={() => setExporting(false)}
      review={cue => { setExporting(false); setReviewTarget({ ...cue }); }} />}
  </section>;
}
