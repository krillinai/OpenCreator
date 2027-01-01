import { useEffect, useState } from 'react';
import { Check, CheckCircle2, ChevronRight, CircleAlert, CirclePause, LoaderCircle, Play, Square } from 'lucide-react';
import '../../features/dashboard/creator-task-progress.css';
import '../../features/dashboard/subtitle-editor.css';
import { OriginalErrorDetails } from '../../features/issues/OriginalErrorDetails.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { formatDiagnosticDetail, translationError } from './translation-errors.js';
import { progressPercent, workflowStages } from './translation-progress.js';
import type { TranslationSession, WebStageProgress } from './translation-session.js';

export function WebWorkflowSteps({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { project, segments } = session;
  if (session.step) return null;
  const hasText = project.cues.length > 0;
  const translated = hasText && !session.pending.length;
  const dubbed = hasText && segments.size === project.cues.length;
  const current = session.completed === 'export' ? 4 : !hasText && !project.transcript ? 1
    : !translated ? 2 : project.dubbing && !dubbed ? 3 : 4;
  const labels = [l('媒体', 'Media'), l('转录', 'Transcribe'), l('翻译', 'Translate'), l('配音', 'Dubbing'), l('导出', 'Export')];
  const done = [!!session.id || !!session.source, hasText || !!project.transcript, translated, dubbed, session.completed === 'export'];
  return <ol className="subtitle-workflow-steps" aria-label={l('翻译流程', 'Translation workflow')}>
    {labels.map((label, i) => <li key={label} data-state={done[i] ? 'completed' : 'pending'}
      aria-current={i === current && !done[i] ? 'step' : undefined}>
      {i > 0 && <ChevronRight size={12} />}
      <span className="subtitle-workflow-step-indicator">{done[i] ? <Check size={12} /> : i + 1}</span>{label}
      {done[i] && <span className="subtitle-workflow-step-status">{l('已完成', 'Completed')}</span>}
    </li>)}
  </ol>;
}

function TaskStages({ progress, plan }: { progress: WebStageProgress; plan: TranslationSession['workflow'] }) {
  const l = useLocalizedCopy();
  const { stages, index } = workflowStages(progress, plan);
  const labels = {
    prepare: plan.sample ? l('媒体', 'Media') : l('准备', 'Prepare'), extract: l('提取音频', 'Extract audio'),
    transcribe: plan.sample ? l('转录', 'Transcribe') : l('云端转录', 'Transcribe'),
    aligning: l('词级对齐', 'Align words'), terminology: l('术语提取', 'Terminology'), grouping: l('语义分句', 'Group sentences'),
    translate: l('翻译', 'Translate'), dubbing: l('生成 AI 配音', 'AI dubbing'), ready: l('就绪', 'Ready'),
    export: l('导出', 'Export'), restore: l('恢复', 'Restore'), reading: l('读取素材', 'Read media')
  };
  return <ol className="creator-task-progress-bar-stages" aria-label={l('执行阶段', 'Workflow stages')}>
    {stages.map((stage, i) => <li key={stage} aria-current={i === index ? 'step' : undefined}
      data-completed={i < index || undefined}>
      {i > 0 && <ChevronRight size={13} aria-hidden="true" />}
      <span aria-hidden="true">{i < index ? <CheckCircle2 size={12} /> : i + 1}</span>
      {labels[stage]}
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
  const count = `${completedItems ?? 0} / ${totalItems ?? 0}`;
  const detail = sublabel && {
    decoding_audio: l('解码音轨', 'Decoding audio'), encoding_audio: l('编码 AAC', 'Encoding AAC'),
    encoding_wav: l('编码 WAV', 'Encoding WAV'), uploading: l('上传音频', 'Uploading audio'),
    transcribing: l('云端转写中', 'Transcribing in the cloud'),
    aligning: l('对齐时间轴', 'Aligning timestamps'), grouping: l('语义分句', 'Grouping sentences'),
    translating: l('配对翻译', 'Translating sentence pairs'),
    synthesizing: l(`生成初始配音 ${count} 句`, `Generating initial dubbing · ${count} lines`),
    adapting: l(`优化超长台词（第 ${progress.round} 轮 · ${count} 段）`, `Optimizing dialogue · Round ${progress.round} · ${count} segments`),
    evaluating_merges: l(`评估台词合并 ${count} 组`, `Evaluating dialogue merges · ${count} pairs`),
    merging: l(`合并超长台词 ${count} 段`, `Merging long lines · ${count} segments`),
    fitting: l(`对齐时间轴与音轨 ${count} 段`, `Aligning audio to timeline · ${count} segments`)
  }[sublabel];
  return <div className="creator-task-progress-bar-summary" role="status">
    <strong>{label}</strong>
    <div>
      {detail && <span>{detail}</span>}
      {totalItems !== undefined && !(step === 'dubbing' && detail) && <span>{l(`已完成 ${count} 句`, `${count} lines complete`)}</span>}
      {chunkTotal && chunkIndex && <span>{step === 'translate' || step === 'dubbing' ? l(`第 ${chunkIndex} / ${chunkTotal} 批`, `Batch ${chunkIndex} / ${chunkTotal}`)
        : l(`第 ${chunkIndex} / ${chunkTotal} 段`, `Part ${chunkIndex} / ${chunkTotal}`)}</span>}
      <span className="creator-task-progress-bar-timing" aria-live="off">{l(`已运行 ${elapsed}`, `Elapsed ${elapsed}`)}</span>
      {estimatedSeconds && <span>{l(`预计 ${estimatedSeconds} 秒`, `About ${estimatedSeconds}s`)}</span>}
      {seconds >= 30 && <span>{seconds >= 120
        ? l('处理时间较长，请保持此页面打开。', 'This is taking longer. Keep this tab open.')
        : l('仍在处理中，请稍候。', 'Still processing. Please wait.')}</span>}
    </div>
  </div>;
}

export function WebProgressBar({ session, onStop = session.cancel }: { session: TranslationSession; onStop?(): void }) {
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
  const count = session.failedDubbingLines;
  const retryDubbing = failed && count > 0;
  const resume = !retryDubbing && !stageProgress && id && (!project.cues.length || !!session.pending.length);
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
        <strong>{retryDubbing ? l(`已完成 ${session.segments.size}/${project.cues.length}，${count} 行失败`,
          `${session.segments.size}/${project.cues.length} complete, ${count} ${count === 1 ? 'line' : 'lines'} failed`)
          : failed ? l('处理失败', 'Processing failed') : l('翻译未完成', 'Translation incomplete')}</strong>
        {failed && <div><span data-wrap>{translationError(error, l)}</span></div>}
      </div>}
      {stageProgress && <TaskStages progress={stageProgress} plan={session.workflow} />}
      {percent !== undefined && <div className="creator-task-progress-bar-percent">{Math.floor(percent)}<span>%</span></div>}
      {!succeeded && <div className="creator-task-progress-bar-actions">
        {stageProgress && <button onClick={onStop}><Square size={12} />{l('停止', 'Stop')}</button>}
        {retryDubbing && <button onClick={() => void session.generate()}>
          <Play size={13} />{l('继续补配', 'Resume dubbing')}</button>}
        {resume && <button disabled={!project.cues.length && !session.source && !project.transcript} onClick={() => void session.resume()}>
          <Play size={13} />{l('继续翻译', 'Resume translation')}</button>}
        {failed && <OriginalErrorDetails detail={formatDiagnosticDetail(error, l)} />}
      </div>}
    </div>
    {percent !== undefined && <div className="creator-task-progress-bar-track" role="progressbar"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(percent)} aria-label={l('任务进度', 'Task progress')}>
      <span style={{ width: `${percent}%`, transition: succeeded ? 'none' : undefined }} />
    </div>}
  </div>;
}
