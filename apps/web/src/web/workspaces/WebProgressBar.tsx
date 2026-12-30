import { useEffect, useState } from 'react';
import { Check, CircleAlert, CirclePause, LoaderCircle, Play, Square } from 'lucide-react';
import '../../features/dashboard/creator-task-progress.css';
import '../../features/dashboard/subtitle-editor.css';
import { OriginalErrorDetails } from '../../features/issues/OriginalErrorDetails.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { formatDiagnosticDetail, translationError } from './translation-errors.js';
import { progressPercent } from './translation-progress.js';
import type { TranslationSession, WebStageProgress } from './translation-session.js';

export function WebWorkflowSteps({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { step, project, segments } = session;
  const hasText = project.cues.length > 0;
  const translated = hasText && !session.pending.length;
  const dubbed = hasText && segments.size === project.cues.length;
  const current = step === 'export' || session.completed === 'export' ? 4
    : step === 'dubbing' ? 3 : step === 'translate' || step === 'terminology' || step === 'finalizing' ? 2
    : step === 'extract' || step === 'transcribe' ? 1 : step ? 0
    : !hasText ? 1 : !translated ? 2 : project.dubbing && !dubbed ? 3 : 4;
  const labels = [l('素材', 'Media'), l('转录', 'Transcribe'), l('翻译', 'Translate'), l('配音', 'Dub'), l('合成', 'Export')];
  const done = [!!session.id, hasText || !!project.transcript, translated, dubbed, session.completed === 'export'];
  return <ol className="subtitle-workflow-steps" aria-label={l('翻译流程', 'Translation workflow')}>
    {labels.map((label, i) => <li key={label} data-state={done[i] ? 'completed' : 'pending'}
      aria-current={i === current && !done[i] ? 'step' : undefined}>
      <span className="subtitle-workflow-step-indicator">{done[i] ? <Check size={13} /> : i + 1}</span>{label}
      {done[i] && <span className="subtitle-workflow-step-status">{l('已完成', 'Completed')}</span>}
    </li>)}
  </ol>;
}

function StageSummary({ progress, now }: { progress: WebStageProgress; now: number }) {
  const l = useLocalizedCopy();
  const { step, sublabel, startedAtMs, chunkIndex, chunkTotal, completedItems, totalItems, estimatedSeconds } = progress;
  const seconds = Math.max(0, Math.floor((now - startedAtMs) / 1000));
  const elapsed = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  const label = {
    reading: l('读取素材', 'Reading media'), restore: l('恢复草稿', 'Restoring draft'), preflight: l('核算积分', 'Checking credits'),
    extract: l('提取音频', 'Extracting audio'), transcribe: l('转录语音', 'Transcribing'), translate: l('翻译字幕', 'Translating'),
    terminology: l('分析术语与对话风格', 'Analyzing terminology and style'),
    finalizing: l('整理字幕', 'Finalizing subtitles'),
    dubbing: l('生成配音', 'Dubbing'), export: l('导出视频与音频', 'Exporting media')
  }[step];
  const detail = sublabel && {
    decoding_audio: l('解码音轨', 'Decoding audio'), encoding_audio: l('编码 AAC', 'Encoding AAC'),
    encoding_wav: l('编码 WAV', 'Encoding WAV'), uploading: l('上传音频', 'Uploading audio'),
    transcribing: l('云端转写中', 'Transcribing in the cloud'),
    aligning: l('对齐时间轴', 'Aligning timestamps'), grouping: l('语义分句', 'Grouping sentences'),
    translating: l('配对翻译', 'Translating sentence pairs')
  }[sublabel];
  return <div className="creator-task-progress-bar-summary" role="status">
    <strong>{label}</strong>
    <div>
      {detail && <span>{detail}</span>}
      {totalItems !== undefined && <span>{l(`已完成 ${completedItems ?? 0} / ${totalItems} 句`, `${completedItems ?? 0} / ${totalItems} lines complete`)}</span>}
      {chunkTotal && chunkIndex && <span>{step === 'translate' ? l(`第 ${chunkIndex} / ${chunkTotal} 批`, `Batch ${chunkIndex} / ${chunkTotal}`)
        : l(`第 ${chunkIndex} / ${chunkTotal} 段`, `Part ${chunkIndex} / ${chunkTotal}`)}</span>}
      <span className="creator-task-progress-bar-timing" aria-live="off">{l(`已运行 ${elapsed}`, `Elapsed ${elapsed}`)}</span>
      {estimatedSeconds && <span>{l(`预计 ${estimatedSeconds} 秒`, `About ${estimatedSeconds}s`)}</span>}
      {seconds >= 30 && <span>{seconds >= 120
        ? l('处理时间较长，请保持此页面打开。', 'This is taking longer. Keep this tab open.')
        : l('仍在处理中，请稍候。', 'Still processing. Please wait.')}</span>}
    </div>
  </div>;
}

export function WebProgressBar({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { stageProgress, error, project, id, completed } = session;
  const [now, setNow] = useState(Date.now);
  const [dismissed, setDismissed] = useState(false);
  const running = !!stageProgress;
  useEffect(() => {
    if (running) {
      setDismissed(false);
      const timer = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(timer);
    }
    if (completed) {
      const timer = window.setTimeout(() => setDismissed(true), 1500);
      return () => window.clearTimeout(timer);
    }
  }, [running, completed]);
  const failed = error != null && !stageProgress;
  const resume = !stageProgress && id && (!project.cues.length || !!session.pending.length);
  const succeeded = completed && !running && !dismissed && !failed && !resume;
  if (!running && !resume && !failed && !succeeded) return null;
  const percent = stageProgress || succeeded ? progressPercent(stageProgress ?? 'complete', now) : undefined;
  const Icon = running ? LoaderCircle : succeeded ? Check : failed ? CircleAlert : CirclePause;
  return <div className="creator-task-progress-bar" data-state={running ? 'running' : succeeded ? 'succeeded' : failed ? 'failed' : 'paused'}>
    <div className="creator-task-progress-bar-content">
      <span className="creator-task-progress-bar-icon" data-spinning={!!stageProgress}><Icon size={18} /></span>
      {stageProgress ? <StageSummary progress={stageProgress} now={now} /> : succeeded ?
        <div className="creator-task-progress-bar-summary" role="status"><strong>{l('已完成', 'Completed')}</strong></div> :
        <div className="creator-task-progress-bar-summary" role="alert">
        <strong>{failed ? l('处理失败', 'Processing failed') : l('翻译未完成', 'Translation incomplete')}</strong>
        {failed && <div><span data-wrap>{translationError(error, l)}</span></div>}
      </div>}
      {percent !== undefined && <div className="creator-task-progress-bar-percent">{Math.floor(percent)}<span>%</span></div>}
      {!succeeded && <div className="creator-task-progress-bar-actions">
        {stageProgress && <button onClick={session.cancel}><Square size={12} />{l('停止', 'Stop')}</button>}
        {resume && <button disabled={!project.cues.length && !session.source && !project.transcript} onClick={() => void session.resume()}>
          <Play size={13} />{l('继续翻译', 'Resume translation')}</button>}
        {failed && <OriginalErrorDetails detail={formatDiagnosticDetail(error)} />}
      </div>}
    </div>
    {percent !== undefined && <div className="creator-task-progress-bar-track" role="progressbar"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(percent)} aria-label={l('任务进度', 'Task progress')}>
      <span style={{ width: `${percent}%` }} />
    </div>}
  </div>;
}
