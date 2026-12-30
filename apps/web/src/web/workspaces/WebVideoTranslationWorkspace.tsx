import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Captions, FileVideo, Mic2, PlayCircle, Upload, X } from 'lucide-react';
import type { CreatorArtifact } from '@opencreator/protocol';
import { TtsVoicePicker } from '../../components/tts/TtsVoicePicker.js';
import { OriginalErrorDetails } from '../../features/issues/OriginalErrorDetails.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { WebAdapters } from '../adapters/web-adapters.js';
import { budgetClipLimitSec } from '../engine/types.js';
import { estimateTranslation } from '../engine/ui/budget-gate.js';
import { AuthPaywallModals, WorkbenchDialog } from './AuthPaywallModals.js';
import { TranslationResult } from './TranslationResult.js';
import { mediaTypes, TranslationSession } from './translation-session.js';
import { formatDiagnosticDetail, translationError } from './translation-errors.js';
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

function FileDrop({ session, select }: { session: TranslationSession; select(file: File): void }) {
  const l = useLocalizedCopy();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const restoring = !!session.id;
  const label = restoring ? l('重新选择原文件', 'Reselect original file') : l('选择本地文件', 'Choose local file');
  return <div className="wt-drop" data-drag={drag} onDragOver={event => { event.preventDefault(); setDrag(true); }}
    onDragLeave={() => setDrag(false)} onDrop={event => {
      event.preventDefault();
      setDrag(false);
      const file = event.dataTransfer.files[0];
      if (file && !session.step) select(file);
    }}>
    <input ref={input} type="file" hidden aria-label={label} accept={restoring ? mediaTypes : `${mediaTypes},.srt`}
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) select(file);
      }} />
    <Upload size={24} strokeWidth={1.6} />
    <strong>{restoring ? l('重新选择原视频以恢复预览与烧录导出', 'Reselect the original media to restore preview and video export')
      : l('拖入视频、音频或字幕文件', 'Drop a video, audio or subtitle file')}</strong>
    <small>{restoring ? session.title : l('MP4、MOV、WebM、MP3、M4A、WAV 或 SRT', 'MP4, MOV, WebM, MP3, M4A, WAV or SRT')}</small>
    <button className="wt-button" disabled={!!session.step} onClick={() => input.current?.click()}><FileVideo size={15} />{label}</button>
  </div>;
}

