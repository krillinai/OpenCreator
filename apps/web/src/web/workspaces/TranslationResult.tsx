import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { beginPaneResize, paneInlineDirection } from '../../components/layout/pane-resize-2026-07-29.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { LiveAudioPlayer } from '../engine/media/live-audio-player.js';
import { projectTimeline } from '../engine/subtitle/srt.js';
import { webFullLengthLimitSec, type CueItem } from '../engine/types.js';
import { fileSizeLimit } from './translation-preflight.js';
import type { TranslationSession } from './translation-session.js';
import { WebExportDialog } from './WebExportDialog.js';
import { WebSubtitleEditorPane } from './WebSubtitleEditorPane.js';
import { WebVideoPreviewPane } from './WebVideoPreviewPane.js';
import { WebWorkflowSteps } from './WebProgressBar.js';
import { StudioMenu } from './StudioMenu.js';
import { readSettings, saveSettings, readTimelineLayout, saveTimelineLayout, type SettingsTab } from './studio-preferences.js';
import { WebSubtitleTimeline } from './WebSubtitleTimeline.js';
import { useLanguageLabel } from './WebTranslationSettingsPopover.js';
import { WebLanguageToggle } from '../WebLanguageToggle.js';
import { SintelCredit } from './SintelCredit.js';

function SampleLabel({ target }: { target: string }) {
  const l = useLocalizedCopy();
  const label = useLanguageLabel();
  const text = l(`免费示例，英语译为${label(target)}，0 积分`, `Free sample, English to ${label(target)}, 0 credits`);
  return <strong className="wt-sample-label" title={text}>{text}</strong>;
}

function paneLimits(viewport: number, docked: boolean) {
  if (viewport < 1120) return [340, 340, Math.max(340, viewport - 447)] as const;
  if (!docked) return [380, Math.min(540, viewport * .36), Math.min(640, viewport * .52)] as const;
  if (viewport >= 2240) return [440, 580, 640] as const;
  if (viewport >= 1680) return [400, 520, 620] as const;
  if (viewport >= 1360) return [360, 430, 540] as const;
  return [340, 360, Math.min(440, viewport - 280 - 7 - 440)] as const;
}

