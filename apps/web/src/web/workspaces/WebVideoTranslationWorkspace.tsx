import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Captions, FileAudio, FileVideo, Play, Sparkles, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
import { publicAssetUrl } from '../../app/public-asset-url.js';
import type { CreatorArtifact } from '@opencreator/protocol';
import AppSelect from '../../components/forms/Select.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { WebAdapters } from '../adapters/web-adapters.js';
import { formatCompactTime } from '../engine/subtitle/srt.js';
import { sameLanguage } from '../engine/wasm/translation.js';
import { estimateTranslation } from '../engine/ui/budget-gate.js';
import { AuthPaywallModals } from './AuthPaywallModals.js';
import { WebProgressBar } from './WebProgressBar.js';
import { WebTranslationSettingsPopover, useLanguageLabel, useLanguageOptions, type SettingsView } from './WebTranslationSettingsPopover.js';
import { TranslationResult } from './TranslationResult.js';
import { mediaTypes, TranslationSession } from './translation-session.js';
import { useLanguageProbe } from './use-language-probe.js';
import { useTranslationPreflight } from './translation-preflight.js';
import { consumeHandoffIntent, type HandoffIntent } from './web-handoff-consumer.js';
import { trackDesktopDownload } from '../engine/ui/telemetry.js';
import './web-translation.css';

export type WebVideoTranslationWorkspaceProps = {
  adapters: WebAdapters;
  jobId?: string;
  embeddedTabs?: ReactNode;
  initialDubbing?: boolean;
  sampleRequest?: boolean;
  onSampleHandled?(): void;
  onBack(): void;
  onJobCreated(jobId: string): void;
};

// DashboardPage checks for completed results before resuming a failed job.
export function resultVersionsFromArtifacts(artifacts: CreatorArtifact[]): number[] {
  return Array.from(new Set(artifacts.filter(artifact =>
    artifact.status === 'completed' && artifact.metadata.previewOnly !== true
    && ['target_subtitle', 'horizontal_video', 'vertical_video', 'bilingual_video'].includes(artifact.kind)
  ).map(artifact => artifact.version)));
}

function FilePreview({ file }: { file: File }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState<File>();
  useEffect(() => {
    if (!video.current) return;
    const url = URL.createObjectURL(file);
    video.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (/\.srt$/i.test(file.name)) return <Captions size={24} />;
  if (/\.(mp3|m4a|wav)$/i.test(file.name)) return <FileAudio size={24} />;
  if (typeof URL.createObjectURL !== 'function' || failed === file) return <FileVideo size={24} />;
  return <video ref={video} muted playsInline preload="metadata" aria-hidden onError={() => setFailed(file)} />;
}

function FileDrop({ session, select, file, duration, inputRef, heading, onClear, children }: {
  session: TranslationSession; select(file: File): void; file?: File; duration?: number;
  inputRef?: RefObject<HTMLInputElement>; heading?: ReactNode; onClear?(): void; children?: ReactNode;
}) {
  const l = useLocalizedCopy();
  const restoreInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? restoreInput;
  const [drag, setDrag] = useState(false);
  const restoring = !!session.id;
  const label = restoring ? l('重新选择原文件', 'Reselect original file')
    : file ? l('更换文件', 'Replace file') : l('选择本地文件', 'Choose local file');
  const picker = <input ref={input} type="file" hidden={restoring} disabled={!!session.step} aria-label={label}
    accept={restoring ? mediaTypes : `${mediaTypes},.srt`} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) select(file);
    }} />;
  return <div className={restoring ? 'wt-drop' : 'image-generation-editor wt-upload'} data-drag={drag}
    onDragOver={event => { event.preventDefault(); setDrag(true); }}
    onDragLeave={() => setDrag(false)} onDrop={event => {
      event.preventDefault();
      setDrag(false);
      const file = event.dataTransfer.files[0];
      if (file && !session.step) select(file);
    }}>
    {restoring ? <>
      {picker}
      <Upload size={24} strokeWidth={1.6} />
      <strong>{l('重新选择原文件即可恢复预览与导出，不会重新扣费。', 'Reselect the original media to preview and export at no extra charge.')}</strong>
      {!!session.project.cues.length && <small>{l('字幕与翻译已保存在本地。', 'Your subtitles and translations are saved locally.')}</small>}
      <small>{session.title}</small>
      <button className="wt-button" disabled={!!session.step} onClick={() => input.current?.click()}><FileVideo size={15} />{label}</button>
    </> : <>
      <div className="image-generation-composer-heading">{heading}</div>
      <div className="wt-dropzone" data-loaded={!!file}>
      <div className="image-generation-reference" data-loaded={!!file} hidden={!file}>
        <label className="image-generation-reference-upload" title={label}>
          {picker}
          {file && <span className="image-generation-reference-thumbnail">
            <FilePreview file={file} />
          </span>}
        </label>
        {file && <button type="button" className="image-generation-reference-remove" aria-label={l('移除文件', 'Remove file')}
          title={l('移除文件', 'Remove file')} disabled={!!session.step} onClick={onClear}><X size={16} /></button>}
      </div>
      <button type="button" className="wt-file-picker" title={label}
        disabled={!!session.step} onClick={() => input.current?.click()}>
        {file ? <span className="wt-file-info">
          <strong title={file.name}>{file.name}</strong>
          <small><span>{file.name.split('.').pop()?.toUpperCase()}</span>
            {!!duration && `${formatCompactTime(duration).split('.')[0]} · `}
            {file.size < 1048576 ? `${Math.ceil(file.size / 1024)} KB` : `${(file.size / 1048576).toFixed(2)} MB`}</small>
        </span> : <>
          <Upload size={22} strokeWidth={1.7} />
          <strong>{l('拖入视频、音频或字幕文件，或点击选择', 'Drop a video, audio or subtitle file here, or click to browse')}</strong>
          <span className="wt-formats">{['MP4', 'MOV', 'WebM', 'MP3', 'M4A', 'WAV', 'SRT'].map(format => <span key={format}>{format}</span>)}</span>
        </>}
      </button>
        {!file ? children : <button type="button" className="wt-button" title={l('清空文件', 'Clear file')} aria-label={l('清空文件', 'Clear file')}
          disabled={!!session.step} onClick={onClear}><Trash2 size={16} /></button>}
      </div>
    </>}
  </div>;
}