function VoiceSettings({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { project, adapters } = session;
  const { voiceId, voiceModel, targetLanguage } = project;
  useEffect(() => {
    if (voiceId || session.step) return;
    let active = true;
    void adapters.ttsPreview.getTtsVoices('openai', voiceModel).catch(() => undefined).then(result => {
      if (!active || session.step || session.project.voiceId) return;
      const voices = result?.voices ?? [];
      const voice = voices.find(v => v.previewLanguages?.includes(targetLanguage)) ?? voices.find(v => v.recommended) ?? voices[0];
      if (voice) session.change({ voiceId: voice.id });
      else if (voiceModel === 'grok-tts') session.change({ voiceModel: 'tts-1' });
    });
    return () => { active = false; };
  }, [session, adapters, voiceId, voiceModel, targetLanguage, session.step]);
  return <div className="wt-voice">
    <div className="wt-row wt-voice-header">
      <strong><Mic2 size={15} />{l('配音设置', 'Dubbing settings')}</strong>
      <select aria-label={l('语音模型', 'Speech model')} disabled={!!session.step} value={voiceModel}
        onChange={event => session.change({ voiceModel: event.target.value === 'tts-1' ? 'tts-1' : 'grok-tts', voiceId: '' })}>
        <option value="grok-tts">Grok TTS</option><option value="tts-1">TTS-1</option>
      </select>
      <small>{l('免费试听', 'Free preview')}</small>
    </div>
    <TtsVoicePicker id="web-translation-voice" provider="openai" model={voiceModel} value={voiceId}
      service={adapters.ttsPreview} presentation="library" allowPreviewLanguage disabled={!!session.step}
      onChange={value => session.change({ voiceId: value })} />
    {!session.id && <label><input type="checkbox" checked={session.autoDub} disabled={!!session.step}
      onChange={event => { session.autoDub = event.target.checked; session.render(); }} />
      {l('翻译完成后自动配音（不暂停）', 'Dub automatically after translation')}</label>}
  </div>;
}

function Start({ session, created }: { session: TranslationSession; created(id: string): void }) {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const names = new Intl.DisplayNames([language], { type: 'language' });
  const [file, setFile] = useState<File>();
  const [duration, setDuration] = useState<number>();
  const { project, step } = session;
  useEffect(() => {
    setDuration(undefined);
    if (!file || /\.srt$/i.test(file.name)) return;
    let active = true;
    void session.adapters.loadEngine().then(engine => engine.inspectMediaFile(file)).then(media => {
      if (active) setDuration(media.durationSec);
    }).catch(() => { /* Starting the task reports a localized media error. */ });
    return () => { active = false; };
  }, [file, session]);
  const seconds = Math.min(duration ?? 10, project.clipLimitSec ?? Infinity);
  const estimated = Math.ceil(estimateTranslation(undefined, seconds).total);
  return <>
    {file ? <div className="wt-row wt-selected"><FileVideo size={24} /><strong>{file.name}</strong>
      <button className="wt-button" aria-label={l('移除文件', 'Remove file')} disabled={!!step} onClick={() => setFile(undefined)}><X size={16} /></button>
    </div> : <FileDrop session={session} select={setFile} />}
    <div className="wt-row wt-between">
      <label>{l('目标语言', 'Target language')}
        <select value={project.targetLanguage} disabled={!!step} onChange={event => session.change({ targetLanguage: event.target.value })}>
          {['zh','en','ja','ko','fr','de','es','it','pt','ru','ar','hi','th','vi','id','tr','nl','pl'].map(code =>
            <option key={code} value={code}>{names.of(code)}</option>)}
        </select>
      </label>
      <div className="wt-row">
        <button className="wt-button" disabled={!!step} aria-pressed={!project.dubbing} onClick={() => session.change({ dubbing: false })}>
          <Captions size={16} />{l('双语字幕', 'Bilingual subtitles')}</button>
        <button className="wt-button" disabled={!!step} aria-pressed={project.dubbing} onClick={() => session.change({ dubbing: true })}>
          <Mic2 size={16} />{l('双语字幕 + AI 配音', 'Bilingual subtitles + AI dubbing')}</button>
      </div>
    </div>
    <small>{!file ? l(`示例转写与翻译预计消耗 ${estimated} 积分，配音另计。`, `Sample transcription and translation cost about ${estimated} credits, plus dubbing.`)
      : duration ? l(`转写与翻译预计消耗 ${estimated} 积分，配音另计。`, `Transcription and translation cost about ${estimated} credits, plus dubbing.`)
        : l('翻译和配音按实际用量消耗积分。', 'Translation and dubbing use credits based on usage.')}</small>
    {project.dubbing && <VoiceSettings session={session} />}
    <div className="wt-row wt-between">
      <button className="wt-button" disabled={!!step} onClick={() => void session.start(undefined, created)}>
        <PlayCircle size={16} />{l('10 秒示例视频体验', 'Try a 10-second sample')}</button>
      <div className="wt-row">
        {!file?.name.toLowerCase().endsWith('.srt') && <select aria-label={l('翻译范围', 'Translation range')} disabled={!!step}
          value={project.clipLimitSec ?? ''} onChange={event => session.change({ clipLimitSec: event.target.value ? budgetClipLimitSec : null })}>
          <option value="">{l('全片', 'Full length')}</option><option value={budgetClipLimitSec}>{l('体验前 180 秒', 'First 180 seconds')}</option>
        </select>}
        <button className="wt-button primary" disabled={!file || !!step} onClick={() => void session.start(file, created)}>
          {l('开始翻译', 'Start translation')}<ArrowRight size={16} /></button>
      </div>
    </div>
  </>;
}

function Progress({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const progress = session.stageProgress;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!progress) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [progress?.startedAtMs]);
  if (!progress) return null;
  const { step, sublabel, ratio, startedAtMs, chunkIndex, chunkTotal, completedItems, totalItems, estimatedSeconds } = progress;
  const seconds = Math.max(0, Math.floor((now - startedAtMs) / 1000));
  const elapsed = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  const label = {
    reading: l('读取素材', 'Reading media'), restore: l('恢复草稿', 'Restoring draft'), preflight: l('核算积分', 'Checking credits'),
    extract: l('提取音频', 'Extracting audio'), transcribe: l('转写语音', 'Transcribing'), translate: l('翻译字幕', 'Translating'),
    terminology: l('分析术语与对话风格', 'Analyzing terminology and style'),
    dubbing: l('生成配音', 'Dubbing'), export: l('导出视频与音频', 'Exporting media')
  }[step];
  const detail = sublabel && {
    decoding_audio: l('解码音轨', 'Decoding audio'), encoding_audio: l('编码 AAC', 'Encoding AAC'),
    encoding_wav: l('编码 WAV', 'Encoding WAV'), uploading: l('上传音频', 'Uploading audio'),
    transcribing: l('云端转写中', 'Transcribing in the cloud')
  }[sublabel];
  const body = <div className="wt-row" role="status"><strong>{detail ?? label}</strong>
    {totalItems !== undefined && <span>{l(`已完成 ${completedItems} / ${totalItems} 句`, `${completedItems} / ${totalItems} lines complete`)}</span>}
    {chunkTotal && <span>{step === 'translate' ? l(`第 ${chunkIndex} / ${chunkTotal} 批`, `Batch ${chunkIndex} / ${chunkTotal}`)
      : l(`第 ${chunkIndex} / ${chunkTotal} 段`, `Part ${chunkIndex} / ${chunkTotal}`)}</span>}
    {estimatedSeconds && <small>{l(`预计 ${estimatedSeconds} 秒`, `About ${estimatedSeconds}s`)}</small>}
    <progress aria-label={detail ?? label} max={1} value={ratio} />
    {ratio !== undefined && `${Math.round(ratio * 100)}%`}
    <small aria-live="off">{l(`已运行 ${elapsed}`, `Elapsed ${elapsed}`)}</small>
    <button className="wt-button" onClick={session.cancel}>{l('取消', 'Cancel')}</button></div>;
  return session.step === 'export' ? <WorkbenchDialog title={l('正在导出', 'Exporting')} close={session.cancel}>{body}</WorkbenchDialog> : body;
}

