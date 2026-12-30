import type { CreatorJob, CreatorStageRun, OpenCreatorIssue } from '@opencreator/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { CreatorTaskProgressBar, CreatorTaskProgressNotice, useCreatorTaskProgress } from './CreatorCollaborationPanel.js';
import { videoTranslationPanelAdapter } from './creator-panel-adapters.js';
import { CreatorSessionProvider, useCreatorSession } from './creator-session-store.js';

afterEach(() => vi.useRealTimers());

function stage(stageId = 'tts', patch: Partial<CreatorStageRun> = {}): CreatorStageRun {
  return { id: 'tts_1', jobId: 'job_1', stageId, executor: 'test', status: 'running', dispatchStatus: 'claimed',
    claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
    progress: { workflow: true, baseResultVersion: 1, inputResultVersion: 1, phase: 'generating_voice', percent: 45, completed: 7, total: 20 },
    errorCode: null, errorMessage: null, startedAt: '2026-10-21T00:00:00Z', finishedAt: null, ...patch };
}

function job(stages = [stage()]): CreatorJob {
  return { id: 'job_1', projectId: 'project_1', templateId: 'video-translation', templateVersion: 2,
    status: 'running', revision: 1, presetOrigin: null, agentThreadId: null,
    state: { dubbing: true, composeVideo: true, videoFormat: 'horizontal' }, stages, artifacts: [], activities: [], providerRequests: [],
    createdAt: '2026-10-21T00:00:00Z', updatedAt: '2026-10-21T00:00:00Z' };
}

function mount(initial = job(), overrides: Record<string, unknown> = {}, showSourceProgress = false) {
  let push!: (value: CreatorJob) => void;
  const onCompleted = vi.fn();
  const onDetails = vi.fn();
  const onCancel = vi.fn();
  const onResume = vi.fn();
  const onPreview = vi.fn();
  const onDownload = vi.fn();
  const applyAction = vi.fn(async () => ({ job: initial }));
  function Harness() {
    push = useCreatorSession().applyRemoteSnapshot;
    const source = useCreatorSession().job.stages.find(run => run.stageId === 'preview-source-video');
    const task = useCreatorTaskProgress({ onCompleted });
    return <>{task ? <CreatorTaskProgressBar task={task} onDetails={onDetails} onCancel={onCancel} onResume={onResume}
      onPreview={onPreview} onDownload={onDownload} /> : null}
      {showSourceProgress && source ? <CreatorTaskProgressNotice stage={source} /> : null}</>;
  }
  const view = render(<LanguageProvider initialPreference="zh-CN"><CreatorSessionProvider initialJob={initial}
    service={{ applyAction, runAgentTurn: vi.fn(), ...overrides } as never}><Harness /></CreatorSessionProvider></LanguageProvider>);
  let revision = initial.revision;
  return { ...view, applyAction, onCompleted, onDetails, onCancel, onResume, onPreview, onDownload,
    push: (value: CreatorJob) => act(() => push({ ...value, revision: ++revision })) };
}

