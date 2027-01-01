import { readCreatorResultSnapshots, type CreatorArtifact, type CreatorJob } from '@opencreator/protocol';
import { ArrowLeft, ArrowUpRight, CircleAlert, Clock3, Download, FileText, Image as ImageIcon, LoaderCircle, Music2, PackageOpen, Play, Trash2, Video, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog.js';
import type { CreatorWebService } from '../../services/creator-service.js';
import { createRequestDeadline } from '../../runtime/request-deadline.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { useLocalizedCopy, type LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import { isMeaningfulCreatorJob, ProjectCoverImage, projectCover, youtubeThumbnailUrls } from '../projects/creator-job-presentation.js';
import { writingPrompts } from '../projects/writing-prompts.js';
import { isYtDlpCaptionConnectionRefused, isYtDlpCaptionTimeout, isYtDlpPreviewConnectionRefused, isYtDlpPreviewTimeout } from '../issues/issue-catalog.js';
import { generationHistoryTypeForWorkspace, type GenerationHistoryType } from './generation-history-type.js';
import { useAppCapabilities } from '../../app/app-capabilities.js';
import { creatorWorkspaceForTemplate } from './creator-workspace.js';
import { autoClipPanelAdapter, creatorPanelAdapterFor } from './creator-panel-adapters.js';
import { formatDuration, hasDownloadFormats } from './download-probe.js';
import { translationStartupFailureMessage, translationStartupIssue } from './translation-startup-issue.js';
import './DashboardGenerationHistory.css';

export type { GenerationHistoryType } from './generation-history-type.js';

export type PendingDownloadProbe = { projectId: string; jobId: string; stageRunId: string };

const outputKinds = new Set([
  'source_video', 'source_audio', 'source_subtitle', 'target_subtitle', 'bilingual_subtitle',
  'dubbed_audio', 'horizontal_video', 'vertical_video', 'auto_clip_video', 'clean_video',
  'bilingual_video', 'cover_image', 'generated_image', 'generated_video', 'short_video_script',
  'xiaohongshu_post', 'publish_copy', 'script_manifest', 'shot_image', 'clip_candidates'
]);
const pageSize = 12;

const historyTypes: Array<{ value: GenerationHistoryType; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'image', label: 'image' },
  { value: 'video', label: 'video' },
  { value: 'text', label: 'text' },
  { value: 'audio', label: 'audio' }
];

type HistoryOutput = {
  artifact: CreatorArtifact;
  job: CreatorJob;
  name: string;
  title: string;
  type: string;
  kind: 'video' | 'image' | 'audio' | 'subtitle' | 'document';
};

type HistoryEntry =
  | { kind: 'process'; job: CreatorJob; createdAt: string }
  | { kind: 'output'; output: HistoryOutput; createdAt: string };