export default function WebVideoTranslationWorkspace(props: WebVideoTranslationWorkspaceProps) {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const { adapters, jobId, initialDubbing } = props;
  const dialog = useSyncExternalStore(adapters.paywall.subscribe, adapters.paywall.getSnapshot);
  const [, render] = useReducer(value => value + 1, 0);
  const [session, setSession] = useState(() => new TranslationSession(adapters, render, language === 'zh-CN' ? 'zh' : 'en', initialDubbing));
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current !== jobId && session.id !== jobId) {
      setSession(new TranslationSession(adapters, render, language === 'zh-CN' ? 'zh' : 'en', initialDubbing));
    }
    lastJob.current = jobId;
    if (!session.id && jobId) void session.restore(jobId);
    else if (!session.id && initialDubbing !== undefined) session.change({ dubbing: initialDubbing });
  }, [jobId, session, adapters, initialDubbing, language]);
  useEffect(() => {
    const save = () => { if (document.hidden) void session.flush(); };
    document.addEventListener('visibilitychange', save);
    return () => {
      document.removeEventListener('visibilitychange', save);
      session.dispose();
    };
  }, [session]);
  const { storage, completed, step, id, project } = session;
  const restore = id && !session.isSrt && !session.source;
  return <section className={`creator-tool-embedded wt${id ? ' wt-result' : ''}`} aria-label={l('视频翻译', 'Video Translation')}>
    {!id && props.embeddedTabs}
    {id && <div className="wt-row wt-heading">
      <button className="wt-button" title={l('返回首页', 'Back home')} onClick={props.onBack}><ArrowLeft size={16} /></button>
      <strong>{session.title}</strong>
      <small role="status">{storage === 'pending' ? l('正在保存', 'Saving') : storage === 'saved' ? l('已保存到本机', 'Saved locally') : ''}</small>
    </div>}
    {storage === 'text-only' && <p role="alert">{l('空间不足或配音不可用，仅保留字幕。请及时导出。', 'Only subtitles are available locally. Export now to keep your audio.')}</p>}
    {storage === 'unavailable' && <p role="alert">{l('本地存储不可用，刷新前请先导出。', 'Local storage unavailable. Export before refreshing.')}</p>}
    {session.error != null && <div role="alert"><p>{translationError(session.error, l)}</p>
      <OriginalErrorDetails detail={formatDiagnosticDetail(session.error)} /></div>}
    {completed && <small role="status">{{ translate: l('双语字幕已就绪', 'Bilingual subtitles ready'),
      dubbing: l('配音已就绪', 'Dubbing ready'), export: l('导出完成', 'Export complete') }[completed]}</small>}
    <Progress session={session} />
    {!id && !jobId && <Start session={session} created={props.onJobCreated} />}
    {jobId && !id && !step && <button className="wt-button" onClick={props.onBack}>{l('返回首页', 'Back home')}</button>}
    {id && <>
      {!step && (!project.cues.length || session.pending.length > 0) && <div className="wt-row">
        <button className="wt-button" disabled={!project.cues.length && !session.source}
          onClick={() => void session.resume()}>{l('继续翻译', 'Resume translation')}</button>
      </div>}
      {project.clipLimitSec && session.source && <button className="wt-button" disabled={!!step} onClick={() => {
        if (window.confirm(l('全片转写会使用积分并替换体验片段的字幕与配音。继续吗？',
          'Full transcription costs credits and replaces preview subtitles and audio. Continue?'))) void session.resume(true);
      }}>{l('翻译全片', 'Translate full file')}</button>}
      <TranslationResult session={session} voice={project.dubbing ? <VoiceSettings session={session} /> : undefined}
        recovery={restore ? <FileDrop session={session} select={file => void session.reattach(file, l)} /> : undefined} />
    </>}
    {dialog && <AuthPaywallModals dialog={dialog} />}
  </section>;
}