describe('shared persistent task progress', () => {
  it('recovers real dubbing progress without starting a task and opens details or cancellation', () => {
    const view = mount();
    const bar = screen.getByRole('region', { name: '当前任务进度' });
    expect(bar).toHaveTextContent('生成配音');
    expect(bar).toHaveTextContent('正在把字幕转成语音，接下来会让配音和字幕对齐。');
    expect(bar).not.toHaveTextContent(/7\s*\/\s*20/);
    expect(within(bar).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '23');
    expect(bar).not.toHaveTextContent('界面预览');
    expect(view.applyAction).not.toHaveBeenCalled();
    fireEvent.click(within(bar).getByRole('button', { name: '查看详情' }));
    expect(view.onDetails).toHaveBeenCalledOnce();
    fireEvent.click(within(bar).getByLabelText('更多任务操作'));
    fireEvent.click(within(bar).getByRole('button', { name: '终止当前任务' }));
    expect(view.onCancel).toHaveBeenCalledOnce();
  });

  it('shows what the dubbing task is doing without confusing segment counts with overall progress', () => {
    const tts = stage('tts', { progress: { workflow: true, targetResultVersion: 2, phase: 'preparing_voice', percent: 10 } });
    const initial = job([tts]);
    const view = mount(initial);
    const bar = screen.getByRole('region', { name: '当前任务进度' });
    const track = within(bar).getByRole('progressbar');
    expect(bar).toHaveTextContent('正在准备配音');
    expect(track).toHaveAttribute('aria-valuenow', '5');

    for (const [phase, percent, completed, total, text, overall] of [
      ['planning_voice', 20, 0, 0, '正在准备配音', 10],
      ['generating_voice', 38, 15, 58, '正在把字幕转成语音，接下来会让配音和字幕对齐。', 19],
      ['generating_voice', 90, 58, 58, '正在把字幕转成语音，接下来会让配音和字幕对齐。', 45],
      ['repairing_voice', 90, 8, 21, '正在调整过长的配音', 45],
      ['fitting_voice', 91, 21, 21, '正在对齐配音和字幕', 46],
      ['assembling_voice', 94, 21, 21, '正在生成完整音轨', 47],
      ['muxing_voice', 96, 21, 21, '正在把配音加入原视频', 48],
      ['collecting_outputs', 99, 21, 21, '正在整理输出文件', 50]
    ] as const) {
      view.push({ ...initial, stages: [{ ...tts, progress: { ...tts.progress, phase, percent, completed, total } }] });
      expect(bar).toHaveTextContent(text);
      expect(bar).not.toHaveTextContent(/\d+\s*\/\s*\d+\s*段|已就绪/);
      expect(bar).toHaveTextContent(new RegExp(`整体进度\\s*${overall}%`));
      expect(track).toHaveAttribute('aria-valuenow', String(overall));
      expect(within(bar).getByText('生成配音').closest('li')).toHaveAttribute('aria-current', 'step');
    }
    expect(view.onCompleted).not.toHaveBeenCalled();
  });

  it('finishes at dubbing when video composition is disabled', () => {
    const initial = job();
    initial.state.composeVideo = false;
    const view = mount(initial);
    const bar = screen.getByRole('region', { name: '当前任务进度' });
    expect(bar).not.toHaveTextContent('合成视频');
    view.push({ ...initial, status: 'completed', stages: [stage('tts', { status: 'succeeded', progress: { workflow: true, percent: 100 } })] });
    expect(bar).toHaveTextContent('配音已就绪');
    expect(bar).not.toHaveTextContent('视频已就绪');
    expect(within(bar).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('keeps the task progress monotonic between stages and completes only after the final render', () => {
    const initial = job();
    initial.state.videoFormat = 'all';
    const view = mount(initial);
    const tts = stage('tts', { status: 'succeeded', progress: { workflow: true, resultVersion: 2, percent: 100 } });
    view.push({ ...initial, status: 'completed', stages: [tts] });
    expect(screen.getByRole('region', { name: '当前任务进度' })).toHaveTextContent('正在准备合成横屏视频');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
    expect(view.onCompleted).not.toHaveBeenCalled();
    const horizontal = stage('render-horizontal', { id: 'render_1', progress: { workflow: true, workflowParentStageRunId: tts.id, targetResultVersion: 2, phase: 'rendering_video', percent: 12 } });
    const background = stage('preview-source-video', { id: 'download_1', progress: { backgroundSourceDownload: true, percent: 90, phase: 'downloading' } });
    view.push({ ...initial, stages: [tts, horizontal, background] });
    expect(screen.getByRole('region', { name: '当前任务进度' })).toHaveTextContent('正在合成视频');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '37');
    expect(screen.getByRole('region', { name: '当前任务进度' })).not.toHaveTextContent('下载原视频');
    const doneHorizontal = { ...horizontal, status: 'succeeded' as const };
    // Ignore the completed parallel download when following the render chain.
    view.push({ ...initial, status: 'completed', stages: [tts, doneHorizontal, { ...background, status: 'succeeded' }] });
    expect(screen.getByRole('region', { name: '当前任务进度' })).toHaveTextContent('正在准备合成竖屏视频');
    const vertical = stage('render-vertical', { id: 'render_2', progress: { workflow: true, workflowParentStageRunId: horizontal.id, targetResultVersion: 2 } });
    view.push({ ...initial, stages: [tts, doneHorizontal, vertical] });
    view.push({ ...initial, status: 'completed', stages: [tts, doneHorizontal, { ...vertical, status: 'succeeded' }] });
    expect(screen.getByRole('region', { name: '当前任务进度' })).toHaveTextContent('视频已就绪');
    expect(view.onCompleted).toHaveBeenCalledExactlyOnceWith(2, 'tts_1', 'render-vertical');
    fireEvent.click(screen.getByRole('button', { name: '查看成片' }));
    fireEvent.click(screen.getByRole('button', { name: '下载视频' }));
    expect(view.onPreview).toHaveBeenCalledOnce();
    expect(view.onDownload).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '关闭完成提示' }));
    expect(screen.queryByRole('region', { name: '当前任务进度' })).toBeNull();
  });

  it('does not move the workflow bar backward when a later stage starts at five percent', () => {
    const subtitle = stage('subtitle', { id: 'subtitle_1', progress: { workflow: true, percent: 25 } });
    const initial = job([subtitle]);
    initial.state.dubbing = false;
    initial.state.composeVideo = true;
    initial.state.videoFormat = 'horizontal';
    const first = videoTranslationPanelAdapter.taskProgress?.(initial, (zh: string) => zh);
    const render = stage('render-horizontal', { id: 'render_1', progress: {
      workflow: true, workflowParentStageRunId: subtitle.id, percent: 5
    } });
    const next = videoTranslationPanelAdapter.taskProgress?.({ ...initial, stages: [
      { ...subtitle, status: 'succeeded', progress: { workflow: true, percent: 100 } }, render
    ] }, (zh: string) => zh);
    expect(first?.taskPercent).toBe(13);
    expect(next?.taskPercent).toBeGreaterThan(first?.taskPercent ?? 0);
    expect(next?.taskPercent).toBe(53);
  });

  it('keeps parallel source download progress separate after subtitles finish', () => {
    const subtitle = stage('subtitle', { id: 'subtitle_1', progress: { workflow: true, phase: 'translating_subtitles', percent: 50 } });
    const source = stage('preview-source-video', { id: 'source_1', executor: 'download', progress: {
      backgroundSourceDownload: true, workflowParentStageRunId: subtitle.id,
      phase: 'downloading', percent: 0, downloadedBytes: 0, totalBytes: 100
    } });
    const initial = job([subtitle, source]);
    const view = mount(initial, {}, true);
    const translationBar = screen.getByRole('region', { name: '当前任务进度' });
    const translationProgress = within(translationBar).getByRole('progressbar');
    const sourceProgress = screen.getByRole('progressbar', { name: '原视频下载进度' });
    expect(translationProgress).toHaveAttribute('aria-valuenow', '17');
    expect(sourceProgress).toHaveAttribute('aria-valuenow', '0');

    view.push({ ...initial, stages: [{ ...subtitle, status: 'succeeded', progress: { ...subtitle.progress, percent: 100 } }, source] });
    expect(translationBar).not.toHaveTextContent('下载原视频');
    expect(translationProgress).toHaveAttribute('aria-valuenow', '33');
    expect(sourceProgress).toHaveAttribute('aria-valuenow', '0');

    view.push({ ...initial, stages: [{ ...subtitle, status: 'succeeded', progress: { ...subtitle.progress, percent: 100 } },
      { ...source, progress: { ...source.progress, percent: 50, downloadedBytes: 50 } }] });
    expect(translationProgress).toHaveAttribute('aria-valuenow', '33');
    expect(sourceProgress).toHaveAttribute('aria-valuenow', '50');
  });

  it('keeps the source download bar visible when the total size is unknown', () => {
    const source = stage('preview-source-video', { id: 'source_unknown', executor: 'download', progress: {
      backgroundSourceDownload: true, phase: 'downloading', percent: null,
      downloadedBytes: 33 * 1024 ** 2, totalBytes: null
    } });
    mount(job([source]), {}, true);

    const bar = screen.getByRole('progressbar', { name: '原视频下载进度' });
    expect(bar).toHaveAttribute('data-indeterminate', 'true');
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByText(/33\.0 MiB/)).toBeVisible();
  });

  it('labels a bitrate-based source size as approximate', () => {
    const source = stage('preview-source-video', { id: 'source_estimated', executor: 'download', progress: {
      backgroundSourceDownload: true, phase: 'downloading', percent: 28,
      downloadedBytes: 20 * 1024 ** 2, totalBytes: 55 * 1024 ** 2, totalBytesEstimated: true
    } });
    mount(job([source]), {}, true);

    expect(screen.getByRole('progressbar', { name: '原视频下载进度' })).toHaveAttribute('aria-valuenow', '28');
    expect(screen.getByText(/20\.0 MiB \/ ~55\.0 MiB/)).toBeVisible();
  });

  it('keeps the overall progress and labels the conversion phase separately', () => {
    const source = stage('prepare-source-video', {
      executor: 'download',
      progress: { phase: 'normalizing_media', percent: 98.90059326924516, phasePercent: 50 }
    });
    const view = mount(job([source]));
    const bar = screen.getByRole('region', { name: '当前任务进度' });
    expect(within(bar).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99');
    expect(within(bar).getByText('当前转换阶段 50%')).toBeVisible();
    expect(bar).not.toHaveTextContent('98.90059326924516');
    view.unmount();
  });

  it('uses elapsed time and reconnect feedback without fabricating a percentage', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-21T00:00:05Z'));
    const view = mount(job([stage('tts', { progress: { workflow: true, phase: 'planning_voice' } })]), {
      getJob: vi.fn(() => new Promise(() => undefined)), subscribeJobEvents: vi.fn(() => ({ close: vi.fn() }))
    });
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByText('连接中断，正在重连')).toBeVisible();
    act(() => vi.advanceTimersByTime(15_000));
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retries only the failed stage with the same version and guards repeated clicks', async () => {
    const failed = stage('render-horizontal', { id: 'failed_render', status: 'failed', errorMessage: '编码失败',
      progress: { workflow: true, inputResultVersion: 2, targetResultVersion: 2, baseResultVersion: 2, workflowParentStageRunId: 'tts_done' } });
    const issue: OpenCreatorIssue = {
      id: 'failed_render_issue', diagnosticId: 'OC-RENDER', code: 'render_failed',
      scope: { kind: 'creator-job', jobId: 'job_1' }, source: 'stage', category: 'execution', severity: 'error',
      status: 'open', stageId: failed.stageId, stageRunId: failed.id, summaryKey: 'issue.execution', summaryParams: {},
      fallbackMessage: '编码失败', retryable: true, repairActions: [{ kind: 'retry-operation', operationId: 'creator.retry-stage',
        requiresConfirmation: false, risk: 'normal' }], fingerprint: 'failed-render', occurrenceCount: 1,
      occurredAt: '2026-10-21T00:00:00Z', lastOccurredAt: '2026-10-21T00:00:00Z'
    };
    let resolve!: (value: { job: CreatorJob }) => void;
    const applyAction = vi.fn(() => new Promise<{ job: CreatorJob }>(done => { resolve = done; }));
    const view = mount({ ...job([failed]), status: 'failed', issues: [issue] }, { applyAction });
    expect(screen.getByText('编码失败')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '重试当前阶段' }));
    fireEvent.click(screen.getByRole('button', { name: '正在重试…' }));
    await act(async () => { await Promise.resolve(); });
    expect(applyAction).toHaveBeenCalledOnce();
    expect(applyAction.mock.calls[0]).toEqual(['job_1', expect.objectContaining({ action: 'run-stage', repairIssueId: issue.id, input: {
      stageId: 'render-horizontal', resumedFromStageRunId: 'failed_render', workflow: true,
      inputResultVersion: 2, targetResultVersion: 2, baseResultVersion: 2, workflowParentStageRunId: 'tts_done'
    } })]);
    await act(async () => resolve({ job: { ...job([stage('render-horizontal', { id: 'retry_render' })]), revision: 3 } }));
    expect(screen.queryByRole('button', { name: '重试当前阶段' })).toBeNull();
    expect(view.onCompleted).not.toHaveBeenCalled();
  });

  it('shows the insufficient-credit reason and allows a manual subtitle retry', async () => {
    const failed = stage('subtitle', { id: 'failed_subtitle', status: 'failed', errorCode: 'credits_insufficient',
      errorMessage: 'Provider error', progress: { workflow: true, phase: 'transcribing_audio' } });
    const view = mount({ ...job([failed]), status: 'failed' });
    expect(screen.getByRole('region', { name: '当前任务进度' })).toHaveTextContent('积分不足。请充值后重试当前阶段。');
    expect(view.applyAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '重试当前阶段' }));
    await act(async () => { await Promise.resolve(); });
    expect(view.applyAction).toHaveBeenCalledWith('job_1', expect.objectContaining({ action: 'run-stage', input: {
      stageId: 'subtitle', resumedFromStageRunId: failed.id, workflow: true
    } }));
  });

  it('retains failed retry feedback and offers resume after cancellation', async () => {
    const failed = stage('tts', { status: 'failed' });
    const view = mount({ ...job([failed]), status: 'failed' }, { applyAction: vi.fn().mockRejectedValue(new Error('offline')) });
    fireEvent.click(screen.getByRole('button', { name: '重试当前阶段' }));
    expect(await screen.findByText('重试未能启动，请查看详情后再试')).toBeVisible();
    view.push({ ...job([{ ...failed, status: 'canceled' }]), status: 'canceled' });
    fireEvent.click(screen.getByRole('button', { name: '继续任务' }));
    expect(view.onResume).toHaveBeenCalledOnce();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('does not resume or fire completion callbacks when reopening a finished task', () => {
    const view = mount({ ...job([stage('render-horizontal', { status: 'succeeded', progress: { workflow: true, resultVersion: 2 } })]), status: 'completed' });
    expect(screen.getByText('视频已就绪')).toBeVisible();
    expect(view.onCompleted).not.toHaveBeenCalled();
    expect(view.applyAction).not.toHaveBeenCalled();
  });

  it('uses saved workflow settings when editing a new draft after translation', () => {
    const current = job([stage('subtitle', { status: 'succeeded', progress: { workflow: true, resultVersion: 1 } })]);
    current.state.resultSnapshots = [{ version: 1, state: { dubbing: false, composeVideo: false } }];
    expect(videoTranslationPanelAdapter.taskProgress?.(current, (zh: string) => zh)).toBeNull();
  });

  it('labels a new version from the latest history even when generating from an older base', () => {
    const current = job();
    current.state.resultVersion = 1;
    current.state.resultSnapshots = [{ version: 1 }, { version: 4 }];
    expect(videoTranslationPanelAdapter.taskProgress?.(current, (zh: string) => zh)?.resultVersion).toBe(5);
  });

  it('keeps both render steps from the workflow snapshot while another version is being reviewed', () => {
    const tts = stage('tts', { status: 'succeeded', progress: { workflow: true, resultVersion: 2 } });
    const render = stage('render-horizontal', { id: 'render_1', progress: { workflow: true, workflowParentStageRunId: tts.id, targetResultVersion: 2 } });
    const current = job([tts, render]);
    current.state.resultSnapshots = [{ version: 2, state: { composeVideo: true, dubbing: true, videoFormat: 'all' } }];
    expect(videoTranslationPanelAdapter.taskProgress?.(current, (zh: string) => zh)?.steps.map(step => step.id))
      .toEqual(['tts', 'render-horizontal', 'render-vertical']);
  });
});