export function TranslationResult({ session, recovery, onBack, notices, preferences }: {
  session: TranslationSession; recovery?: ReactNode; onBack?(): void; notices?: ReactNode; preferences?: ReactNode;
}) {
  const l = useLocalizedCopy();
  const { engine, url, project, segments, step, previewDubbed, storage, completed } = session;
  const convert = () => {
    session.adapters.telemetry.trackSampleRun('convert_real');
    onBack?.();
  };
  const { firstAudioPtsSec } = project;
  const layout = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const player = useRef<LiveAudioPlayer>();
  const [activeId, setActiveId] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [fullscreen, setFullscreen] = useState(false);
  const [axis, setAxis] = useState(readTimelineLayout);
  function updateAxis(next: typeof axis) {
    if (next.height === axis.height && next.collapsed === axis.collapsed) return;
    setAxis(next);
    saveTimelineLayout(next);
  }
  const [playbackError, setPlaybackError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<CueItem>();
  const [viewport, setViewport] = useState(window.innerWidth);
  const [settings, setSettings] = useState(readSettings);
  const [overlay, setOverlay] = useState(false);
  const narrow = viewport < 1120;
  const open = narrow ? overlay : settings.open;
  function updateSettings(show: boolean, tab: SettingsTab = settings.tab) {
    setOverlay(narrow && show);
    setSettings({ open: show, tab });
    saveSettings(show, tab);
  }
  const [preferredWidth, setPreferredWidth] = useState<number>();
  const [minimum, initial, maximum] = paneLimits(viewport, open);
  const clamp = (value: number) => Math.max(minimum, Math.min(maximum, value));
  const width = clamp(preferredWidth ?? initial);
  const resize = (value: number) => setPreferredWidth(clamp(value));
  useEffect(() => {
    const update = () => {
      setViewport(window.innerWidth);
      if (window.innerWidth >= 1120) setOverlay(false);
    };
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const timeline = useMemo(() => projectTimeline(project), [project.cues, project.durationSec, firstAudioPtsSec, project.clipLimitSec]);
  const timelineOpen = !axis.collapsed && !fullscreen && !!timeline.length;
  const clock = useRef<(t: number) => void>();
  const current = useRef(timeline);
  current.current = timeline;
  useEffect(() => {
    const node = video.current;
    if (!node || !engine) return;
    const audio = player.current = new engine.LiveAudioPlayer(node, time => {
      clock.current?.(time);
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
    setSelected(cue.id);
    const node = video.current;
    if (!node) return;
    player.current?.unlock();
    node.currentTime = Math.max(0, cue.startSec + (firstAudioPtsSec ?? 0));
    void node.play().catch(() => setPlaybackError(true));
  }
  return <>
    <header className="wt-heading">
      <div className="wt-project">
        <button className="wt-button" title={l('返回首页', 'Back home')} onClick={onBack}><ArrowLeft size={16} /></button>
        {session.isSample ? <>
          <SampleLabel target={project.targetLanguage} />
          <button type="button" className="wt-button" onClick={convert}>{l('上传我的视频', 'Translate your video')}</button>
        </> : <strong title={session.title}>{session.title}</strong>}
        <small role="status" data-storage={storage}>{storage === 'pending' ? l('正在保存', 'Saving') : storage === 'saved' ? l('已保存到本机', 'Saved locally') : ''}</small>
        {completed && completed !== 'export' && <small className="wt-sr" role="status">{completed === 'translate'
          ? l('双语字幕已就绪', 'Bilingual subtitles ready') : l('配音已就绪', 'Dubbing ready')}</small>}
        {project.clipLimitSec && session.source && !session.languageConflict && !fileSizeLimit(session.source)
          && (project.durationSec ?? Infinity) <= webFullLengthLimitSec && <button className="wt-button" disabled={!!step} onClick={() => {
          if (window.confirm(l('全片转写会使用积分并替换体验片段的字幕与配音。继续吗？',
            'Full transcription costs credits and replaces preview subtitles and audio. Continue?'))) void session.resume(true);
        }}>{l('翻译全片', 'Translate full file')}</button>}
      </div>
      <WebWorkflowSteps session={session} />
      <div className="wt-output">
        {preferences ?? <WebLanguageToggle />}
        {!!project.cues.length && !(session.isSample && step && !completed) && <StudioMenu label={l('下载字幕', 'Download subtitles')}
          options={[['bilingual', l('双语字幕 (.srt)', 'Bilingual subtitles (.srt)')], ['target', l('仅译文字幕 (.srt)', 'Translation only (.srt)')],
            ['source', l('仅原文字幕 (.srt)', 'Source only (.srt)')]] as const} onSelect={variant => session.subtitles(variant)} />}
        <button className="wt-button primary" disabled={!!step || session.refitting || !project.cues.length} onClick={() => setExporting(true)}>
          <Download size={15} />{l('导出视频', 'Export video')}</button>
      </div>
    </header>
    {session.isSample && <SintelCredit />}
    {notices}
    {session.isSample && session.sampleNotice &&
      <div className="wt-redub-notice wt-row" role="status">
        {l('上传你自己的视频，即可自由切换全部 34 种音色、支持全语种 AI 配音并逐句重配。',
          'Upload your own video to customize all 34 voices, dub any language, and re-dub individual lines.')}
        <button type="button" className="wt-button" onClick={convert}>{l('上传视频', 'Upload video')}</button>
      </div>}
    {!session.isSample && session.needsRedub && <div className="wt-redub-notice" role="status">
      {l('受影响片段需重新配音，撤销可恢复原配音。', 'Affected clips need redubbing. Undo to restore the original audio.')}
    </div>}
    <section className="video-result-workspace" data-immersive="true" data-workbench="true">
    <div ref={layout} className="video-result-subtitle-preview-layout" data-settings-open={open}
      style={{ '--subtitle-editor-width': `${width}px` } as CSSProperties}>
      <WebSubtitleEditorPane session={session} activeId={activeId} selected={selected} seek={seek} reviewTarget={reviewTarget}
        select={id => { setSelected(id); if (video.current?.paused) setActiveId(undefined); }}
        pauseVideo={() => { if (video.current && !video.current.paused) video.current.pause(); }} />
      <div className="subtitle-editor-divider" role="separator" aria-orientation="vertical" tabIndex={0}
        aria-label={l('调整字幕和预览宽度', 'Resize subtitles and preview')} aria-valuemin={minimum} aria-valuemax={Math.round(maximum)} aria-valuenow={Math.round(width)}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          resize(width + (event.key === 'ArrowRight' ? 20 : -20) * paneInlineDirection(layout.current));
        }} onMouseDown={event => beginPaneResize(event, x => {
          const rect = layout.current?.getBoundingClientRect();
          if (rect?.width) resize(paneInlineDirection(layout.current) === -1 ? rect.right - x : x - rect.left);
        })} />
      <WebVideoPreviewPane session={session} recovery={recovery} video={video} timeline={timeline}
        fullscreen={fullscreen} setFullscreen={setFullscreen} timelineOpen={timelineOpen}
        expandTimeline={() => updateAxis({ ...axis, collapsed: false })}
        panel={open ? settings.tab : undefined} updateSettings={updateSettings} narrow={narrow}
        unlock={() => player.current?.unlock()} playbackError={playbackError} onError={() => setPlaybackError(true)} />
    </div>
    {timelineOpen && <WebSubtitleTimeline session={session} timeline={timeline} video={video} clock={clock}
      selected={selected} select={setSelected} height={axis.height} onLayoutChange={updateAxis}
      unlock={() => player.current?.unlock()} onError={() => setPlaybackError(true)} />}
    {exporting && <WebExportDialog session={session} close={() => setExporting(false)}
      review={cue => { setExporting(false); setReviewTarget({ ...cue }); }} />}
    </section>
  </>;
}
