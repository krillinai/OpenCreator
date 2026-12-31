import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Maximize, Mic2, Minimize, Plus, Settings2, X } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { CanvasSubtitleOverlay } from '../engine/subtitle/CanvasSubtitleOverlay.js';
import type { CueItem } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';
import { SpeechModel, WebVoiceDropdown } from './WebVoiceDropdown.js';
import { WebVideoTransportBar } from './WebVideoTransportBar.js';
import { WebSubtitleStylePanel } from './WebSubtitleStylePanel.js';
import type { SettingsTab } from './studio-preferences.js';

function DubbingControls({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { project, segments, estimate } = session;
  return <>
    <label className="wt-dub-setting">{l('语音模型', 'Speech model')}<SpeechModel session={session} /></label>
    <div className="wt-voice">
      <div className="wt-row wt-voice-header"><strong>{l('音色', 'Voice')}</strong><small>{l('免费试听', 'Free preview')}</small></div>
      <WebVoiceDropdown session={session} />
    </div>
    <small>{estimate != null ? l(`预计 ${Math.ceil(estimate)} 积分`, `About ${Math.ceil(estimate)} credits`)
      : l('配音按实际用量消耗积分。', 'Dubbing costs depend on usage.')}</small>
    <button className="wt-button primary" disabled={!!session.pending.length || segments.size === project.cues.length}
      onClick={() => {
        session.change({ dubbing: true });
        void session.generate();
      }}><Mic2 size={15} />{l('生成全部配音', 'Generate all dubbing')} {segments.size}/{project.cues.length}</button>
  </>;
}

export function WebVideoPreviewPane({ session, recovery, video, timeline, unlock, onError, playbackError,
  panel, updateSettings, narrow, timelineOpen, expandTimeline, fullscreen, setFullscreen }: {
  session: TranslationSession; recovery?: ReactNode; video: RefObject<HTMLVideoElement>;
  timeline: CueItem[]; unlock(): void; onError(): void; playbackError: boolean;
  panel?: SettingsTab; updateSettings(open: boolean, tab?: SettingsTab): void; narrow: boolean;
  timelineOpen: boolean; expandTimeline(): void; fullscreen: boolean; setFullscreen(value: boolean): void;
}) {
  const l = useLocalizedCopy();
  const { media, url, project, segments, step } = session;
  const initialFrame = useRef(false);
  const settings = useRef<HTMLButtonElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState<number>();
  const [fullscreenDenied, setFullscreenDenied] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const close = () => { updateSettings(false); settings.current?.focus(); };
  function revealCaption(initial: boolean) {
    const node = video.current;
    const first = timeline[0];
    if (!node || !media?.hasVideo || !first || step || session.captionDisplay === 'off') return;
    if (initial) {
      if (initialFrame.current) return;
      initialFrame.current = true;
      if (node.currentTime !== 0) return;
    }
    if (node.paused && !timeline.some(c => c.startSec <= node.currentTime && node.currentTime < c.endSec)) {
      node.currentTime = Math.max(first.startSec, Math.min(first.endSec - .05, first.startSec + .15));
    }
  }
  useEffect(() => { revealCaption(true); }, [url, timeline, step, media]);
  const dubbed = session.previewDubbed;
  const aspect = ratio ?? (media ? media.target.width / media.target.height : 16 / 9);
  const dimensions = () => {
    const node = video.current;
    if (node?.videoWidth && node.videoHeight) setRatio(node.videoWidth / node.videoHeight);
  };
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === screen.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  useEffect(() => {
    if (!panel || !narrow) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement && !document.querySelector('dialog[open]')) close();
    };
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, [panel, narrow, updateSettings]);
  function toggle() {
    const node = video.current;
    if (!node || step) return;
    if (!node.paused) return node.pause();
    unlock();
    void node.play().catch(error => { if (error.name !== 'AbortError') onError(); });
  }
  return <section className="video-result-subtitle-video" aria-label={l('预览', 'Preview')}>
    <header className="subtitle-review-pane-heading">
      <div className="subtitle-preview-selectors">
        <div className="subtitle-preview-control" role="group" aria-label={l('音轨', 'Audio')}>
          <span>{l('音轨', 'Audio')}</span>
          <div className="creator-tool-segmented">
            <button disabled={!!step || !url} aria-pressed={!dubbed} onClick={() => { session.previewDubbed = false; }}>{l('原声', 'Original')}</button>
            <button disabled={!!step} aria-pressed={dubbed} className={!segments.size ? 'subtitle-preview-add-dubbing' : undefined}
              onClick={() => {
                if (!segments.size) updateSettings(true, 'voice');
                session.previewDubbed = true;
              }}>{!segments.size && <Plus size={12} />}{l('配音', 'Dubbing')}</button>
          </div>
        </div>
        <div className="subtitle-preview-control" role="group" aria-label={l('字幕', 'Subtitles')}>
          <span>{l('字幕', 'Subtitles')}</span>
          <div className="creator-tool-segmented">
            {([['bilingual', l('双语', 'Bilingual')], ['target', l('译文', 'Translation')],
              ['source', l('原文', 'Source')], ['off', l('无字幕', 'Off')]] as const).map(([mode, label]) =>
              <button key={mode} disabled={!!step} aria-pressed={session.captionDisplay === mode}
                onClick={() => { session.captionDisplay = mode; }}>{label}</button>)}
          </div>
        </div>
      </div>
      <div className="wt-row">
        <button ref={settings} className="wt-button" aria-expanded={!!panel} aria-controls="wt-settings"
          title={l('设置', 'Settings')} aria-label={l('设置', 'Settings')}
          onClick={() => {
            if (panel) return close();
            updateSettings(true);
          }}><Settings2 size={15} /><span>{l('设置', 'Settings')}</span></button>
        {media?.hasVideo && document.fullscreenEnabled && <button className="wt-button" title={l('全屏预览', 'Full screen')}
          onClick={() => {
            setFullscreenDenied(false);
            void screen.current?.requestFullscreen().catch(() => setFullscreenDenied(true));
          }}><Maximize size={15} /></button>}
      </div>
    </header>
    <div className="wt-studio" data-aspect={aspect < 1 ? 'portrait' : 'landscape'}>
      <div className="wt-player" ref={screen}>
      {fullscreenDenied && <button className="wt-button wt-exit-fullscreen" aria-label={l('关闭全屏提示', 'Dismiss full screen notice')}
        onClick={() => setFullscreenDenied(false)}>
        <span role="status">{l('浏览器未允许全屏预览', 'Full screen unavailable')}</span><X size={14} /></button>}
      {fullscreen && <button className="wt-button wt-exit-fullscreen" title={l('退出全屏', 'Exit full screen')}
        onClick={() => void document.exitFullscreen()}><Minimize size={16} /></button>}
      <div className="subtitle-review-player-fit" onClick={event => {
        if (event.target === event.currentTarget && drawer.current && getComputedStyle(drawer.current).position === 'absolute') close();
      }}>
        {recovery ?? (url && media ? <div className="wt-video" data-audio={!media.hasVideo}
          style={{ '--video-preview-aspect': aspect, aspectRatio: aspect } as CSSProperties}>
          <video playsInline ref={video} src={url} onPlay={unlock} onClick={toggle}
            onLoadedMetadata={dimensions} onResize={dimensions} onEmptied={() => setRatio(undefined)} onError={onError} />
          {media.hasVideo && <CanvasSubtitleOverlay videoRef={video} cues={timeline}
            readOnly={!!step} onChange={style => session.change({ style })}
            width={media.target.width} height={media.target.height} style={project.style} captionMode={session.captionDisplay} />}
        </div> : <small>{l('字幕文件没有视频画面', 'No video attached to this subtitle file')}</small>)}
        {playbackError && <p role="alert">{l('当前浏览器无法播放此素材。', 'This browser cannot play the media.')}</p>}
      </div>
      {!recovery && url && media && <WebVideoTransportBar video={video} duration={session.duration}
        toggle={toggle} disabled={!!step} compact={timelineOpen}
        expand={!timelineOpen && !fullscreen && timeline.length ? expandTimeline : undefined} />}
      {!url && !timelineOpen && !!timeline.length && <button className="wt-button" onClick={expandTimeline}>
        {l('展开时间轴', 'Expand timeline')}</button>}
      </div>
      {panel && <aside ref={drawer} className="subtitle-editor-settings" id="wt-settings" aria-label={l('项目设置', 'Project settings')}>
        <header><h2>{l('项目设置', 'Project settings')}</h2>
          <button className="subtitle-editor-settings-collapse" aria-label={l('收起设置', 'Collapse settings')} onClick={close}><X size={16} /></button>
        </header>
        <div className="subtitle-editor-settings-body">
          <div className="subtitle-editor-settings-tabs" role="tablist" aria-label={l('项目设置', 'Project settings')}>
            {([['style', l('字幕样式', 'Subtitle style')], ['voice', l('AI 配音', 'AI dubbing')]] as const).map(([key, label]) =>
              <button key={key} id={`wt-tab-${key}`} role="tab" aria-selected={key === panel} aria-controls="wt-panel"
                onClick={() => {
                  updateSettings(true, key);
                  if (key === 'style') revealCaption(false);
                }}>{label}</button>)}
          </div>
          <fieldset id="wt-panel" role="tabpanel" aria-labelledby={`wt-tab-${panel}`} disabled={!!step}>
            {panel === 'style' ? <WebSubtitleStylePanel session={session} /> : <DubbingControls session={session} />}
          </fieldset>
        </div>
      </aside>}
    </div>
  </section>;
}
