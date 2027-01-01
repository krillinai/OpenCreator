import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { ArrowRight, Captions, Clock3, FileAudio, FileVideo, Mic2, PlayCircle, Sparkles, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
import type { CreatorArtifact } from '@opencreator/protocol';
import AppSelect from '../../components/forms/Select.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { WebAdapters } from '../adapters/web-adapters.js';
import { budgetClipLimitSec } from '../engine/types.js';
import { formatCompactTime } from '../engine/subtitle/srt.js';
import { languages, sameLanguage } from '../engine/wasm/translation.js';
import { estimateTranslation } from '../engine/ui/budget-gate.js';
import { AuthPaywallModals } from './AuthPaywallModals.js';
import { WebProgressBar } from './WebProgressBar.js';
import { SpeechModel, WebVoiceDropdown } from './WebVoiceDropdown.js';
import { TranslationResult } from './TranslationResult.js';
import { mediaTypes, TranslationSession } from './translation-session.js';
import { useLanguageProbe } from './use-language-probe.js';
import { useTranslationPreflight } from './translation-preflight.js';
import './web-translation.css';

export type WebVideoTranslationWorkspaceProps = {
  adapters: WebAdapters;
  jobId?: string;
  embeddedTabs?: ReactNode;
  initialDubbing?: boolean;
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
      <div className="image-generation-reference" data-loaded={!!file}>
        <label className="image-generation-reference-upload" title={label}>
          {picker}
          <span className="image-generation-reference-thumbnail">
            {file ? <FilePreview file={file} /> : <Upload size={24} strokeWidth={1.5} />}
          </span>
          {!file && <span className="image-generation-reference-copy"><span>
            <strong>{l('上传', 'Upload')}</strong><small>{l('本地文件', 'Local file')}</small>
          </span></span>}
        </label>
        {file && <button type="button" className="image-generation-reference-remove" aria-label={l('移除文件', 'Remove file')}
          title={l('移除文件', 'Remove file')} disabled={!!session.step} onClick={onClear}><X size={16} /></button>}
      </div>
      <button type="button" className="image-generation-prompt-field wt-file-picker" title={label}
        disabled={!!session.step} onClick={() => input.current?.click()}>
        {file ? <span className="wt-file-info">
          <strong title={file.name}>{file.name}</strong>
          <small><span>{file.name.split('.').pop()?.toUpperCase()}</span>
            {!!duration && `${formatCompactTime(duration).split('.')[0]} · `}
            {file.size < 1048576 ? `${Math.ceil(file.size / 1024)} KB` : `${(file.size / 1048576).toFixed(2)} MB`}</small>
        </span> : <span className="wt-file-hint">{l('拖入视频、音频或字幕文件，支持 MP4、MOV、WebM、MP3、M4A、WAV 或 SRT',
          'Drop a video, audio or subtitle file here — MP4, MOV, WebM, MP3, M4A, WAV or SRT')}</span>}
      </button>
      <div className="image-generation-prompt-tools">
        {children}
        {file && <button type="button" title={l('清空文件', 'Clear file')} aria-label={l('清空文件', 'Clear file')}
          disabled={!!session.step} onClick={onClear}><Trash2 size={16} /></button>}
      </div>
    </>}
  </div>;
}

