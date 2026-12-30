import { useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { ChevronDown, Download, Maximize, Mic2, Plus, Settings2, X } from 'lucide-react';
import AppSelect from '../../components/forms/Select.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { CanvasSubtitleOverlay } from '../engine/subtitle/CanvasSubtitleOverlay.js';
import type { CueItem } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';
import { SpeechModel, WebVoiceDropdown } from './WebVoiceDropdown.js';

function StyleControls({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { style } = session.project;
  const patch = (change: Partial<typeof style>) => session.change({ style: { ...style, ...change } });
  return <>
    <label>{l('字号', 'Font size')}<input type="range" min="0.6" max="1.6" step="0.05" value={style.fontScale}
      onChange={event => patch({ fontScale: Number(event.target.value) })} />{Math.round(style.fontScale * 100)}%</label>
    <label>{l('底边距', 'Bottom margin')}<input type="range" min="2" max="40" value={style.bottomMarginPct}
      onChange={event => patch({ bottomMarginPct: Number(event.target.value) })} />{style.bottomMarginPct}%</label>
    <label>{l('文字效果', 'Text effect')}<AppSelect aria-label={l('文字效果', 'Text effect')} disabled={!!session.step}
      value={style.backdropMode} onChange={event => patch({ backdropMode: event.target.value === 'pill' ? 'pill' : 'stroke' })}>
      <option value="pill">{l('底色', 'Backdrop')}</option><option value="stroke">{l('描边', 'Outline')}</option>
    </AppSelect></label>
    <label>{l('主字幕颜色', 'Primary color')}<input type="color" value={style.primaryColor}
      onChange={event => patch({ primaryColor: event.target.value })} /></label>
    <label>{l('副字幕颜色', 'Secondary color')}<input type="color" value={style.secondaryColor}
      onChange={event => patch({ secondaryColor: event.target.value })} /></label>
  </>;
}

function DubbingControls({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { project, segments, estimate } = session;
  return <>
    <label className="wt-dub-setting">{l('语音模型', 'Speech model')}<SpeechModel session={session} /></label>
    {!session.isSrt && <label className="wt-dub-setting">{l('混音比例', 'Audio mix')}
      <AppSelect aria-label={l('混音比例', 'Audio mix')} disabled={!!session.step} value={project.originalVolume}
        onChange={event => session.change({ originalVolume: Number(event.target.value) as typeof project.originalVolume })}>
        <option value="0">{l('仅配音', 'Dubbing only')}</option>
        <option value="0.15">{l('配音 + 15% 原声', 'Dub + 15% original')}</option>
        <option value="1">{l('仅原声', 'Original only')}</option>
      </AppSelect>
    </label>}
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

export function WebVideoPreviewPane({ session, recovery, video, timeline, unlock, onError, playbackError, openExport }: {
  session: TranslationSession; recovery?: ReactNode; video: RefObject<HTMLVideoElement>;
  timeline: CueItem[]; unlock(): void; onError(): void; playbackError: boolean; openExport(): void;
}) {
  const l = useLocalizedCopy();
  const { media, url, project, segments, step } = session;
  const [panel, setPanel] = useState<'style' | 'voice'>();
  const settings = useRef<HTMLButtonElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => { setPanel(undefined); settings.current?.focus(); };
  const dubbed = segments.size > 0 && project.originalVolume !== 1;
  const mix = useRef<0 | 0.15>(0.15);
  if (project.originalVolume !== 1) mix.current = project.originalVolume;
  const aspect = media && media.target.width / media.target.height;
  return <section className="video-result-subtitle-video" aria-label={l('预览', 'Preview')}>
    <header className="subtitle-review-pane-heading">
      <div className="subtitle-preview-selectors">
        <div className="subtitle-preview-control" role="group" aria-label={l('音轨', 'Audio')}>
          <span>{l('音轨', 'Audio')}</span>
          <div className="creator-tool-segmented">
            <button disabled={!!step || !url} aria-pressed={!dubbed} onClick={() => session.change({ originalVolume: 1 })}>{l('原声', 'Original')}</button>
            <button disabled={!!step} aria-pressed={dubbed} className={!segments.size ? 'subtitle-preview-add-dubbing' : undefined}
              onClick={() => {
                if (!segments.size) setPanel('voice');
                if (project.originalVolume === 1) session.change({ originalVolume: mix.current });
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
        {media?.hasVideo && document.fullscreenEnabled && <button className="wt-button" title={l('全屏预览', 'Full screen')}
          onClick={() => void screen.current?.requestFullscreen()}><Maximize size={15} /></button>}
        <button ref={settings} className="wt-button" aria-expanded={!!panel} aria-controls="wt-settings"
          onClick={() => panel ? close() : setPanel('style')}><Settings2 size={15} />{l('设置', 'Settings')}</button>
        {!!project.cues.length && <details className="subtitle-download-menu" ref={menu}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
          onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.open = false; }}>
          <summary>{l('下载字幕', 'Download subtitles')}<ChevronDown size={14} /></summary>
          <div>{([['bilingual', l('双语字幕 (.srt)', 'Bilingual subtitles (.srt)')], ['target', l('仅译文字幕 (.srt)', 'Translation only (.srt)')],
            ['source', l('仅原文字幕 (.srt)', 'Source only (.srt)')]] as const).map(([variant, label]) =>
            <button className="wt-button" key={variant} onClick={() => {
              session.subtitles(variant);
              if (menu.current) menu.current.open = false;
            }}>{label}</button>)}</div>
        </details>}
        <button className="wt-button primary" disabled={!!step || !project.cues.length} onClick={openExport}>
          <Download size={15} />{l('导出视频', 'Export video')}</button>
      </div>
    </header>
    <div className="wt-studio">
      <div className="subtitle-review-player-fit" ref={screen}>
        {recovery ?? (url && media ? <div className="wt-video" data-audio={!media.hasVideo}
          style={{ '--video-preview-aspect': aspect, aspectRatio: aspect } as CSSProperties}>
          <video controls controlsList="nofullscreen" playsInline ref={video} src={url} onPlay={unlock}
            onPointerDown={unlock} onError={onError} />
          {media.hasVideo && <CanvasSubtitleOverlay videoRef={video} cues={timeline}
            width={media.target.width} height={media.target.height} style={project.style} captionMode={session.captionDisplay} />}
        </div> : <small>{l('字幕文件没有视频画面', 'No video attached to this subtitle file')}</small>)}
        {playbackError && <p role="alert">{l('当前浏览器无法播放此素材。', 'This browser cannot play the media.')}</p>}
      </div>
      {panel && <aside className="subtitle-editor-settings" id="wt-settings" aria-label={l('项目设置', 'Project settings')}
        onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) close(); }}>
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
