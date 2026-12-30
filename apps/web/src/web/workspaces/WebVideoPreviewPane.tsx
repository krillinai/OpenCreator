import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Maximize, Mic2, Minimize, Palette, Plus, Settings2, X } from 'lucide-react';
import AppSelect from '../../components/forms/Select.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { CanvasSubtitleOverlay } from '../engine/subtitle/CanvasSubtitleOverlay.js';
import type { CueItem } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';
import { SpeechModel, WebVoiceDropdown } from './WebVoiceDropdown.js';
import { StudioSlider, WebVideoTransportBar } from './WebVideoTransportBar.js';

const colors = ['#ffffff', '#f4d914', '#fef3c7', '#67e8f9', '#fbcfe8', '#101214'];
function Swatches({ label, value, change }: { label: string; value: string; change(value: string): void }) {
  const l = useLocalizedCopy();
  const [open, setOpen] = useState(false);
  return <div className="wt-colors" role="group" aria-label={label}>
    <span>{label}</span>
    <div>{colors.map(color => <button key={color} title={color} aria-label={color}
      aria-pressed={value.toLowerCase() === color} style={{ backgroundColor: color }}
      onClick={() => { change(color); setOpen(false); }} />)}
      <button aria-label={l('自定义颜色', 'Custom color')} title={l('自定义颜色', 'Custom color')}
        aria-expanded={open} aria-pressed={!colors.includes(value.toLowerCase())}
        onClick={() => setOpen(!open)}><Palette size={16} /></button>
    </div>
    {open && <label><input type="color" aria-label={l('选择颜色', 'Choose color')} value={value}
      onChange={event => change(event.target.value)} />{value}</label>}
  </div>;
}

function StyleControls({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { style } = session.project;
  const patch = (change: Partial<typeof style>) => session.change({ style: { ...style, ...change } });
  return <>
    <div className="wt-style-slider">{l('字号', 'Font size')}
      <StudioSlider label={l('字号', 'Font size')} min={.6} max={1.6} step={.05} value={style.fontScale}
        description={`${Math.round(style.fontScale * 100)}%`} onChange={fontScale => patch({ fontScale })} />
      <span>{Math.round(style.fontScale * 100)}%</span></div>
    <div className="wt-style-slider">{l('底边距', 'Bottom margin')}
      <StudioSlider label={l('底边距', 'Bottom margin')} min={2} max={40} step={1} value={style.bottomMarginPct}
        description={`${style.bottomMarginPct}%`} onChange={bottomMarginPct => patch({ bottomMarginPct })} />
      <span>{style.bottomMarginPct}%</span></div>
    <label>{l('文字效果', 'Text effect')}<AppSelect aria-label={l('文字效果', 'Text effect')} disabled={!!session.step}
      value={style.backdropMode} onValueChange={value => patch({ backdropMode: value === 'pill' ? 'pill' : 'stroke' })}>
      <option value="pill">{l('底色', 'Backdrop')}</option><option value="stroke">{l('描边', 'Outline')}</option>
    </AppSelect></label>
    <Swatches label={l('主字幕颜色', 'Primary color')} value={style.primaryColor} change={primaryColor => patch({ primaryColor })} />
    <Swatches label={l('副字幕颜色', 'Secondary color')} value={style.secondaryColor} change={secondaryColor => patch({ secondaryColor })} />
  </>;
}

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

export function WebVideoPreviewPane({ session, recovery, video, timeline, unlock, onError, playbackError }: {
  session: TranslationSession; recovery?: ReactNode; video: RefObject<HTMLVideoElement>;
  timeline: CueItem[]; unlock(): void; onError(): void; playbackError: boolean;
}) {
  const l = useLocalizedCopy();
  const { media, url, project, segments, step } = session;
  const [panel, setPanel] = useState<'style' | 'voice'>();
  const settings = useRef<HTMLButtonElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState<number>();
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenDenied, setFullscreenDenied] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const close = () => { setPanel(undefined); settings.current?.focus(); };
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
    if (!panel) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement && !document.querySelector('dialog[open]')) close();
    };
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, [panel]);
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
                if (!segments.size) setPanel('voice');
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
          onClick={() => panel ? close() : setPanel('style')}><Settings2 size={15} /><span>{l('设置', 'Settings')}</span></button>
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
            width={media.target.width} height={media.target.height} style={project.style} captionMode={session.captionDisplay} />}
        </div> : <small>{l('字幕文件没有视频画面', 'No video attached to this subtitle file')}</small>)}
        {playbackError && <p role="alert">{l('当前浏览器无法播放此素材。', 'This browser cannot play the media.')}</p>}
      </div>
      {!recovery && url && media && <WebVideoTransportBar video={video} duration={session.duration} toggle={toggle} disabled={!!step} />}
      </div>
      {panel && <aside ref={drawer} className="subtitle-editor-settings" id="wt-settings" aria-label={l('项目设置', 'Project settings')}>
        <header><h2>{l('项目设置', 'Project settings')}</h2>
          <button className="subtitle-editor-settings-collapse" aria-label={l('收起设置', 'Collapse settings')} onClick={close}><X size={16} /></button>
        </header>
        <div className="subtitle-editor-settings-body">
          <div className="subtitle-editor-settings-tabs" role="tablist" aria-label={l('项目设置', 'Project settings')}>
            {([['style', l('字幕样式', 'Subtitle style')], ['voice', l('AI 配音', 'AI dubbing')]] as const).map(([key, label]) =>
              <button key={key} id={`wt-tab-${key}`} role="tab" aria-selected={key === panel} aria-controls="wt-panel"
                onClick={() => setPanel(key)}>{label}</button>)}
          </div>
          <fieldset id="wt-panel" role="tabpanel" aria-labelledby={`wt-tab-${panel}`} disabled={!!step}>
            {panel === 'style' ? <StyleControls session={session} /> : <DubbingControls session={session} />}
          </fieldset>
        </div>
      </aside>}
    </div>
  </section>;
}