function VoiceSettings({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  return <div className="wt-voice-grid">
    <div className="wt-voice-header">
      <strong><Mic2 size={15} />{l('配音设置', 'Dubbing settings')}</strong>
      <SpeechModel session={session} />
      <small>{l('免费试听', 'Free preview')}</small>
    </div>
    <WebVoiceDropdown session={session} />
    {!session.id && <label><input type="checkbox" checked={session.autoDub} disabled={!!session.step}
      onChange={event => { session.autoDub = event.target.checked; session.render(); }} />
      {l('翻译完成后自动配音（不暂停）', 'Dub automatically after translation')}</label>}
  </div>;
}

function useLanguageOptions() {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const names = new Intl.DisplayNames([language], { type: 'language' });
  const label = (code: string) => code === 'zh_cn' ? l('简体中文', 'Simplified Chinese') :
    code === 'zh_tw' ? l('繁體中文', 'Traditional Chinese') : names.of(code);
  return { label, options: languages.map(code => <option key={code} value={code}>{label(code)}</option>) };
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
  return <a href={l('/?lang=zh#download', '/#download')} target="_blank" rel="noopener noreferrer"
    className={primary ? 'wt-button primary' : undefined}>{l('下载 OpenCreator 桌面端', 'Download OpenCreator for desktop')}</a>;
}

function Start({ session, created, tabs }: { session: TranslationSession; created(id: string): void; tabs?: ReactNode }) {
  const l = useLocalizedCopy();
  const { options, label } = useLanguageOptions();
  const targetLabel = useRef<HTMLLabelElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [confirm, setConfirm] = useState<'file' | 'sample'>();
  const { project, step } = session;
  const preflight = useTranslationPreflight(file, project.clipLimitSec, session.adapters);
  const { duration, limit, long, canDecode, failed, noMp4, blocked } = preflight;
  const { checking, check } = useLanguageProbe(project.sourceLanguage || step || preflight.restricted ? undefined : file, session.adapters);
  const reason = limit ? l(`文件超过当前浏览器的 ${limit} 上限，请使用桌面端翻译。`,
    `This file exceeds the ${limit} limit for this browser. Use the desktop app to translate it.`)
    : failed ? l('无法读取媒体信息，请检查文件或使用桌面端。', 'Unable to read media details. Check the file or use the desktop app.')
    : long ? canDecode ? l('网页版仅支持 30 分钟以内的全片翻译。可选择体验前 180 秒，或用桌面端翻译全片。',
      'This file exceeds 30 minutes. Select First 180 seconds or use the desktop app for the full file.')
      : l('文件超过 30 分钟，当前浏览器无法解码片段，请用桌面端翻译。',
        'This file exceeds 30 minutes and this browser cannot decode a clip. Use the desktop app.') : undefined;
  const detected = project.targetLanguage.startsWith('zh') ? l('中文', 'Chinese') : label(project.targetLanguage);
  function start(kind: 'file' | 'sample') {
    const submit = (language?: string) => {
      if (session.project.targetLanguage !== project.targetLanguage) return;
      if (sameLanguage(language, project.targetLanguage, !project.sourceLanguage)) setConfirm(kind);
      else void session.start(kind === 'file' ? file : undefined, created);
    };
    if (kind === 'file' && !project.sourceLanguage) check(submit);
    else submit(project.sourceLanguage);
  }
  useEffect(() => { setConfirm(undefined); }, [file, project.sourceLanguage, project.targetLanguage, project.clipLimitSec]);
  const seconds = Math.min(duration ?? 10, project.clipLimitSec ?? Infinity);
  const estimated = Math.ceil(estimateTranslation(undefined, seconds).total);
  const cost = !file ? l(`示例约 ${estimated} 积分`, `Sample ≈ ${estimated} credits`)
    : duration ? l(`约 ${estimated} 积分`, `≈ ${estimated} credits`) : l('按量计费', 'Usage-based');
  const costHint = l('转写与翻译预估费用，配音另计。', 'Estimated transcription and translation cost. Dubbing costs extra.');
  return <>
    <p className="wt-desktop-hint" data-limited={typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined' || !!noMp4}>
      {l('长视频合成和完整功能推荐使用 macOS 或 Windows 桌面端。', 'For long videos and all export options, use the macOS or Windows app.')} <DesktopDownload />
    </p>
    <div className="creator-tool-stack image-generation-studio">
      <form className="image-generation-composer wt-composer" onSubmit={event => {
        event.preventDefault();
        if (step || checking || blocked) return;
        if (file) start('file');
        else input.current?.click();
      }}>
        <fieldset className="image-generation-fields">
          <FileDrop session={session} select={setFile} file={file} duration={duration} inputRef={input} onClear={() => setFile(undefined)}
            heading={tabs ?? <h2><FileVideo size={17} />{l('视频翻译', 'Video Translation')}</h2>}>
            <button type="button" className="wt-sample" disabled={!!step || checking} onClick={() => start('sample')}>
              <PlayCircle size={16} />{l('体验 10 秒示例', 'Try a 10-second sample')}</button>
          </FileDrop>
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
            <div className="image-generation-settings-trigger wt-languages">
              <AppSelect aria-label={l('视频原语言', 'Source language')} value={project.sourceLanguage ?? ''} disabled={!!step}
                onValueChange={value => session.change({ sourceLanguage: value || undefined })}>
                <option value="">{l('自动检测', 'Auto-detect')}</option>
                {options}
              </AppSelect>
              <ArrowRight size={15} aria-hidden />
              <label ref={targetLabel}>
                <AppSelect aria-label={l('目标语言', 'Target language')} value={project.targetLanguage} disabled={!!step}
                  onValueChange={targetLanguage => session.change({ targetLanguage })}>{options}</AppSelect>
              </label>
            </div>
            <div className="image-generation-settings-trigger wt-params">
              <AppSelect aria-label={l('输出模式', 'Output mode')} value={project.dubbing ? 'dub' : 'subtitles'} disabled={!!step}
                renderOptionIcon={value => value === 'dub' ? <Mic2 size={16} /> : <Captions size={16} />}
                onValueChange={value => session.change({ dubbing: value === 'dub' })}>
                <option value="subtitles">{l('双语字幕', 'Bilingual subtitles')}</option>
                <option value="dub">{l('双语字幕 + AI 配音', 'Bilingual subtitles + AI dubbing')}</option>
              </AppSelect>
              {!file?.name.toLowerCase().endsWith('.srt') && <AppSelect aria-label={l('翻译范围', 'Translation range')} disabled={!!step || checking}
                renderOptionIcon={() => <Clock3 size={15} />}
                value={project.clipLimitSec ?? ''} onValueChange={value => session.change({ clipLimitSec: value ? budgetClipLimitSec : null })}>
                <option value="">{l('全片', 'Full length')}</option><option value={budgetClipLimitSec}>{l('体验前 180 秒', 'First 180 seconds')}</option>
              </AppSelect>}
            </div>
            <div className="image-generation-submit-row">
              <small title={costHint}>{cost}{project.dubbing && l('，配音另计', ' + dubbing')}</small>
              <button type="submit" className="creator-tool-primary" disabled={!!step || checking || blocked}>
                <Sparkles size={16} />{checking ? l('检测中…', 'Checking...') : l('开始翻译', 'Start translation')}</button>
            </div>
          </div>
        </fieldset>
      </form>
    </div>
    {confirm && <div className="wt-row wt-language-notice">
      <TriangleAlert size={17} aria-hidden />
      <strong role="alert">{project.sourceLanguage
        ? l('源语言与目标语言相同，请确认是否选错了目标语言。',
          'Source and target languages are the same. Double-check your target language.')
        : l(`检测到源语言为${detected}，与目标语言相同。请确认目标语言。`,
          `Detected ${detected}, the same as your target language. Double-check your target.`)}</strong>
      <button className="wt-button primary" disabled={!!step} onClick={() => {
        setConfirm(undefined);
        targetLabel.current?.control?.click();
      }}>{l('修改目标语言', 'Change target language')}</button>
      <button className="wt-button" disabled={!!step || (confirm === 'file' && blocked)} onClick={() => {
        setConfirm(undefined);
        void session.start(confirm === 'file' ? file : undefined, created, { confirmSameLanguage: true });
      }}>{l('仍要继续', 'Continue anyway')}</button>
    </div>}
    {project.dubbing && <VoiceSettings session={session} />}
  </>;
}

export default function WebVideoTranslationWorkspace(props: WebVideoTranslationWorkspaceProps) {
  const l = useLocalizedCopy();
  const { adapters, jobId, initialDubbing } = props;
  const dialog = useSyncExternalStore(adapters.paywall.subscribe, adapters.paywall.getSnapshot);
  const [, render] = useReducer(value => value + 1, 0);
  const [session, setSession] = useState(() => new TranslationSession(adapters, render, 'zh_cn', initialDubbing));
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current !== jobId && session.id !== jobId) {
      setSession(new TranslationSession(adapters, render, 'zh_cn', initialDubbing));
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
  const { storage, step, id } = session;
  const restore = id && !session.isSrt && !session.source;
  const notices = <>
    {storage === 'text-only' && <p role="alert">{l('空间不足或配音不可用，仅保留字幕。请及时导出。', 'Only subtitles are available locally. Export now to keep your audio.')}</p>}
    {storage === 'unavailable' && <p role="alert">{l('本地存储不可用，刷新前请先导出。', 'Local storage unavailable. Export before refreshing.')}</p>}
    {!step && session.languageConflict ? <DetectedLanguageNotice session={session} /> : <WebProgressBar session={session} />}
  </>;
  return <section className={id ? 'wt wt-result video-translation-page' : 'creator-tool-embedded wt'}
    data-subtitle-immersive={!!id} aria-label={l('视频翻译', 'Video Translation')}>
    {!id && notices}
    {!id && !jobId && <Start session={session} created={props.onJobCreated} tabs={props.embeddedTabs} />}
    {jobId && !id && !step && <button className="wt-button" onClick={props.onBack}>{l('返回首页', 'Back home')}</button>}
    {id && <TranslationResult key={id} session={session} onBack={props.onBack} notices={notices}
      recovery={restore && step === 'restore' ? <small role="status">{l('正在恢复本地视频…', 'Restoring local video…')}</small>
        : restore ? <FileDrop session={session} select={file => void session.reattach(file, l)} /> : undefined} />}
    {dialog && <AuthPaywallModals dialog={dialog} />}
  </section>;
}