export default function DashboardGenerationHistory(props: {
  typeLabels?: Record<GenerationHistoryType, string>;
  hideDeleteFilesOption?: boolean;
  projectId: string;
  service: Pick<CreatorWebService, 'listJobs' | 'openArtifact'>
    & Partial<Pick<CreatorWebService, 'deleteJob' | 'openProjectCover'>>;
  onBackCreation(): void;
  onOpenJob(job: CreatorJob): void;
  initialType?: GenerationHistoryType;
  submittedTask?: { type: GenerationHistoryType };
  autoOpenDownload?: PendingDownloadProbe;
  initialVisibleCount?: number;
  onViewChange?(view: { type: GenerationHistoryType; visibleCount: number }): void;
}) {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const [jobs, setJobs] = useState<CreatorJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [type, setType] = useState<GenerationHistoryType>(props.initialType ?? 'all');
  const [visibleCount, setVisibleCount] = useState(props.initialVisibleCount ?? pageSize);
  const [downloadingId, setDownloadingId] = useState<string>();
  const [previewOutput, setPreviewOutput] = useState<HistoryOutput>();
  const previewTriggerRef = useRef<HTMLElement | null>(null);
  const [jobPendingDeletion, setJobPendingDeletion] = useState<CreatorJob>();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const loadControllerRef = useRef<AbortController>();
  const handledSubmissionRef = useRef<typeof props.submittedTask>(undefined);
  const openedDownloadRef = useRef<PendingDownloadProbe>();
  const load = useCallback(async () => {
    if (loadControllerRef.current !== undefined) return;
    const controller = new AbortController();
    loadControllerRef.current = controller;
    const deadline = createRequestDeadline(15_000, controller.signal);
    try {
      const response = await props.service.listJobs(props.projectId, { signal: deadline.signal });
      if (controller.signal.aborted) return;
      deadline.signal.throwIfAborted();
      setJobs(response.jobs);
      setError('');
    } catch {
      if (!controller.signal.aborted) {
        setError(l('生成记录加载失败，请稍后重试。', 'Could not load generation history. Try again later.'));
      }
    } finally {
      deadline.dispose();
      if (loadControllerRef.current === controller) {
        loadControllerRef.current = undefined;
        setLoading(false);
      }
    }
  }, [l, props.projectId, props.service]);

  useEffect(() => {
    setJobs([]);
    setError('');
    setLoading(true);
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      window.clearInterval(timer);
      loadControllerRef.current?.abort();
      loadControllerRef.current = undefined;
    };
  }, [load]);

  useEffect(() => {
    if (!props.submittedTask || handledSubmissionRef.current === props.submittedTask) return;
    handledSubmissionRef.current = props.submittedTask;
    setType(props.submittedTask.type);
    setVisibleCount(pageSize);
    void load();
  }, [props.submittedTask, load]);

  useEffect(() => {
    props.onViewChange?.({ type, visibleCount });
  }, [type, visibleCount, props.onViewChange]);

  useEffect(() => {
    const pending = props.autoOpenDownload;
    if (!pending || pending === openedDownloadRef.current || pending.projectId !== props.projectId) return;
    const job = jobs.find(candidate => candidate.id === pending.jobId
      && candidate.projectId === pending.projectId && candidate.templateId === 'video-download');
    const stage = job?.stages.at(-1);
    if (!job || stage?.id !== pending.stageRunId || stage.status !== 'succeeded' || !hasDownloadFormats(job)) return;
    openedDownloadRef.current = pending;
    props.onOpenJob(job);
  }, [jobs, props.autoOpenDownload, props.onOpenJob, props.projectId]);

  const outputs = useMemo(() => jobs
    .flatMap(job => historyArtifacts(job).map(artifact => ({
      artifact, job, name: artifactName(artifact, l), title: resultTitle(job, l, artifact), type: workflowLabel(job.templateId, l), kind: artifactKind(artifact.kind)
    })))
    .filter(output => type === 'all'
      || generationHistoryTypeForWorkspace(creatorWorkspaceForTemplate(output.job.templateId)) === type)
    .sort((left, right) => historyOutputTime(right).localeCompare(historyOutputTime(left))),
  [jobs, l, type]);
  const processJobs = jobs.filter(job => {
    const workspace = creatorWorkspaceForTemplate(job.templateId);
    return workspace !== undefined
      && (type === 'all' || generationHistoryTypeForWorkspace(workspace) === type)
      && isMeaningfulCreatorJob(job, writingPrompts)
      && processStageForJob(job) !== undefined;
  });
  const historyGroups = useMemo(() => {
    const entries: HistoryEntry[] = [
      ...processJobs.map(job => ({
        kind: 'process' as const, job, createdAt: processStageForJob(job)?.startedAt ?? job.createdAt
      })),
      ...outputs.slice(0, visibleCount).map(output => ({
        kind: 'output' as const, output, createdAt: historyOutputTime(output)
      }))
    ].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const result: Array<{ date: string; items: HistoryEntry[] }> = [];
    for (const entry of entries) {
      const date = entry.createdAt.slice(0, 10);
      const group = result.at(-1);
      if (group?.date === date) group.items.push(entry);
      else result.push({ date, items: [entry] });
    }
    return result;
  }, [outputs, processJobs, visibleCount]);

  async function download(output: HistoryOutput) {
    if (downloadingId !== undefined) return;
    setDownloadingId(output.artifact.id);
    try {
      const response = await props.service.openArtifact(output.job.id, output.artifact.id);
      if (!response.ok) throw new Error('download_failed');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = output.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setError(l('文件下载失败，请重试。', 'Could not download the file. Try again.'));
    } finally {
      setDownloadingId(undefined);
    }
  }

  const closePreview = useCallback(() => {
    const trigger = previewTriggerRef.current;
    setPreviewOutput(undefined);
    window.setTimeout(() => trigger?.focus(), 0);
  }, []);

  function openOutput(output: HistoryOutput, trigger: HTMLElement) {
    if (isPreviewableOutput(output)) {
      previewTriggerRef.current = trigger;
      setPreviewOutput(output);
    } else {
      props.onOpenJob(output.job);
    }
  }

  async function downloadJob(job: CreatorJob) {
    const artifact = downloadableArtifact(job);
    if (!artifact) return;
    await download({ artifact, job, name: artifactName(artifact, l), title: resultTitle(job, l, artifact), type: workflowLabel(job.templateId, l), kind: artifactKind(artifact.kind) });
  }

  function requestDeletion(job: CreatorJob) {
    setDeleteFiles(false);
    setJobPendingDeletion(job);
  }

  async function confirmDeletion() {
    if (!jobPendingDeletion || !props.service.deleteJob || deleting) return;
    setDeleting(true);
    try {
      await props.service.deleteJob(jobPendingDeletion.id, { deleteFiles: props.hideDeleteFilesOption || deleteFiles });
      setJobs(current => current.filter(job => job.id !== jobPendingDeletion.id));
      setJobPendingDeletion(undefined);
      setDeleteFiles(false);
    } catch {
      setError(l('项目删除失败，请稍后重试。运行中的项目需要先停止任务。', 'Could not delete the project. Stop any running task and try again.'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <main className="opencreator-scroll-page dashboard-generation-history-page">
      <div className="opencreator-page-content dashboard-generation-history-content">
        <header className="dashboard-generation-history-header">
          <div className="dashboard-generation-view-tabs" role="tablist" aria-label={l('创作视图', 'Creation view')}>
            <button type="button" role="tab" aria-selected="false" onClick={props.onBackCreation}><ArrowLeft size={15} />{l('创作', 'Create')}</button>
            <button type="button" role="tab" aria-selected="true"><PackageOpen size={15} />{l('生成记录', 'Generation history')}</button>
          </div>
        </header>
        <div className="dashboard-generation-history-types" role="group" aria-label={l('生成类型', 'Generation type')}>
          {historyTypes.map(item => <button
            type="button"
            key={item.value}
            aria-pressed={type === item.value}
            onClick={() => { setType(item.value); setVisibleCount(pageSize); }}
          >{props.typeLabels?.[item.value] ?? item.label}</button>)}
        </div>

        {historyGroups.map(group => <section className="dashboard-generation-history-date" key={group.date}>
            <h2>{formatDate(group.date, language)}</h2>
            <div className="dashboard-generation-history-grid">
              {group.items.map(item => {
                if (item.kind === 'process') {
                const job = item.job;
                const stage = processStageForJob(job)!;
                const translationAdapter = job.templateId === 'video-translation'
                  ? creatorPanelAdapterFor(job.templateId) : undefined;
                const backgroundSourceActive = job.stages.some(run => run.progress.backgroundSourceDownload === true
                  && (run.status === 'queued' || run.status === 'running'));
                const translationWorkflow = translationAdapter?.taskProgress?.(job, l);
                const translationStageProgress = translationAdapter?.readStageProgress(stage, l);
                const clipStageProgress = job.templateId === 'auto-clip' ? autoClipPanelAdapter.readStageProgress(stage, l) : undefined;
                const translationWaitingForSource = translationAdapter !== undefined && backgroundSourceActive
                  && stage.progress.backgroundSourceDownload !== true && stage.status === 'succeeded'
                  && translationWorkflow?.waitingForNext !== true;
                const translationWaitingForNext = translationAdapter !== undefined && backgroundSourceActive
                  && stage.status === 'succeeded' && translationWorkflow?.waitingForNext === true;
                const startupIssue = translationStartupIssue(job);
                const failed = stage.status === 'failed' || startupIssue !== undefined;
                const pending = !failed && (job.status === 'draft' || job.status === 'needs_input');
                const webGeneration = stage.executor === 'web' && ['image-generation', 'video-generation'].includes(job.templateId);
                const canceled = webGeneration && stage.status === 'canceled';
                const openable = webGeneration || failed || pending || (job.templateId === 'video-download'
                  && (stage.status === 'queued' || stage.status === 'running'));
                const percent = translationAdapter !== undefined
                  ? translationWaitingForSource ? 99 : Math.min(backgroundSourceActive ? 99 : 100,
                    translationWorkflow?.stage.id === stage.id && translationWorkflow.taskPercent !== null
                      ? translationWorkflow.taskPercent
                      : typeof stage.progress.percent === 'number' ? Math.round(stage.progress.percent) : 0)
                  : job.templateId === 'image-generation'
                  ? creatorPanelAdapterFor(job.templateId).readStageProgress(stage, l).percent
                  : typeof stage.progress.percent === 'number' ? Math.round(stage.progress.percent) : 0;
                const translationConnectionFailure = failed ? videoTranslationConnectionFailureMessage(job, stage, l) : undefined;
                const message = canceled ? l('已取消', 'Canceled')
                  : webGeneration && !pending ? failed ? l('生成失败', 'Generation failed') : l('正在生成', 'Generating') : pending
                  ? job.templateId === 'video-download'
                    ? l('请选择下载格式并继续创作', 'Choose a download format to continue')
                    : l('继续配置这个创作项目', 'Continue configuring this project')
                  : startupIssue ? translationStartupFailureMessage(startupIssue, l) : failed
                    ? translationConnectionFailure ?? stage.errorMessage ?? (typeof stage.progress.message === 'string' ? stage.progress.message : stage.stageId)
                    : translationWaitingForSource
                      ? l('视频翻译已完成，正在等待原视频', 'Translation complete; waiting for the source video', 'Översättningen är klar; väntar på originalvideon')
                    : translationWaitingForNext
                      ? l('当前阶段已完成，正在等待原视频以继续', 'Current stage complete; waiting for the source video to continue', 'Aktuellt steg är klart; väntar på originalvideon för att fortsätta')
                    : translationAdapter !== undefined
                      ? (translationStageProgress?.showMessage ? translationStageProgress.message : null)
                        ?? (typeof stage.progress.phase === 'string' ? translationAdapter.phaseLabel(stage.progress.phase, l) : null)
                        ?? translationAdapter.stageLabel(stage.stageId, l)
                    : clipStageProgress !== undefined
                      ? stage.status === 'queued' ? l('等待执行', 'Queued')
                        : [autoClipPanelAdapter.runningProgressText?.(stage, clipStageProgress, l) ?? l('执行中', 'Running'),
                          clipStageProgress.message].filter(Boolean).join(' · ')
                    : typeof stage.progress.message === 'string' ? stage.progress.message
                      : job.templateId === 'image-generation' && stage.progress.phase === 'generating_candidates'
                        ? l('正在生成图片', 'Generating image', 'Skapar bild') : stage.stageId;
                const title = resultTitle(job, l);
                const statusLabel = canceled ? l('已取消', 'Canceled') : failed ? l('生成失败', 'Generation failed') : pending ? l('待配置', 'Pending setup') : l('正在生成', 'Generating');
                const downloadable = downloadableArtifact(job);
                return <article
                  className={`dashboard-generation-result-card dashboard-generation-running-card${failed ? ' is-failed' : ''}`}
                  key={job.id}
                  role={openable ? 'link' : 'status'}
                  tabIndex={openable ? 0 : undefined}
                  aria-label={`${statusLabel} ${title}`}
                  onClick={event => {
                    if (!openable || (event.target as HTMLElement).closest('button, video')) return;
                    props.onOpenJob(job);
                  }}
                  onKeyDown={event => {
                    if (!openable || (job.templateId === 'video-download' && event.target !== event.currentTarget)
                      || (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault();
                    props.onOpenJob(job);
                  }}
                >
                  <div className="dashboard-generation-result-media">
                    {job.templateId === 'video-generation'
                      ? <VideoGenerationHistoryCover job={job} service={props.service} />
                      : <ProjectCoverImage job={job} youtubeCovers={projectPreviewUrls(job)} fallback={projectCover(job.templateId)} service={props.service.openProjectCover ? props.service as Pick<CreatorWebService, 'openProjectCover'> : undefined} />}
                    <HistoryMediaBadges job={job}>
                      <span className="dashboard-generation-job-status" title={statusLabel}>
                        {canceled ? <X size={15} /> : failed ? <CircleAlert size={15} /> : pending ? <PackageOpen size={15} /> : <LoaderCircle size={15} className="smart-dubbing-spinner" />}
                        <span className="dashboard-generation-running-percent">{canceled || failed || pending || percent === null ? statusLabel : `${percent}%`}</span>
                      </span>
                    </HistoryMediaBadges>
                    {downloadable ? <button type="button" className="dashboard-generation-result-download" disabled={downloadingId !== undefined} aria-busy={downloadingId === downloadable.id} aria-label={`${l('下载', 'Download')} ${artifactName(downloadable, l)}`} title={l('下载', 'Download')} onClick={event => { event.stopPropagation(); void downloadJob(job); }}>
                      {downloadingId === downloadable.id ? <LoaderCircle size={16} className="smart-dubbing-spinner" /> : <Download size={16} />}
                    </button> : null}
                    {props.service.deleteJob ? <button type="button" className="dashboard-generation-result-delete" aria-label={`${l('删除项目', 'Delete project')} ${title}`} title={l('删除项目', 'Delete project')} onClick={event => { event.stopPropagation(); requestDeletion(job); }}><Trash2 size={16} /></button> : null}
                    <button type="button" className="dashboard-generation-result-open" aria-label={`${l('打开', 'Open')} ${title}`} title={l('打开项目', 'Open project')} onClick={event => { event.stopPropagation(); props.onOpenJob(job); }}><ArrowUpRight size={16} /></button>
                  </div>
                  <div className="dashboard-generation-result-copy">
                    <strong title={title}>{title}</strong>
                    <small>{workflowLabel(job.templateId, l)} · {message}</small>
                    <HistoryTime job={job} />
                  </div>
                </article>;
                }
              const output = item.output;
              const clipTask = output.job.templateId === 'auto-clip';
              const openable = [
                'video-translation', 'transcription', 'video-download', 'cover', 'cover-generator',
                'image-generation', 'video-generation', 'smart-dubbing', 'short-video-script', 'auto-clip'
              ].includes(output.job.templateId);
              const previewable = isPreviewableOutput(output);
              return <article
                className="dashboard-generation-result-card"
                key={clipTask ? output.job.id : output.artifact.id}
                role={previewable ? 'button' : openable ? 'link' : undefined}
                tabIndex={previewable || openable ? 0 : undefined}
                aria-label={previewable ? `${l('预览', 'Preview')} ${output.title}` : openable ? `${l('打开', 'Open')} ${output.title}` : undefined}
                onClick={event => {
                  if ((!previewable && !openable) || (event.target as HTMLElement).closest('button')) return;
                  openOutput(output, event.currentTarget);
                }}
                onKeyDown={event => {
                  if ((!previewable && !openable) || event.target !== event.currentTarget
                    || (event.key !== 'Enter' && event.key !== ' ')) return;
                  event.preventDefault();
                  openOutput(output, event.currentTarget);
                }}
              >
                <GenerationArtifactMedia output={output} service={props.service} />
                <div className="dashboard-generation-result-copy">
                  <strong title={output.title}>{output.title}</strong>
                  <small>{output.type}{clipTask ? null : ` · ${output.name} · V${output.artifact.version}`}</small>
                  <HistoryTime job={output.job} generatedAt={output.artifact.createdAt} />
                </div>
                {!clipTask ? <button type="button" className="dashboard-generation-result-download" disabled={downloadingId !== undefined} aria-busy={downloadingId === output.artifact.id} onClick={() => void download(output)} aria-label={`${l('下载', 'Download')} ${output.name}`} title={l('下载', 'Download')}>
                  {downloadingId === output.artifact.id ? <LoaderCircle size={16} className="smart-dubbing-spinner" /> : <Download size={16} />}
                </button> : null}
                {props.service.deleteJob ? <button type="button" className="dashboard-generation-result-delete" aria-label={`${l('删除项目', 'Delete project')} ${output.title}`} title={l('删除项目', 'Delete project')} onClick={event => { event.stopPropagation(); requestDeletion(output.job); }}><Trash2 size={16} /></button> : null}
                {openable ? <button type="button" className="dashboard-generation-result-open" aria-label={`${l('打开项目编辑区', 'Open project editor')} · ${output.title}`} title={l('打开项目', 'Open project')} onClick={event => { event.stopPropagation(); props.onOpenJob(output.job); }}><ArrowUpRight size={16} /></button> : null}
              </article>;
              })}
          </div>
        </section>)}
        {error ? <p className="dashboard-generation-history-error" role="alert">{error}<button type="button" onClick={() => void load()}>{l('重试', 'Retry')}</button></p> : null}
        {loading && outputs.length === 0 && processJobs.length === 0 ? <div className="dashboard-generation-history-empty" role="status"><LoaderCircle className="smart-dubbing-spinner" size={24} />{l('正在加载生成记录', 'Loading generation history')}</div> : null}
        {!loading && !error && outputs.length === 0 && processJobs.length === 0 ? <div className="dashboard-generation-history-empty"><PackageOpen size={28} /><strong>{l('还没有生成记录', 'No generation history yet')}</strong><p>{l('完成一次创作后，结果会显示在这里。', 'Your results will appear here after you create something.')}</p></div> : null}
        {visibleCount < outputs.length ? <button type="button" className="dashboard-generation-history-more" onClick={() => setVisibleCount(count => count + pageSize)}>{l('加载更多', 'Load more')}</button> : null}
      </div>
      <ConfirmDialog
        open={jobPendingDeletion !== undefined}
        title={l('删除项目', 'Delete project')}
        description={<span className="dashboard-generation-delete-description">
          <span>{jobPendingDeletion ? l(`确认永久删除“${resultTitle(jobPendingDeletion, l)}”？项目记录及创作历史将无法恢复。`, `Permanently delete "${resultTitle(jobPendingDeletion, l)}"? Its project record and creation history cannot be restored.`) : ''}</span>
          {props.hideDeleteFilesOption ? null : <label className="dashboard-generation-delete-files"><input type="checkbox" aria-label={l('同时删除项目文件', 'Also delete project files')} checked={deleteFiles} disabled={deleting} onChange={event => setDeleteFiles(event.target.checked)} /><span>{l('同时删除上传素材、生成结果和缓存文件', 'Also delete uploads, generated results, and cached files')}</span></label>}
        </span>}
        confirmLabel={l('删除', 'Delete')}
        destructive
        busy={deleting}
        onCancel={() => { if (!deleting) { setJobPendingDeletion(undefined); setDeleteFiles(false); } }}
        onConfirm={() => void confirmDeletion()}
      />
      {previewOutput ? <HistoryMediaPreviewDialog
        output={previewOutput}
        service={props.service}
        downloading={downloadingId === previewOutput.artifact.id}
        onDownload={() => void download(previewOutput)}
        onClose={closePreview}
      /> : null}
    </main>
  );
}

function HistoryTime({ job, generatedAt }: { job: CreatorJob; generatedAt?: string }) {
  const l = useLocalizedCopy();
  const created = l('创建于', 'Created');
  const generated = l('生成于', 'Completed');
  const value = generatedAt ?? job.createdAt;
  const details = [
    `${created} ${formatHistoryTime(job.createdAt, true)}`,
    generatedAt && `${generated} ${formatHistoryTime(generatedAt, true)}`,
    `${l('更新于', 'Updated at')} ${formatHistoryTime(job.updatedAt, true)}`
  ].filter(Boolean).join('\n');
  return <time dateTime={value} title={details}>
    <Clock3 size={12} aria-hidden="true" />
    <span>{generatedAt ? generated : created} <bdi dir="ltr">{formatHistoryTime(value)}</bdi></span>
  </time>;
}

function historyVideoDuration(job: CreatorJob, output?: HistoryOutput): number | undefined {
  const durationOf = (artifact?: CreatorArtifact) => {
    const seconds = artifact?.metadata.duration;
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  };
  if (output?.kind === 'video' && job.templateId !== 'auto-clip') return durationOf(output.artifact);
  if (job.templateId === 'video-translation' || job.templateId === 'auto-clip') {
    const sources = job.artifacts.filter(artifact => artifact.kind === 'source_video' && artifact.status === 'completed');
    const source = sources.find(artifact => output?.artifact.sourceArtifactIds.includes(artifact.id))
      ?? sources.find(artifact => artifact.id === job.state.sourceArtifactId)
      ?? sources.at(-1);
    return durationOf(source);
  }
  if (!output && job.templateId === 'video-download' && (!job.state.mediaType || job.state.mediaType === 'video')) {
    const probe = job.artifacts.filter(artifact => artifact.kind === 'download_probe' && artifact.status === 'completed').at(-1);
    if (probe?.metadata.requestedUrl === readString(job.state.sourceUrl)) return durationOf(probe);
  }
  return undefined;
}

function HistoryMediaBadges({ job, output, children }: { job: CreatorJob; output?: HistoryOutput; children?: ReactNode }) {
  const l = useLocalizedCopy();
  const duration = historyVideoDuration(job, output);
  if (!children && duration === undefined) return null;
  return <div className="dashboard-generation-media-badges">
    {children}
    {duration !== undefined ? <span className="dashboard-generation-duration" dir="ltr" title={l('视频时长', 'Video duration')}>
      {formatDuration(duration)}
    </span> : null}
  </div>;
}

function useVideoStream(output: HistoryOutput) {
  const { videoPreviewUrl } = useAppCapabilities();
  const requestId = output.artifact.metadata.requestId;
  return output.artifact.kind === 'generated_video' && typeof requestId === 'string'
    ? videoPreviewUrl?.(requestId) : undefined;
}

function GenerationArtifactMedia(props: {
  output: HistoryOutput;
  service: Pick<CreatorWebService, 'openArtifact'> & Partial<Pick<CreatorWebService, 'openProjectCover'>>;
}) {
  const { output } = props;
  const stream = useVideoStream(output);
  const showProjectCover = output.job.templateId === 'auto-clip'
    || (output.kind === 'subtitle' && output.job.templateId === 'video-translation');
  const loadMedia = !showProjectCover && (output.kind === 'video' || output.kind === 'image');
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!loadMedia || stream) return;
    let active = true;
    let objectUrl: string | undefined;
    setFailed(false);
    void props.service.openArtifact(output.job.id, output.artifact.id)
      .then(async response => {
        if (!response.ok) throw new Error('preview_failed');
        objectUrl = URL.createObjectURL(await response.blob());
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      setUrl(undefined);
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl);
    };
  }, [loadMedia, stream, output.artifact.id, output.job.id, output.kind, props.service]);

  const video = output.kind === 'video' && !failed && (stream || url);
  return <div className="dashboard-generation-result-media" data-kind={output.kind}>
    {video ? <video src={video.includes('#') ? video : `${video}#t=0.1`} preload="metadata" muted playsInline
      onError={() => setFailed(true)} aria-label={output.name} /> : null}
    {output.kind === 'image' && url ? <img src={url} alt={output.name} /> : null}
    {showProjectCover ? <ProjectCoverImage job={output.job} youtubeCovers={projectPreviewUrls(output.job)} fallback={projectCover(output.job.templateId)} service={props.service.openProjectCover ? props.service as Pick<CreatorWebService, 'openProjectCover'> : undefined} /> : null}
    {!showProjectCover && (!loadMedia || failed) ? <span>{artifactIcon(output.kind, 30)}</span> : null}
    {!failed && output.kind === 'video' && isPreviewableOutput(output) ? <span className="dashboard-generation-result-play"><Play size={24} fill="currentColor" /></span> : null}
    {loadMedia && !stream && !url && !failed ? <span className="dashboard-generation-result-loading"><LoaderCircle size={22} className="smart-dubbing-spinner" /></span> : null}
    <HistoryMediaBadges job={output.job} output={output} />
  </div>;
}

function HistoryMediaPreviewDialog(props: {
  output: HistoryOutput;
  service: Pick<CreatorWebService, 'openArtifact'>;
  downloading: boolean;
  onDownload(): void;
  onClose(): void;
}) {
  const l = useLocalizedCopy();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const [url, setUrl] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const stream = useVideoStream(props.output);

  useEffect(() => {
    if (stream) {
      setUrl(stream);
      setLoading(false);
      return;
    }
    let active = true;
    let objectUrl: string | undefined;
    setUrl(undefined);
    setLoading(true);
    setFailed(false);
    void props.service.openArtifact(props.output.job.id, props.output.artifact.id)
      .then(async response => {
        if (!response.ok) throw new Error('preview_failed');
        objectUrl = URL.createObjectURL(await response.blob());
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [stream, props.output.artifact.id, props.output.job.id, props.service, retryCount]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
      } else if (event.key === 'Tab') {
        const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), video[controls]') ?? [])];
        if (focusable.length === 0) return;
        const index = focusable.indexOf(document.activeElement as HTMLElement);
        event.preventDefault();
        focusable[(index + (event.shiftKey ? focusable.length - 1 : 1)) % focusable.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props.onClose]);

  return createPortal(
    <div className="dashboard-generation-preview-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) props.onClose();
    }}>
      <section ref={dialogRef} className="dashboard-generation-preview" role="dialog" aria-modal="true"
        aria-label={`${l('预览', 'Preview')} ${props.output.title}`}>
        <header>
          <strong>{props.output.title}</strong>
          <div>
            <button type="button" disabled={props.downloading} onClick={props.onDownload}
              aria-label={`${l('下载', 'Download')} ${props.output.name}`} title={l('下载', 'Download')}>
              {props.downloading ? <LoaderCircle size={18} className="smart-dubbing-spinner" /> : <Download size={18} />}
            </button>
            <button ref={closeRef} type="button" onClick={props.onClose}
              aria-label={l('关闭预览', 'Close preview')} title={l('关闭预览', 'Close preview')}>
              <X size={20} />
            </button>
          </div>
        </header>
        <div className="dashboard-generation-preview-media">
          {loading ? <p role="status"><LoaderCircle size={20} className="smart-dubbing-spinner" />{l('正在加载预览', 'Loading preview')}</p> : null}
          {failed ? <p role="alert">{l('文件预览加载失败，请稍后重试。', 'The file preview failed to load. Try again later.')}
            <button type="button" onClick={() => setRetryCount(count => count + 1)}>{l('重试', 'Retry')}</button>
          </p> : null}
          {url && props.output.kind === 'video' ? <video src={url} controls autoPlay playsInline tabIndex={0} aria-label={props.output.name} /> : null}
          {url && props.output.kind === 'image' ? <img src={url} alt={props.output.name} /> : null}
        </div>
      </section>
    </div>,
    document.body
  );
}

function isPreviewableOutput(output: HistoryOutput): boolean {
  return output.job.templateId !== 'auto-clip' && (output.kind === 'image'
    || (output.kind === 'video' && output.job.templateId !== 'video-translation'));
}

function processStageForJob(job: CreatorJob): CreatorJob['stages'][number] | undefined {
  if (job.stages.at(-1)?.executor === 'web' && ['image-generation', 'video-generation'].includes(job.templateId)) {
    return job.status === 'completed' ? undefined : job.stages.at(-1);
  }
  const activeStage = job.stages.filter(stage => stage.status === 'queued' || stage.status === 'running' || stage.status === 'failed').at(-1);
  if (job.templateId === 'video-translation') {
    const foreground = job.stages.filter(stage => stage.progress.backgroundSourceDownload !== true
      && (stage.status === 'queued' || stage.status === 'running' || stage.status === 'failed')).at(-1);
    if (foreground && !(job.status === 'completed' && foreground.status === 'failed')) return foreground;
    const background = job.stages.filter(stage => stage.progress.backgroundSourceDownload === true
      && (stage.status === 'queued' || stage.status === 'running')).at(-1);
    if (background) return [...job.stages].reverse().find(stage => stage.progress.backgroundSourceDownload !== true
      && stage.status === 'succeeded') ?? background;
  }
  if (job.status === 'completed' && activeStage?.status === 'failed') return undefined;
  if (activeStage) return activeStage;
  if (job.status !== 'draft' && job.status !== 'needs_input') return undefined;
  return job.stages.at(-1) ?? {
    id: `${job.id}_pending`, jobId: job.id, stageId: 'setup', executor: 'creator', status: 'queued', dispatchStatus: 'queued',
    claimOwner: null, claimExpiresAt: null, attempt: 0, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
    progress: { phase: 'pending', percent: 0 }, errorCode: null, errorMessage: null, startedAt: null, finishedAt: null
  };
}

function videoTranslationConnectionFailureMessage(job: CreatorJob, selected: CreatorJob['stages'][number], l: LocalizeCopy): string | undefined {
  if (job.templateId !== 'video-translation' || !['subtitle', 'preview-source-video'].includes(selected.stageId)) return undefined;
  const subtitle = [...job.stages].reverse().find(stage => stage.stageId === 'subtitle');
  const preview = [...job.stages].reverse().find(stage => stage.stageId === 'preview-source-video');
  const captionsTimedOut = subtitle?.status === 'failed'
    && isYtDlpCaptionTimeout(subtitle.errorCode, subtitle.errorMessage);
  const previewTimedOut = preview?.status === 'failed'
    && isYtDlpPreviewTimeout(preview.errorCode, preview.errorMessage);
  const captionsRefused = subtitle?.status === 'failed'
    && isYtDlpCaptionConnectionRefused(subtitle.errorCode, subtitle.errorMessage);
  const previewRefused = preview?.status === 'failed'
    && isYtDlpPreviewConnectionRefused(preview.errorCode, preview.errorMessage);
  if (captionsTimedOut && previewTimedOut) return l(
    '视频平台连接超时，字幕读取和原视频预览未完成',
    'The video platform connection timed out; captions and source video preview could not be prepared.',
    'Anslutningen till videoplattformen tog för lång tid; undertexter och förhandsvisning kunde inte förberedas.'
  );
  if (captionsTimedOut && selected.stageId === 'subtitle') return l(
    '视频平台连接超时，字幕读取未完成',
    'The video platform connection timed out; captions could not be read.',
    'Anslutningen till videoplattformen tog för lång tid; undertexterna kunde inte läsas.'
  );
  if (previewTimedOut && selected.stageId === 'preview-source-video') return l(
    '视频平台连接超时，原视频预览未完成',
    'The video platform connection timed out; source video preview could not be prepared.',
    'Anslutningen till videoplattformen tog för lång tid; förhandsvisningen kunde inte förberedas.'
  );
  if (captionsRefused && previewRefused) return l(
    '视频平台连接被拒绝，字幕读取和原视频预览未完成',
    'The video platform connection was refused; captions and source video preview could not be prepared.',
    'Anslutningen till videoplattformen nekades; undertexter och förhandsvisning kunde inte förberedas.'
  );
  if (captionsRefused && selected.stageId === 'subtitle') return l(
    '视频平台连接被拒绝，字幕读取未完成',
    'The video platform connection was refused; captions could not be read.',
    'Anslutningen till videoplattformen nekades; undertexterna kunde inte läsas.'
  );
  if (previewRefused && selected.stageId === 'preview-source-video') return l(
    '视频平台连接被拒绝，原视频预览未完成',
    'The video platform connection was refused; source video preview could not be prepared.',
    'Anslutningen till videoplattformen nekades; förhandsvisningen kunde inte förberedas.'
  );
  return undefined;
}

function downloadableArtifact(job: CreatorJob): CreatorArtifact | undefined {
  return job.artifacts.filter(artifact => artifact.path !== null && artifact.status !== 'stale' && outputKinds.has(artifact.kind)).at(-1);
}

function historyArtifacts(job: CreatorJob): CreatorArtifact[] {
  const artifacts = job.artifacts.filter(artifact => artifact.path !== null
    && artifact.status !== 'stale' && outputKinds.has(artifact.kind));
  if (job.templateId !== 'video-translation' && job.templateId !== 'auto-clip') return artifacts;
  if (processStageForJob(job) !== undefined) return [];
  const result = job.templateId === 'video-translation' ? translationHistoryArtifact(artifacts)
    : artifacts.find(artifact => artifact.kind === 'auto_clip_video')
      ?? artifacts.find(artifact => artifact.kind === 'clip_candidates') ?? artifacts.at(-1);
  return result === undefined ? [] : [result];
}

function translationHistoryArtifact(artifacts: CreatorArtifact[]): CreatorArtifact | undefined {
  const priority = ['horizontal_video', 'vertical_video', 'bilingual_video', 'clean_video',
    'target_subtitle', 'bilingual_subtitle', 'dubbed_audio'];
  const results = artifacts.filter(artifact => priority.includes(artifact.kind));
  const candidates = results.length > 0
    ? results.filter(artifact => artifact.version === Math.max(...results.map(result => result.version)))
    : artifacts;
  return [...candidates].sort((left, right) => {
    const leftPriority = priority.indexOf(left.kind);
    const rightPriority = priority.indexOf(right.kind);
    return (leftPriority < 0 ? priority.length : leftPriority) - (rightPriority < 0 ? priority.length : rightPriority)
      || right.createdAt.localeCompare(left.createdAt);
  })[0];
}

function historyOutputTime(output: HistoryOutput): string {
  return output.job.templateId === 'video-translation' || output.job.templateId === 'auto-clip'
    ? output.job.updatedAt : output.artifact.createdAt;
}

function projectPreviewUrls(job: CreatorJob): string[] {
  const thumbnail = readString(job.artifacts.find(artifact => artifact.kind === 'download_probe')?.metadata.thumbnailUrl);
  return [...new Set([...(thumbnail ? [thumbnail] : []), ...youtubeThumbnailUrls(readString(job.state.sourceUrl))])];
}

function VideoGenerationHistoryCover(props: {
  job: CreatorJob;
  service: Pick<CreatorWebService, 'openArtifact'> & Partial<Pick<CreatorWebService, 'openProjectCover'>>;
}) {
  const referenceId = props.job.state.referenceImageArtifactId;
  const reference = typeof referenceId === 'string' ? props.job.artifacts.find(artifact => (
    artifact.id === referenceId && artifact.kind === 'reference_image'
    && artifact.path !== null && artifact.status !== 'stale'
  )) : undefined;
  const [cover, setCover] = useState<{ artifactId: string; url: string }>();
  const [failedId, setFailedId] = useState<string>();

  useEffect(() => {
    if (!reference || failedId === reference.id) return;
    let active = true;
    let objectUrl: string | undefined;
    void props.service.openArtifact(props.job.id, reference.id)
      .then(async response => {
        if (!response.ok) throw new Error('reference_cover_unavailable');
        objectUrl = URL.createObjectURL(await response.blob());
        if (active) setCover({ artifactId: reference.id, url: objectUrl });
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => { if (active) setFailedId(reference.id); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [failedId, props.job.id, props.service, reference?.id]);

  if (reference && cover?.artifactId === reference.id && failedId !== reference.id) {
    return <img src={cover.url} alt="" onError={() => setFailedId(reference.id)} />;
  }
  return <ProjectCoverImage
    job={props.job}
    youtubeCovers={projectPreviewUrls(props.job)}
    fallback={projectCover(props.job.templateId)}
    service={props.service.openProjectCover ? props.service as Pick<CreatorWebService, 'openProjectCover'> : undefined}
  />;
}

function artifactKind(kind: string): HistoryOutput['kind'] {
  if (/subtitle|caption/i.test(kind)) return 'subtitle';
  if (/script|publish_copy|clip_candidates|xiaohongshu_post/i.test(kind)) return 'document';
  if (/video/i.test(kind)) return 'video';
  if (/image|cover|storyboard/i.test(kind)) return 'image';
  if (/audio|narration|voice/i.test(kind)) return 'audio';
  return 'document';
}

function artifactName(artifact: CreatorArtifact, l: LocalizeCopy): string {
  const fileName = artifact.metadata.fileName;
  if (typeof fileName === 'string' && fileName.trim()) return fileName.trim();
  const pathName = artifact.path?.split(/[\\/]/).at(-1);
  return pathName || l('生成文件', 'Generated file');
}

function artifactIcon(kind: HistoryOutput['kind'], size: number) {
  if (kind === 'video') return <Video size={size} />;
  if (kind === 'image') return <ImageIcon size={size} />;
  if (kind === 'audio') return <Music2 size={size} />;
  return <FileText size={size} />;
}

function resultTitle(job: CreatorJob, l: LocalizeCopy, artifact?: CreatorArtifact): string {
  if (artifact?.kind === 'generated_image' || artifact?.kind === 'generated_video') {
    const settings = artifact.metadata.settingsSnapshot;
    const version = artifact.metadata.resultVersion ?? artifact.version;
    const prompt = readString(artifact.metadata.prompt)
      || (settings && typeof settings === 'object' && !Array.isArray(settings) && readString(settings.prompt))
      || readString(readCreatorResultSnapshots(job.state.resultSnapshots).find(snapshot => snapshot.version === version)?.state.prompt)
      || readString(job.state.prompt);
    if (prompt) return shorten(prompt, 72);
  }
  const probeTitle = job.artifacts.find(artifact => artifact.kind === 'download_probe')?.metadata.title;
  if (typeof probeTitle === 'string' && probeTitle.trim()) return shorten(probeTitle, 72);
  for (const key of ['projectName', 'title', 'topic', 'sourceFileName', 'prompt']) {
    const value = readString(job.state[key]);
    if (value) return shorten(value, 72);
  }
  const sourceUrl = readString(job.state.sourceUrl);
  if (sourceUrl) {
    try { return new URL(sourceUrl).hostname.replace(/^www\./, ''); } catch { return sourceUrl; }
  }
  return workflowLabel(job.templateId, l);
}

function workflowLabel(templateId: string, l: LocalizeCopy): string {
  const labels: Record<string, string> = {
    'video-translation': l('视频翻译', 'Video Translation'),
    transcription: l('视频转录', 'Video Transcription'),
    'video-download': l('视频下载', 'Video Download'),
    'video-generation': l('视频生成', 'Video Generation'),
    'image-generation': l('图像生成', 'Image Generation'),
    cover: l('封面生成', 'Cover Generator'),
    'short-video-script': l('短视频脚本', 'Short Video Script'),
    'xiaohongshu-post': l('小红书文案', 'Xiaohongshu Post'),
    'smart-dubbing': l('文本转语音', 'Text to Speech'),
    'auto-clip': l('视频切片', 'Video Clips')
  };
  return labels[templateId] ?? l('创作', 'Creation');
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function shorten(value: string, limit: number): string {
  const normalized = value.trim().replace(/\s+/g, ' ');
  return normalized.length <= limit ? normalized : `${normalized.slice(0, limit - 1)}…`;
}

function formatDate(value: string, language: string): string {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long', day: 'numeric' }).format(timestamp) : value;
}

function formatHistoryTime(value: string, full = false): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const pad = (part: number) => String(part).padStart(2, '0');
  const year = full || date.getFullYear() !== new Date().getFullYear() ? `${date.getFullYear()}-` : '';
  const day = `${year}${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}${full ? `:${pad(date.getSeconds())}` : ''}`;
}