function DetectedLanguageNotice({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { options, label } = useLanguageOptions();
  const { targetLanguage } = session.project;
  const chinese = targetLanguage.startsWith('zh');
  const [target, setTarget] = useState(chinese ? 'en' : 'zh_cn');
  const detected = chinese ? l('中文', 'Chinese') : label(targetLanguage);
  return <div className="wt-row wt-language-notice">
    <TriangleAlert size={17} aria-hidden />
    <div role="alert">
      <strong>{l(`检测到源语言为${detected}，与当前目标语言相同。请确认目标语言。`,
        `Detected ${detected}, the same as your target language. Double-check your target.`)}</strong>
      <p>{l('翻译已暂停。继续时将复用转写结果，不会重复收取转写费用。',
        'Translation paused. Your transcript will be reused at no extra transcription cost.')}</p>
    </div>
    <AppSelect aria-label={l('目标语言', 'Target language')} value={target} onValueChange={setTarget}>{options}</AppSelect>
    <button className="wt-button primary" disabled={target === targetLanguage} onClick={() => void session.continueTranslation(target)}>
      {l('改用此语言继续翻译', 'Translate to selected language')}</button>
    <button className="wt-button" onClick={() => void session.continueTranslation(targetLanguage)}>
      {l('仍按当前语言继续', 'Continue with current language')}</button>
  </div>;
}

function DesktopDownload({ primary = false }: { primary?: boolean }) {
  const l = useLocalizedCopy();
  return <a href={l('/zh/#download', '/#download')} target="_blank" rel="noopener noreferrer" onClick={trackDesktopDownload}
    className={primary ? 'wt-button primary' : undefined}>{l('下载 OpenCreator 桌面端', 'Download OpenCreator for desktop')}</a>;
}

function Start({ session, created, tabs, sampleRequest, onSampleHandled }: {
  session: TranslationSession; created(id: string): void; tabs?: ReactNode; sampleRequest?: boolean; onSampleHandled?(): void;
}) {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const label = useLanguageLabel();
  const [settings, setSettings] = useState<SettingsView>();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [handoff, setHandoff] = useState<HandoffIntent>();
  useEffect(() => {
    const intent = consumeHandoffIntent('video-translation');
    if (!intent) return;
    const { bilingual, translationPosition, ...settings } = intent.translation ?? {};
    session.change({ ...settings, style: { ...session.project.style,
      ...(translationPosition && { translationPosition }),
      ...(bilingual !== undefined && { bilingual, displayMode: bilingual ? 'bilingual' : 'target' }) } });
    if (!intent.autoStart) setFile(intent.file);
    setHandoff(intent);
  }, [session]);
  const [confirm, setConfirm] = useState(false);
  const { project, step } = session;
  const preflight = useTranslationPreflight(file, project.clipLimitSec, session.adapters);
  const { duration, limit, long, canDecode, failed, noMp4, blocked } = preflight;
  const { checking, check } = useLanguageProbe(project.sourceLanguage || step || preflight.restricted ? undefined : file, session.adapters,
    { deferUntilSubmit: !!handoff && !handoff.autoStart && !!file && file === handoff.file });
  useEffect(() => {
    if (!handoff?.autoStart && !sampleRequest) return;
    if (sampleRequest) onSampleHandled?.();
    if (!file && !step) void session.start(undefined, created, { sampleLocale: language });
    else if (file) input.current?.focus();
  }, [sampleRequest, onSampleHandled, handoff, session, file, step, language, created]);
  const reason = limit ? l(`文件超过当前浏览器的 ${limit} 上限，请使用桌面端翻译。`,
    `This file exceeds the ${limit} limit for this browser. Use the desktop app to translate it.`)
    : failed ? l('无法读取媒体信息，请检查文件或使用桌面端。', 'Unable to read media details. Check the file or use the desktop app.')
    : long ? canDecode ? l('网页版仅支持 30 分钟以内的全片翻译。可选择体验前 180 秒，或用桌面端翻译全片。',
      'This file exceeds 30 minutes. Select First 180 seconds or use the desktop app for the full file.')
      : l('文件超过 30 分钟，当前浏览器无法解码片段，请用桌面端翻译。',
        'This file exceeds 30 minutes and this browser cannot decode a clip. Use the desktop app.') : undefined;
  const detected = project.targetLanguage.startsWith('zh') ? l('中文', 'Chinese') : label(project.targetLanguage);
  function start(file: File) {
    setSettings(undefined);
    const submit = (language?: string) => {
      if (session.project.targetLanguage !== project.targetLanguage) return;
      if (sameLanguage(language, project.targetLanguage, !project.sourceLanguage)) setConfirm(true);
      else void session.start(file, created);
    };
    if (!project.sourceLanguage) check(submit);
    else submit(project.sourceLanguage);
  }
  useEffect(() => { setConfirm(false); }, [file, project.sourceLanguage, project.targetLanguage, project.clipLimitSec]);
  const seconds = Math.min(duration ?? 10, project.clipLimitSec ?? Infinity);
  const estimated = Math.ceil(estimateTranslation(undefined, seconds).total);
  const cost = duration ? l(`约 ${estimated} 积分`, `≈ ${estimated} credits`) : l('按量计费', 'Usage-based');
  const costHint = l('转写与翻译预估费用，配音另计。', 'Estimated transcription and translation cost. Dubbing costs extra.');
  return <>
    <p className="wt-desktop-hint" data-limited={typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined' || !!noMp4}>
      {l('长视频合成和完整功能推荐使用 macOS 或 Windows 桌面端。', 'For long videos and all export options, use the macOS or Windows app.')} <DesktopDownload />
    </p>
    <div className="creator-tool-stack image-generation-studio">
      <form className="image-generation-composer wt-composer" onSubmit={event => {
        event.preventDefault();
        if (step || checking || blocked) return;
        if (file) start(file);
        else input.current?.click();
      }}>
        <fieldset className="image-generation-fields">
          <FileDrop session={session} select={selected => { setHandoff(undefined); setFile(selected); }}
            file={file} duration={duration} inputRef={input} onClear={() => { setHandoff(undefined); setFile(undefined); }}
            heading={tabs ?? <h2><FileVideo size={17} />{l('视频翻译', 'Video Translation')}</h2>}>
            <button type="button" className="wt-sample" disabled={!!step || checking}
              onClick={() => void session.start(undefined, created, { sampleLocale: language })}>
              <img src={publicAssetUrl('/dashboard/templates/sample-321-thumb-v1.webp')} width="56" height="32" alt="" />
              <Play size={13} fill="currentColor" />{l('体验 10 秒示例', 'Try 10s sample')}
              <span>{l('免费 · 0 积分', 'Free · 0 credits')}</span></button>
          </FileDrop>
          {handoff && !handoff.autoStart && handoff.reselect && <small className="wt-checking" role="status">
            {l('未能带入本地文件，请重新选择文件。', 'Your file could not be transferred. Please choose it again.')}</small>}
          {preflight.pending && <small className="wt-checking" role="status">{l('正在检查文件与导出能力…', 'Checking file and export support…')}</small>}
          {(reason || noMp4) && <div className="wt-preflight" role="alert">
            <TriangleAlert size={18} aria-hidden />
            <div>
              {reason && <strong>{reason}</strong>}
              {noMp4 && <>
                <p><strong>{l('当前浏览器无法直接导出带字幕的 MP4 视频。', 'This browser can’t export a subtitled MP4.')}</strong>{' '}
                  {l('仅支持在线预览、双语 SRT 字幕与配音 WAV。导出 MP4 请使用桌面版 Chrome、Edge 或 OpenCreator 桌面端。',
                    'You can preview online and download bilingual SRT subtitles and dubbed WAV audio. For MP4, use desktop Chrome, Edge or OpenCreator for desktop.')}</p>
                <label><input type="checkbox" checked={preflight.confirmed} disabled={!!step || checking}
                  onChange={event => preflight.confirm(event.target.checked)} />
                  {l('我了解导出限制，仍要使用积分翻译', 'I understand the export limits and agree to spend credits on translation.')}</label>
              </>}
            </div>
            <DesktopDownload primary={!!reason} />
          </div>}
          <div className="image-generation-action-bar wt-controls">
            <WebTranslationSettingsPopover session={session} srt={/\.srt$/i.test(file?.name ?? '')}
              view={settings} setView={setSettings} checking={checking} />
            <div className="image-generation-submit-row">
              {file && <small title={costHint}>{cost}{project.dubbing && l('，配音另计', ' + dubbing')}</small>}
              <button type="submit" className={file ? 'creator-tool-primary' : 'wt-button wt-choose'} disabled={!!step || checking || blocked}>
                {file ? <><Sparkles size={16} />{checking ? l('检测中…', 'Checking...') : l('开始翻译', 'Start translation')}</>
                  : <><Upload size={15} />{l('选择文件', 'Choose file')}</>}</button>
            </div>
          </div>
        </fieldset>
      </form>
    </div>
    {confirm && file && <div className="wt-row wt-language-notice">
      <TriangleAlert size={17} aria-hidden />
      <strong role="alert">{project.sourceLanguage
        ? l('源语言与目标语言相同，请确认是否选错了目标语言。',
          'Source and target languages are the same. Double-check your target language.')
        : l(`检测到源语言为${detected}，与目标语言相同。请确认目标语言。`,
          `Detected ${detected}, the same as your target language. Double-check your target.`)}</strong>
      <button className="wt-button primary" disabled={!!step} onClick={() => {
        setConfirm(false);
        setSettings('target');
      }}>{l('修改目标语言', 'Change target language')}</button>
      <button className="wt-button" disabled={!!step || blocked} onClick={() => {
        setConfirm(false);
        void session.start(file, created, { confirmSameLanguage: true });
      }}>{l('仍要继续', 'Continue anyway')}</button>
    </div>}
  </>;
}

export default function WebVideoTranslationWorkspace(props: WebVideoTranslationWorkspaceProps) {
  const l = useLocalizedCopy();
  const { adapters, jobId, initialDubbing } = props;
  const dialog = useSyncExternalStore(adapters.paywall.subscribe, adapters.paywall.getSnapshot);
  const [, render] = useReducer(value => value + 1, 0);
  const [session, setSession] = useState(() => new TranslationSession(adapters, render, undefined, initialDubbing));
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current !== jobId && session.id !== jobId) {
      setSession(new TranslationSession(adapters, render, undefined, initialDubbing));
    }
    lastJob.current = jobId;
    if (!session.id && jobId) void session.restore(jobId);
    else if (!session.id && initialDubbing !== undefined) session.change({ dubbing: initialDubbing });
  }, [jobId, session, adapters, initialDubbing]);
  useEffect(() => {
    const save = () => { if (document.hidden) void session.flush(); };
    document.addEventListener('visibilitychange', save);
    return () => {
      document.removeEventListener('visibilitychange', save);
      session.dispose();
    };
  }, [session]);
  const { storage, step, id, isSample } = session;
  const studio = !!id || isSample;
  const leave = isSample ? () => setSession(new TranslationSession(adapters, render, undefined, initialDubbing)) : props.onBack;
  const restore = id && !session.isSrt && !session.source;
  const notices = <>
    {storage === 'text-only' && <p role="alert">{l('空间不足或配音不可用，仅保留字幕。请及时导出。', 'Only subtitles are available locally. Export now to keep your audio.')}</p>}
    {storage === 'unavailable' && <p role="alert">{l('本地存储不可用，刷新前请先导出。', 'Local storage unavailable. Export before refreshing.')}</p>}
    {!step && session.languageConflict ? <DetectedLanguageNotice session={session} /> :
      <WebProgressBar session={session} onStop={isSample && step !== 'export' ? leave : session.cancel} />}
  </>;
  return <section className={studio ? 'wt wt-result video-translation-page' : 'creator-tool-embedded wt'}
    data-subtitle-immersive={studio} aria-label={l('视频翻译', 'Video Translation')}>
    {!studio && notices}
    {!studio && !jobId && <Start session={session} created={props.onJobCreated} tabs={props.embeddedTabs}
      sampleRequest={props.sampleRequest} onSampleHandled={props.onSampleHandled} />}
    {jobId && !id && !step && <button className="wt-button" onClick={props.onBack}>{l('返回首页', 'Back home')}</button>}
    {studio && <TranslationResult key={id} session={session} onBack={leave} notices={notices}
      recovery={restore && step === 'restore' ? <small role="status">{l('正在恢复本地视频…', 'Restoring local video…')}</small>
        : restore ? <FileDrop session={session} select={file => void session.reattach(file, l)} /> : undefined} />}
    {dialog && <AuthPaywallModals dialog={dialog} />}
  </section>;
}
