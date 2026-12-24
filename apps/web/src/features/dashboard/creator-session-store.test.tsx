import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CreatorEventEnvelope, CreatorJob, CreatorStageRun, OpenCreatorIssue } from '@opencreator/protocol';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { LanguageSwitchControls } from '../../test/LanguageSwitchControls.js';
import {
  CreatorSessionProvider,
  useCreatorSession
} from './creator-session-store.js';

function job(revision: number, state: Record<string, any>): CreatorJob {
  return {
    id: 'job_1',
    projectId: 'project_1',
    templateId: 'video-translation',
    templateVersion: 1,
    status: 'draft',
    revision,
    presetOrigin: null,
    state,
    agentThreadId: null,
    stages: [],
    artifacts: [],
    providerRequests: [],
    activities: [],
    issues: [],
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z'
  };
}

function pendingJob(state: Record<string, any> = {}): CreatorJob {
  return {
    ...job(0, state),
    id: 'pending:project_1:video-translation'
  };
}

function Harness() {
  const session = useCreatorSession();
  return (
    <div>
      <output aria-label="language">{String(session.state.targetLanguage)}</output>
      <output aria-label="dubbing">{String(session.state.dubbing)}</output>
      <output aria-label="conflicts">{session.conflictedFields.join(',')}</output>
      <output aria-label="error">{session.error?.code ?? ''}</output>
      <output aria-label="connection">{session.connection?.status ?? ''}</output>
      <button type="button" onClick={() => session.updateDraft({ targetLanguage: 'ja' }, { persist: false })}>change-local</button>
      <output aria-label="turns">{session.turns.map(turn => turn.content).join('|')}</output>
      <output aria-label="busy">{String(session.agentBusy)}</output>
      <output aria-label="stages">{session.job.stages.map(stage => `${stage.stageId}:${stage.status}`).join('|')}</output>
      <button type="button" onClick={() => session.updateDraft({ targetLanguage: 'ja' })}>
        change
      </button>
      <button type="button" onClick={() => void session.runAgentTurn('检查当前设置')}>
        run-agent
      </button>
      <button type="button" onClick={() => {
        const action = session.agentBusy ? session.steerAgentTurn : session.runAgentTurn;
        void action('补充要求');
      }}>
        send-agent
      </button>
      <button type="button" onClick={() => void session.respondAgentApproval('approval_1', 'approved', 7)}>
        approve
      </button>
    </div>
  );
}

function PendingHarness() {
  const session = useCreatorSession();
  useEffect(() => {
    session.updateDraft({ targetLanguage: 'en', dubbing: false }, { persist: false });
  }, [session.updateDraft]);
  return (
    <div>
      <output aria-label="pending-language">{String(session.state.targetLanguage)}</output>
      <button type="button" onClick={() => session.updateDraft({ targetLanguage: 'ja' })}>
        persist-change
      </button>
      <button type="button" onClick={() => void session.runAgentTurn('start from agent')}>
        pending-agent
      </button>
    </div>
  );
}

describe('CreatorSessionStore', () => {
  it('merges simultaneous task model choices and flushes the complete selection before starting', async () => {
    let current = job(0, { officialModels: { video: 'saved-video' } });
    let session!: ReturnType<typeof useCreatorSession>;
    const applyAction = vi.fn(async (_id: string, request: { action: string; input: { patch?: object } }) => {
      current = { ...current, revision: current.revision + 1, state: { ...current.state, ...request.input.patch } };
      return { job: current };
    });
    function Models() { session = useCreatorSession(); return <output>{JSON.stringify(session.state.officialModels)}</output>; }
    render(<CreatorSessionProvider initialJob={current} service={{ applyAction, runAgentTurn: vi.fn() } as never}><Models /></CreatorSessionProvider>);
    await act(async () => {
      session.updateDraft({ officialModels: { text: 'task-text' } });
      session.updateDraft({ officialModels: { image: 'task-image' } });
      session.updateDraft({ officialModels: { speech: 'task-speech' } });
      session.updateDraft({ officialModels: { transcription: 'task-transcription' } });
      await session.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } });
    });
    expect(current.state.officialModels).toEqual({ video: 'saved-video', text: 'task-text', image: 'task-image', speech: 'task-speech', transcription: 'task-transcription' });
    expect(applyAction.mock.calls.map(([, request]) => request.action)).toEqual(['update-settings', 'run-stage']);
    expect(session.state.officialModels).toEqual(current.state.officialModels);
  });

  it('retains newer download progress when an older control response, snapshot or SSE event arrives', async () => {
    const stage: CreatorStageRun = {
      id: 'download_1', jobId: 'job_1', stageId: 'download', executor: 'download', status: 'running',
      dispatchStatus: 'claimed', claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null,
      scopeKey: null, inputFingerprint: null, progress: { phase: 'downloading', percent: 42, downloadProgressSequence: 3 },
      errorCode: null, errorMessage: null, startedAt: null, finishedAt: null
    };
    const initial = { ...job(2, {}), templateId: 'video-download', status: 'running' as const, stages: [stage] };
    let session!: ReturnType<typeof useCreatorSession>;
    let emit!: (event: CreatorEventEnvelope) => void;
    let resolveControl!: (value: unknown) => void;
    const controlDownload = vi.fn(() => new Promise(resolve => { resolveControl = resolve; }));
    function SnapshotHarness() { session = useCreatorSession(); return <Harness />; }
    render(<CreatorSessionProvider initialJob={initial} service={{ applyAction: vi.fn(), runAgentTurn: vi.fn(),
      getJob: vi.fn(async () => ({ job: initial })),
      subscribeJobEvents: vi.fn((_id, onEvent) => { emit = onEvent; return { close: vi.fn() }; }), controlDownload
    } as never}><SnapshotHarness /></CreatorSessionProvider>);
    await waitFor(() => expect(emit).toBeDefined());
    let controlWork!: Promise<void>;
    await act(async () => { controlWork = session.controlDownload!(stage.id, 'resume'); });
    const latest = { ...stage, progress: { ...stage.progress, downloadProgressSequence: 6, percent: 48 } };
    const event = (incoming: CreatorStageRun): CreatorEventEnvelope => ({ id: `download:${incoming.progress.downloadProgressSequence}`,
      jobId: initial.id, revision: 2, kind: 'stage_progress', payload: { stage: incoming as never }, createdAt: initial.updatedAt });
    act(() => emit(event(latest)));
    act(() => emit(event({ ...stage, progress: { ...stage.progress, downloadControl: 'paused', downloadProgressSequence: 4 } })));
    act(() => session.applyRemoteSnapshot(initial));
    await act(async () => {
      resolveControl({ job: { ...initial, stages: [{ ...stage, progress: { ...stage.progress, downloadProgressSequence: 5 } }] }, stage, control: 'resumed' });
      await controlWork;
    });
    expect(session.job.stages[0]).toEqual(latest);
    expect(session.job.stages[0]!.progress.downloadControl).not.toBe('paused');
  });

  it('retains a newer stage percent when a later phase reports a smaller value', async () => {
    const stage: CreatorStageRun = {
      id: 'subtitle_1', jobId: 'job_1', stageId: 'subtitle', executor: 'krillinai', status: 'running',
      dispatchStatus: 'claimed', claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null,
      scopeKey: null, inputFingerprint: null, progress: { phase: 'preparing_source', percent: 20 },
      errorCode: null, errorMessage: null, startedAt: null, finishedAt: null
    };
    const initial = { ...job(2, {}), templateId: 'video-translation', status: 'running' as const, stages: [stage] };
    let session!: ReturnType<typeof useCreatorSession>;
    let emit!: (event: CreatorEventEnvelope) => void;
    const subscribeJobEvents = vi.fn((_id, onEvent) => { emit = onEvent; return { close: vi.fn() }; });
    function SnapshotHarness() { session = useCreatorSession(); return <Harness />; }
    render(<CreatorSessionProvider initialJob={initial} service={{ applyAction: vi.fn(), runAgentTurn: vi.fn(),
      getJob: vi.fn(async () => ({ job: initial })), subscribeJobEvents } as never}><SnapshotHarness /></CreatorSessionProvider>);
    await waitFor(() => expect(emit).toBeDefined());
    const lower = { ...stage, progress: { phase: 'reading_platform_captions', percent: 5, message: '正在获取平台字幕' } };
    act(() => session.applyRemoteSnapshot({ ...initial, stages: [lower] }));
    expect(session.job.stages[0]!.progress).toMatchObject({ phase: 'reading_platform_captions', message: '正在获取平台字幕', percent: 20 });
    act(() => emit({ id: 'subtitle:lower', jobId: initial.id, revision: 2, kind: 'stage_progress',
      payload: { stage: lower as never }, createdAt: initial.updatedAt }));
    expect(session.job.stages[0]!.progress).toMatchObject({ percent: 20 });
    const unknown = { ...stage, progress: { phase: 'merging_media', percent: null } };
    act(() => session.applyRemoteSnapshot({ ...initial, stages: [unknown] }));
    expect(session.job.stages[0]!.progress).toMatchObject({ percent: 20 });
  });

  it('shows unknown video provider progress after submission until a measured value arrives', async () => {
    const stage: CreatorStageRun = {
      id: 'video_1', jobId: 'job_1', stageId: 'generate', executor: 'video', status: 'running',
      dispatchStatus: 'claimed', claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null,
      scopeKey: null, inputFingerprint: null, progress: { phase: 'submitting', percent: 8 },
      errorCode: null, errorMessage: null, startedAt: null, finishedAt: null
    };
    const initial = { ...job(2, {}), templateId: 'video-generation', status: 'running' as const, stages: [stage] };
    let session!: ReturnType<typeof useCreatorSession>;
    let emit!: (event: CreatorEventEnvelope) => void;
    function SnapshotHarness() { session = useCreatorSession(); return <Harness />; }
    render(<CreatorSessionProvider initialJob={initial} service={{ applyAction: vi.fn(), runAgentTurn: vi.fn(),
      getJob: vi.fn(async () => ({ job: initial })),
      subscribeJobEvents: vi.fn((_id, onEvent) => { emit = onEvent; return { close: vi.fn() }; })
    } as never}><SnapshotHarness /></CreatorSessionProvider>);
    await waitFor(() => expect(emit).toBeDefined());
    const queued = { ...stage, progress: { phase: 'queued', percent: null } };
    act(() => session.applyRemoteSnapshot({ ...initial, stages: [queued] }));
    expect(session.job.stages[0]!.progress).toMatchObject({ phase: 'queued', percent: null });
    const unknown = { ...stage, progress: { phase: 'generating', percent: null } };
    act(() => emit({ id: 'video:unknown', jobId: initial.id, revision: 3, kind: 'stage_progress',
      payload: { stage: unknown as never }, createdAt: initial.updatedAt }));
    expect(session.job.stages[0]!.progress).toMatchObject({ phase: 'generating', percent: null });
    const generating = { ...stage, progress: { phase: 'generating', percent: 34 } };
    act(() => emit({ id: 'video:measured', jobId: initial.id, revision: 4, kind: 'stage_progress',
      payload: { stage: generating as never }, createdAt: initial.updatedAt }));
    expect(session.job.stages[0]!.progress).toMatchObject({ phase: 'generating', percent: 34 });
  });

  it('does not overwrite a failed job with a delayed successful action response', async () => {
    let resolveAction!: (value: { job: CreatorJob }) => void;
    const applyAction = vi.fn(() => new Promise<{ job: CreatorJob }>(resolve => { resolveAction = resolve; }));
    let session!: ReturnType<typeof useCreatorSession>;
    function SnapshotHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(<CreatorSessionProvider initialJob={job(0, {})} service={{ applyAction, runAgentTurn: vi.fn() } as never}>
      <SnapshotHarness />
    </CreatorSessionProvider>);
    let actionWork!: Promise<CreatorJob>;
    await act(async () => { actionWork = session.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } }); });
    expect(applyAction).toHaveBeenCalledTimes(1);
    const failed = { ...job(2, {}), status: 'failed' as const };
    act(() => session.applyRemoteSnapshot(failed));
    await act(async () => { resolveAction({ job: { ...job(1, {}), status: 'running' } }); await actionWork; });
    expect(session.job).toBe(failed);
    expect((await actionWork).status).toBe('failed');
    expect(screen.getByLabelText('error')).toBeEmptyDOMElement();
  });

  it('ignores snapshots and replayed events that regress the same stage from failed to running', async () => {
    const failedStage: CreatorStageRun = {
      id: 'stage_failure', jobId: 'job_1', stageId: 'subtitle', executor: 'krillinai', status: 'failed',
      dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null,
      scopeKey: null, inputFingerprint: null, progress: { percent: 8, status: 'running' },
      errorCode: 'creator_stage_failed', errorMessage: 'Failed', startedAt: null, finishedAt: '2026-08-21T00:00:01.000Z'
    };
    const failed = { ...job(2, {}), status: 'failed' as const, stages: [failedStage] };
    let session!: ReturnType<typeof useCreatorSession>;
    let emit!: (event: CreatorEventEnvelope) => void;
    const getJob = vi.fn(async () => ({ job: failed }));
    const subscribeJobEvents = vi.fn((_id, onEvent) => { emit = onEvent; return { close: vi.fn() }; });
    function SnapshotHarness() { session = useCreatorSession(); return <Harness />; }
    render(<CreatorSessionProvider initialJob={failed} service={{ applyAction: vi.fn(), runAgentTurn: vi.fn(), getJob, subscribeJobEvents } as never}>
      <SnapshotHarness />
    </CreatorSessionProvider>);
    await waitFor(() => expect(subscribeJobEvents).toHaveBeenCalledTimes(1));
    const runningStage = { ...failedStage, status: 'running' as const, finishedAt: null };
    act(() => session.applyRemoteSnapshot({ ...failed, status: 'running', stages: [runningStage] }));
    act(() => emit({ id: 'stale-stage', jobId: failed.id, revision: 2, kind: 'stage_progress', payload: { stage: runningStage as never }, createdAt: '2026-08-21T00:00:00.000Z' }));
    expect(screen.getByLabelText('stages')).toHaveTextContent('subtitle:failed');
    act(() => session.applyRemoteSnapshot({ ...failed, revision: 3, status: 'running', stages: [{ ...runningStage, id: 'new_stage' }] }));
    expect(screen.getByLabelText('stages')).toHaveTextContent('subtitle:running');
  });

  it('recovers an initial snapshot failure while retaining local state without submitting tasks', async () => {
    const getJob = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue({ job: job(2, { targetLanguage: 'en' }) });
    const applyAction = vi.fn();
    const runAgentTurn = vi.fn();
    const subscribeJobEvents = vi.fn(() => ({ close: vi.fn() }));
    const view = render(<CreatorSessionProvider initialJob={job(1, { targetLanguage: 'en' })}
      service={{ getJob, subscribeJobEvents, applyAction, runAgentTurn }}><Harness /></CreatorSessionProvider>);
    await waitFor(() => expect(screen.getByLabelText('connection')).toHaveTextContent('reconnecting'));
    fireEvent.click(screen.getByRole('button', { name: 'change-local' }));
    await waitFor(() => expect(screen.getByLabelText('connection')).toHaveTextContent('connected'));
    expect(screen.getByLabelText('language')).toHaveTextContent('ja');
    expect(subscribeJobEvents).toHaveBeenCalledTimes(1);
    expect(applyAction).not.toHaveBeenCalled();
    expect(runAgentTurn).not.toHaveBeenCalled();
    view.unmount();
  });
  it('updates the confirmed job after canceling and resuming a task', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function ControlHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    const runningJob = {
      ...job(2, { targetLanguage: 'en' }),
      status: 'running' as const
    };
    const canceledJob = {
      ...runningJob,
      status: 'canceled' as const,
      revision: 3
    };
    const resumedJob = {
      ...runningJob,
      revision: 4
    };
    const cancelJob = vi.fn(async () => ({
      job: canceledJob,
      stage: undefined as never,
      control: 'canceled' as const
    }));
    const resumeJob = vi.fn(async () => ({
      job: resumedJob,
      stage: undefined as never,
      control: 'resumed' as const
    }));
    render(
      <CreatorSessionProvider
        initialJob={runningJob}
        service={{
          applyAction: vi.fn(),
          cancelJob,
          resumeJob,
          runAgentTurn: vi.fn()
        } as never}
      >
        <ControlHarness />
      </CreatorSessionProvider>
    );

    await act(async () => session!.cancelJob());
    expect(cancelJob).toHaveBeenCalledWith('job_1');
    expect(session!.job).toMatchObject({ status: 'canceled', revision: 3 });

    await act(async () => session!.resumeJob());
    expect(resumeJob).toHaveBeenCalledWith('job_1');
    expect(session!.job).toMatchObject({ status: 'running', revision: 4 });
  });

  it('keeps initial workspace defaults in memory without creating a job', async () => {
    vi.useFakeTimers();
    const ensureJob = vi.fn();
    const applyAction = vi.fn();
    const view = render(
      <CreatorSessionProvider
        initialJob={pendingJob()}
        ensureJob={ensureJob}
        service={{ applyAction, runAgentTurn: vi.fn() } as never}
      >
        <PendingHarness />
      </CreatorSessionProvider>
    );

    expect(screen.getByLabelText('pending-language')).toHaveTextContent('en');
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    view.unmount();
    expect(ensureJob).not.toHaveBeenCalled();
    expect(applyAction).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('creates a pending job once on the first user setting change with the complete state', async () => {
    vi.useFakeTimers();
    const ensureJob = vi.fn(async (state: CreatorJob['state']) => job(0, state));
    const applyAction = vi.fn();
    render(
      <CreatorSessionProvider
        initialJob={pendingJob()}
        ensureJob={ensureJob}
        service={{ applyAction, runAgentTurn: vi.fn() } as never}
      >
        <PendingHarness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'persist-change' }));
    await act(async () => vi.advanceTimersByTimeAsync(350));

    expect(ensureJob).toHaveBeenCalledTimes(1);
    expect(ensureJob).toHaveBeenCalledWith({ targetLanguage: 'ja', dubbing: false, __creatorUserEdited: true });
    expect(applyAction).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('keeps automatic model defaults local when viewing and leaving a completed job', async () => {
    vi.useFakeTimers();
    try {
      let session!: ReturnType<typeof useCreatorSession>;
      function Models() { session = useCreatorSession(); return null; }
      const current = { ...job(4, {}), templateId: 'auto-clip', status: 'completed' as const };
      const applyAction = vi.fn(async () => ({ job: current }));
      const view = render(<CreatorSessionProvider initialJob={current} service={{ applyAction } as never}><Models /></CreatorSessionProvider>);
      act(() => session.updateDraft({ officialModels: { text: 'default' } }, { userEdited: false }));
      expect(session.state.officialModels).toEqual({ text: 'default' });
      await act(() => vi.advanceTimersByTimeAsync(500));
      view.unmount();
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(applyAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves an explicit selection matching a local default without overwriting newer remote settings', async () => {
    let session!: ReturnType<typeof useCreatorSession>;
    const initial = { ...job(1, {}), status: 'completed' as const };
    const remote = { ...initial, revision: 2, state: { voiceCode: 'remote' } };
    const applyAction = vi.fn(async (_id: string, request: { input: { patch: Record<string, unknown> } }) => ({
      job: { ...remote, revision: 3, state: { ...remote.state, ...request.input.patch } }
    }));
    render(<CreatorSessionProvider initialJob={initial} service={{ applyAction } as never}>
      <SessionCaptureHarness onSession={value => { session = value; }} />
    </CreatorSessionProvider>);
    act(() => session.updateDraft({ officialModels: { text: 'default' }, voiceCode: 'local' }, { userEdited: false }));
    act(() => session.applyRemoteSnapshot(remote));
    expect(session.state.voiceCode).toBe('remote');
    expect(session.conflictedFields).toEqual([]);
    act(() => session.updateDraft({ officialModels: { text: 'default' } }));
    await waitFor(() => expect(applyAction).toHaveBeenCalledOnce());
    expect(applyAction.mock.calls[0]![1].input.patch).toEqual({
      officialModels: { text: 'default' }, __creatorUserEdited: true
    });
  });

  it('persists automatic settings on an existing job without marking user input', async () => {
    let session!: ReturnType<typeof useCreatorSession>;
    const applyAction = vi.fn(async (_id: string, request: { input: { patch: Record<string, unknown> } }) => ({
      job: job(1, { ...request.input.patch })
    }));
    function AutoSettings() { session = useCreatorSession(); return null; }
    render(<CreatorSessionProvider initialJob={job(0, {})} service={{ applyAction } as never}><AutoSettings /></CreatorSessionProvider>);

    await act(async () => {
      session.updateDraft({ candidateCount: 1 }, { userEdited: false });
      await session.flush();
    });

    expect(applyAction).toHaveBeenCalledWith('job_1', expect.objectContaining({
      action: 'update-settings',
      input: expect.objectContaining({ patch: { candidateCount: 1 } })
    }));
    expect(session.state.__creatorUserEdited).toBeUndefined();
  });

  it('creates a pending job before sending the first Agent message', async () => {
    const ensureJob = vi.fn(async (state: CreatorJob['state']) => job(0, state));
    const startAgentTurn = vi.fn(async () => ({ turn: undefined as never }));
    render(
      <CreatorSessionProvider
        initialJob={pendingJob()}
        ensureJob={ensureJob}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: startAgentTurn,
          startAgentTurn
        } as never}
      >
        <PendingHarness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'pending-agent' }));
    await waitFor(() => expect(startAgentTurn).toHaveBeenCalledTimes(1));
    expect(ensureJob).toHaveBeenCalledTimes(1);
    expect(ensureJob).toHaveBeenCalledWith({ targetLanguage: 'en', dubbing: false, __creatorUserEdited: true });
    expect(startAgentTurn).toHaveBeenCalledWith('job_1', expect.objectContaining({
      message: 'start from agent'
    }));
  });

  it('shares one creation request between a draft flush and an Agent turn', async () => {
    let resolveCreation!: (created: CreatorJob) => void;
    const ensureJob = vi.fn(() => new Promise<CreatorJob>(resolve => {
      resolveCreation = resolve;
    }));
    const startAgentTurn = vi.fn(async () => ({ turn: undefined as never }));
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function ConcurrentHarness() {
      session = useCreatorSession();
      return null;
    }
    render(
      <CreatorSessionProvider
        initialJob={pendingJob({ targetLanguage: 'en' })}
        ensureJob={ensureJob}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: startAgentTurn,
          startAgentTurn
        } as never}
      >
        <ConcurrentHarness />
      </CreatorSessionProvider>
    );

    act(() => session!.updateDraft({ targetLanguage: 'ja' }));
    let flushPromise!: Promise<void>;
    let agentPromise!: Promise<void>;
    act(() => {
      flushPromise = session!.flush();
      agentPromise = session!.runAgentTurn('continue');
    });
    expect(ensureJob).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreation(job(0, { targetLanguage: 'ja' }));
      await Promise.all([flushPromise, agentPromise]);
    });
    expect(ensureJob).toHaveBeenCalledTimes(1);
    expect(startAgentTurn).toHaveBeenCalledWith('job_1', expect.any(Object));
  });

  it('flushes edits made during pending creation before starting a stage', async () => {
    let resolveCreation!: (created: CreatorJob) => void;
    let creationState: CreatorJob['state'] = {};
    const ensureJob = vi.fn((state: CreatorJob['state']) => {
      creationState = { ...state };
      return new Promise<CreatorJob>(resolve => {
        resolveCreation = resolve;
      });
    });
    const applyAction = vi.fn(async (
      _jobId: string,
      request: { action: string; expectedRevision: number; input: Record<string, any> }
    ) => {
      const nextState = request.action === 'update-settings'
        ? { ...creationState, ...request.input.patch }
        : creationState;
      const revision = request.action === 'update-settings' ? 1 : 2;
      if (request.action === 'update-settings') creationState = nextState;
      return {
        job: job(revision, nextState),
        receipt: {
          actor: 'user' as const,
          action: request.action,
          summary: request.action,
          affectedArtifacts: [],
          newRevision: revision,
          createdAt: '2026-08-30T00:00:01.000Z'
        }
      };
    });
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function ActionHarness() {
      session = useCreatorSession();
      return null;
    }
    render(
      <CreatorSessionProvider
        initialJob={pendingJob({
          sourceType: 'url',
          sourceUrl: '',
          currentStep: 0,
          furthestStep: 0
        })}
        ensureJob={ensureJob}
        service={{ applyAction, runAgentTurn: vi.fn() } as never}
      >
        <ActionHarness />
      </CreatorSessionProvider>
    );

    act(() => session!.updateDraft({ ttsProvider: 'aliyun' }));
    let initialFlush!: Promise<void>;
    act(() => {
      initialFlush = session!.flush();
    });
    expect(ensureJob).toHaveBeenCalledWith(expect.objectContaining({
      sourceUrl: '',
      ttsProvider: 'aliyun'
    }));

    act(() => session!.updateDraft({
      sourceUrl: 'https://www.youtube.com/watch?v=C4gJinSiuG4',
      currentStep: 3,
      furthestStep: 3
    }));
    let stageWork!: Promise<CreatorJob>;
    act(() => {
      stageWork = session!.applyAction({
        action: 'run-stage',
        input: { stageId: 'subtitle', workflow: true }
      });
    });

    await act(async () => {
      resolveCreation(job(0, creationState));
      await Promise.all([initialFlush, stageWork]);
    });

    expect(applyAction).toHaveBeenNthCalledWith(1, 'job_1', expect.objectContaining({
      action: 'update-settings',
      expectedRevision: 0,
      input: expect.objectContaining({
        patch: {
          sourceUrl: 'https://www.youtube.com/watch?v=C4gJinSiuG4',
          currentStep: 3,
          furthestStep: 3
        }
      })
    }));
    expect(applyAction).toHaveBeenNthCalledWith(2, 'job_1', expect.objectContaining({
      action: 'run-stage',
      expectedRevision: 1,
      input: { stageId: 'subtitle', workflow: true }
    }));
  });

  it('updates shared draft immediately without creating an agent turn', async () => {
    vi.useFakeTimers();
    const applyAction = vi.fn(async () => ({
      job: job(1, { targetLanguage: 'ja', dubbing: false }),
      receipt: {
        actor: 'user' as const,
        action: 'update-settings',
        summary: 'updated',
        affectedArtifacts: [],
        newRevision: 1,
        createdAt: '2026-08-20T00:00:01.000Z'
      }
    }));
    const runAgentTurn = vi.fn();
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{ applyAction, runAgentTurn } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'change' }));
    expect(screen.getByLabelText('language')).toHaveTextContent('ja');
    expect(applyAction).not.toHaveBeenCalled();
    expect(runAgentTurn).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTimeAsync(350));
    expect(applyAction).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('flushes a pending draft when leaving before the debounce expires', async () => {
    const applyAction = vi.fn(async () => ({
      job: job(1, { targetLanguage: 'ja', dubbing: false }),
      receipt: {
        actor: 'user' as const,
        action: 'update-settings' as const,
        summary: 'updated',
        affectedArtifacts: [],
        newRevision: 1,
        createdAt: '2026-08-20T00:00:01.000Z'
      }
    }));
    const view = render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{ applyAction, runAgentTurn: vi.fn() } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'change' }));
    expect(applyAction).not.toHaveBeenCalled();
    view.unmount();

    await waitFor(() => expect(applyAction).toHaveBeenCalledWith(
      'job_1',
      expect.objectContaining({
        action: 'update-settings',
        input: expect.objectContaining({
          patch: { targetLanguage: 'ja', __creatorUserEdited: true }
        })
      })
    ));
  });

  it('preserves dirty fields when a newer confirmed snapshot arrives', () => {
    let applySnapshot: ((next: CreatorJob) => void) | undefined;
    function SnapshotHarness() {
      const session = useCreatorSession();
      applySnapshot = session.applyRemoteSnapshot;
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{} as never}
      >
        <SnapshotHarness />
      </CreatorSessionProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'change' }));
    act(() => applySnapshot!(job(1, { targetLanguage: 'fr', dubbing: true })));

    expect(screen.getByLabelText('language')).toHaveTextContent('ja');
    expect(screen.getByLabelText('dubbing')).toHaveTextContent('true');
    expect(screen.getByLabelText('conflicts')).toHaveTextContent('targetLanguage');
  });

  it('clears a stale request error when a newer Runtime snapshot arrives', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function SnapshotHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    const failure = Object.assign(new Error('missing config'), {
      code: 'creator_llm_config_missing'
    });
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{
          applyAction: vi.fn(async () => { throw failure; }),
          runAgentTurn: vi.fn()
        } as never}
      >
        <SnapshotHarness />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } })
        .catch(() => undefined);
    });
    expect(screen.getByLabelText('error')).toHaveTextContent('creator_llm_config_missing');

    act(() => session!.applyRemoteSnapshot(job(1, { targetLanguage: 'en', dubbing: false })));
    expect(screen.getByLabelText('error')).toBeEmptyDOMElement();
  });

  it('does not restore a stale revision conflict after a newer Runtime snapshot arrives', async () => {
    let rejectUpdate!: (cause: unknown) => void;
    const applyAction = vi.fn(() => new Promise<never>((_resolve, reject) => {
      rejectUpdate = reject;
    }));
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function SnapshotHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{ applyAction, runAgentTurn: vi.fn() } as never}
      >
        <SnapshotHarness />
      </CreatorSessionProvider>
    );

    act(() => session!.updateDraft({ targetLanguage: 'ja' }));
    let flushWork!: Promise<void>;
    act(() => {
      flushWork = session!.flush();
    });
    expect(applyAction).toHaveBeenCalledWith(
      'job_1',
      expect.objectContaining({ action: 'update-settings', expectedRevision: 0 })
    );

    act(() => session!.applyRemoteSnapshot(job(1, { targetLanguage: 'ja', dubbing: false })));
    await act(async () => {
      rejectUpdate(Object.assign(new Error('revision conflict'), {
        code: 'creator_revision_conflict'
      }));
      await flushWork.catch(() => undefined);
    });

    expect(screen.getByLabelText('error')).toBeEmptyDOMElement();
  });

  it('does not restore a stale flush conflict from the Agent turn catch', async () => {
    let rejectUpdate!: (cause: unknown) => void;
    const applyAction = vi.fn(() => new Promise<never>((_resolve, reject) => {
      rejectUpdate = reject;
    }));
    const startAgentTurn = vi.fn();
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function SnapshotHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{
          applyAction,
          runAgentTurn: startAgentTurn,
          startAgentTurn
        } as never}
      >
        <SnapshotHarness />
      </CreatorSessionProvider>
    );

    act(() => session!.updateDraft({ targetLanguage: 'ja' }));
    let agentWork!: Promise<void>;
    act(() => {
      agentWork = session!.runAgentTurn('开始执行');
    });
    expect(applyAction).toHaveBeenCalledWith(
      'job_1',
      expect.objectContaining({ action: 'update-settings', expectedRevision: 0 })
    );

    act(() => session!.applyRemoteSnapshot(job(1, { targetLanguage: 'ja', dubbing: false })));
    await act(async () => {
      rejectUpdate(Object.assign(new Error('revision conflict'), {
        code: 'creator_revision_conflict'
      }));
      await agentWork.catch(() => undefined);
    });

    expect(startAgentTurn).not.toHaveBeenCalled();
    expect(screen.getByLabelText('error')).toBeEmptyDOMElement();
  });

  it('keeps a current revision conflict visible when no newer snapshot exists', async () => {
    const failure = Object.assign(new Error('revision conflict'), {
      code: 'creator_revision_conflict'
    });
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function SnapshotHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{
          applyAction: vi.fn(async () => { throw failure; }),
          runAgentTurn: vi.fn()
        } as never}
      >
        <SnapshotHarness />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } })
        .catch(() => undefined);
    });

    expect(screen.getByLabelText('error')).toHaveTextContent('creator_revision_conflict');
  });

  it('uses the revision returned by a draft flush for the next action', async () => {
    const revisions: number[] = [];
    const applyAction = vi.fn(async (_jobId: string, request: { action: string; expectedRevision: number }) => {
      revisions.push(request.expectedRevision);
      const revision = request.action === 'update-settings' ? 1 : 2;
      return {
        job: job(revision, { targetLanguage: 'ja', dubbing: false }),
        receipt: {
          actor: 'user' as const,
          action: request.action,
          summary: 'updated',
          affectedArtifacts: [],
          newRevision: revision,
          createdAt: '2026-08-20T00:00:01.000Z'
        }
      };
    });
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function ActionHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: false })}
        service={{ applyAction, runAgentTurn: vi.fn() } as never}
      >
        <ActionHarness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'change' }));
    await act(async () => {
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } });
    });

    expect(revisions).toEqual([0, 1]);
    expect(screen.getByLabelText('error')).toBeEmptyDOMElement();
  });

  it('serializes draft flushes that occur during preflight or while an action request is in flight', async () => {
    const calls: Array<{ action: string; expectedRevision: number }> = [];
    let currentRevision = 0;
    let releaseAction!: () => void;
    const actionGate = new Promise<void>(resolve => { releaseAction = resolve; });
    let session: ReturnType<typeof useCreatorSession> | undefined;

    const preflight = vi.fn(async () => {
      // Simulate async voice resolution updating draft during preflight and flushing immediately
      session!.updateDraft({ voiceName: 'Alloy' }, { semantic: true });
      await new Promise(resolve => setTimeout(resolve, 10));
      return { canStart: true, stageId: 'tts', blocked: [], warnings: [] };
    });

    const applyAction = vi.fn(async (_jobId: string, request: { action: string; expectedRevision: number }) => {
      calls.push({ action: request.action, expectedRevision: request.expectedRevision });
      if (request.expectedRevision !== currentRevision) {
        const conflict = Object.assign(new Error('Revision conflict'), { code: 'creator_revision_conflict', status: 409 });
        throw conflict;
      }
      if (request.action === 'run-stage') {
        // Simulate another semantic draft update firing while run-stage is over the network
        session!.updateDraft({ subtitlePosition: 'bottom' }, { semantic: true });
        await new Promise(resolve => setTimeout(resolve, 10));
        releaseAction();
        await actionGate;
      }
      currentRevision += 1;
      return {
        job: job(currentRevision, { targetLanguage: 'en', dubbing: true, voiceName: 'Alloy' }),
        receipt: {
          actor: 'user' as const,
          action: request.action,
          summary: 'updated',
          affectedArtifacts: [],
          newRevision: currentRevision,
          createdAt: '2026-08-20T00:00:01.000Z'
        }
      };
    });

    function ActionHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en', dubbing: true })}
        service={{ applyAction, preflight, runAgentTurn: vi.fn() } as never}
      >
        <ActionHarness />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'tts' } });
      await session!.flush();
    });

    expect(calls).toEqual([
      { action: 'update-settings', expectedRevision: 0 },
      { action: 'run-stage', expectedRevision: 1 },
      { action: 'update-settings', expectedRevision: 2 }
    ]);
    expect(screen.getByLabelText('error')).toBeEmptyDOMElement();
  });

  it('uses the uploaded source revision when starting the next action', async () => {
    const applyAction = vi.fn(async (_jobId: string, request: { expectedRevision: number }) => ({
      job: job(3, { sourceType: 'file', targetLanguage: 'en' }),
      receipt: {
        actor: 'user' as const,
        action: 'run-stage',
        summary: 'started',
        affectedArtifacts: [],
        newRevision: 3,
        createdAt: '2026-08-20T00:00:03.000Z'
      }
    }));
    const uploadSourceVideo = vi.fn(async (
      _jobId: string,
      request: { expectedRevision: number }
    ) => ({
      job: job(2, { sourceType: 'file', targetLanguage: 'en' }),
      artifact: {
        id: 'source_1',
        jobId: 'job_1',
        kind: 'source_video',
        version: 1,
        status: 'completed' as const,
        path: '/tmp/source.webm',
        scopeKey: null,
        inputFingerprint: null,
        sha256: null,
        sourceArtifactIds: [],
        metadata: { source: 'local-upload' },
        createdAt: '2026-08-20T00:00:02.000Z'
      },
      deduplicated: false
    }));
    let session: ReturnType<typeof useCreatorSession> | undefined;
    function UploadHarness() {
      session = useCreatorSession();
      return <Harness />;
    }
    render(
      <CreatorSessionProvider
        initialJob={job(1, { sourceType: 'file', targetLanguage: 'en' })}
        service={{ applyAction, uploadSourceVideo, runAgentTurn: vi.fn() } as never}
      >
        <UploadHarness />
      </CreatorSessionProvider>
    );

    const file = new File(['video'], 'sample.webm', { type: 'video/webm' });
    await act(async () => {
      await session!.uploadSourceVideo(file);
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } });
    });

    expect(uploadSourceVideo).toHaveBeenCalledWith(
      'job_1',
      expect.objectContaining({ file, expectedRevision: 1 })
    );
    expect(applyAction).toHaveBeenCalledWith(
      'job_1',
      expect.objectContaining({ expectedRevision: 2 })
    );
  });

  it('applies live stage events immediately and reloads only the affected state surface', async () => {
    let emit!: (event: CreatorEventEnvelope) => void;
    const getJob = vi.fn(async () => ({ job: job(0, {}) }));
    const getAgentTimeline = vi.fn(async () => timeline({ status: 'running', content: '' }));
    const subscribeJobEvents = vi.fn((
      _jobId: string,
      onEvent: (event: CreatorEventEnvelope) => void
    ) => {
      emit = onEvent;
      return { close: vi.fn() };
    });
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: vi.fn(),
          getJob,
          getAgentTimeline,
          subscribeJobEvents
        } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    await waitFor(() => expect(subscribeJobEvents).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getAgentTimeline.mock.calls.length).toBeGreaterThanOrEqual(1));
    const initialTimelineLoads = getAgentTimeline.mock.calls.length;
    act(() => emit({
      id: 'stage:1',
      jobId: 'job_1',
      revision: 0,
      kind: 'stage_progress',
      payload: {
        stage: {
          id: 'stage_1',
          jobId: 'job_1',
          stageId: 'render-horizontal',
          executor: 'krillinai',
          status: 'running',
          dispatchStatus: 'claimed',
          claimOwner: 'scheduler_1',
          claimExpiresAt: null,
          attempt: 1,
          idempotencyKey: 'stage_1',
          scopeKey: null,
          inputFingerprint: null,
          progress: { percent: 35 },
          errorCode: null,
          errorMessage: null,
          startedAt: '2026-08-21T00:00:02.000Z',
          finishedAt: null
        }
      },
      createdAt: '2026-08-21T00:00:02.000Z'
    }));

    expect(screen.getByLabelText('stages')).toHaveTextContent('render-horizontal:running');
    expect(getJob).toHaveBeenCalledTimes(1);
    expect(getAgentTimeline).toHaveBeenCalledTimes(initialTimelineLoads);

    act(() => emit({
      id: 'agent:2',
      jobId: 'job_1',
      revision: 0,
      kind: 'agent_item_changed',
      payload: {},
      createdAt: '2026-08-21T00:00:03.000Z'
    }));
    await waitFor(() => expect(getAgentTimeline).toHaveBeenCalledTimes(initialTimelineLoads + 1));
    expect(getJob).toHaveBeenCalledTimes(1);

    act(() => emit({
      id: 'snapshot:1',
      jobId: 'job_1',
      revision: 1,
      kind: 'snapshot_changed',
      payload: { revision: 1 },
      createdAt: '2026-08-21T00:00:04.000Z'
    }));
    await waitFor(() => expect(getJob).toHaveBeenCalledTimes(2));
  });

  it('reconciles a completed Agent turn after the event stream reconnects', async () => {
    let disconnect!: () => void;
    let turnStatus: 'running' | 'completed' = 'running';
    const getAgentTimeline = vi.fn(async () => timeline({
      status: turnStatus,
      content: turnStatus === 'running' ? '正在合成' : '横屏视频已合成完成'
    }));
    const subscribeJobEvents = vi.fn((
      _jobId: string,
      _onEvent: (event: CreatorEventEnvelope) => void,
      onDisconnect: () => void
    ) => {
      disconnect = onDisconnect;
      return { close: vi.fn() };
    });
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: vi.fn(),
          getJob: vi.fn(async () => ({ job: job(0, {}) })),
          getAgentTimeline,
          subscribeJobEvents
        } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    await waitFor(() => expect(screen.getByLabelText('busy')).toHaveTextContent('true'));
    turnStatus = 'completed';
    act(() => disconnect());

    await waitFor(
      () => expect(screen.getByLabelText('busy')).toHaveTextContent('false'),
      { timeout: 1_500 }
    );
    expect(screen.getByLabelText('turns')).toHaveTextContent('横屏视频已合成完成');
    expect(subscribeJobEvents.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('does not add an optimistic local turn before the Runtime timeline confirms it', async () => {
    let resolveStart!: (value: { turn: never }) => void;
    const startAgentTurn = vi.fn(() => new Promise<{ turn: never }>(resolve => {
      resolveStart = resolve;
    }));
    const getAgentTimeline = vi.fn(async () => ({
      session: null,
      turns: [],
      items: [],
      approvals: [],
      lastEventSequence: 0
    }));
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: startAgentTurn,
          startAgentTurn,
          getAgentTimeline
        } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'run-agent' }));
    await waitFor(() => expect(startAgentTurn).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('turns')).toBeEmptyDOMElement();

    await act(async () => resolveStart({ turn: undefined as never }));
    expect(screen.getByLabelText('turns')).toBeEmptyDOMElement();
  });

  it('restores the complete Agent timeline again after a page refresh', async () => {
    const getAgentTimeline = vi.fn(async () => timeline({ status: 'completed', content: '服务端历史消息' }));
    const service = {
      applyAction: vi.fn(),
      runAgentTurn: vi.fn(),
      getAgentTimeline
    };
    const first = render(
      <CreatorSessionProvider initialJob={job(0, {})} service={service as never}>
        <Harness />
      </CreatorSessionProvider>
    );
    expect(await screen.findByLabelText('turns')).toHaveTextContent('服务端历史消息');
    first.unmount();

    render(
      <CreatorSessionProvider initialJob={job(0, {})} service={service as never}>
        <Harness />
      </CreatorSessionProvider>
    );
    expect(await screen.findByLabelText('turns')).toHaveTextContent('服务端历史消息');
    await waitFor(() => expect(getAgentTimeline).toHaveBeenCalledTimes(2));
  });

  it('steers the active Turn instead of starting another Turn when Agent is busy', async () => {
    const runAgentTurn = vi.fn();
    const steerAgentTurn = vi.fn(async () => ({ turn: {} }));
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn,
          steerAgentTurn,
          getAgentTimeline: vi.fn(async () => timeline({ status: 'running', content: '处理中' }))
        } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    await waitFor(() => expect(screen.getByLabelText('busy')).toHaveTextContent('true'));
    fireEvent.click(screen.getByRole('button', { name: 'send-agent' }));
    await waitFor(() => expect(steerAgentTurn).toHaveBeenCalledWith(
      'job_1',
      expect.objectContaining({ message: '补充要求', clientMessageId: expect.any(String) })
    ));
    expect(runAgentTurn).not.toHaveBeenCalled();
  });

  it('forwards the approval decision with the matching process generation', async () => {
    const respondAgentApproval = vi.fn(async () => ({ approval: {} }));
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: vi.fn(),
          respondAgentApproval,
          getAgentTimeline: vi.fn(async () => timeline({ status: 'waiting_approval', content: '等待审批' }))
        } as never}
      >
        <Harness />
      </CreatorSessionProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'approve' }));
    await waitFor(() => expect(respondAgentApproval).toHaveBeenCalledWith(
      'job_1',
      'approval_1',
      { decision: 'approved', processGeneration: 7 }
    ));
  });

  it('keeps an authoritative server issue without reporting it a second time', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const authoritative = creatorIssue();
    const failure = Object.assign(new Error('provider raw detail'), { issue: authoritative });
    const reportClientIssue = vi.fn();
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(async () => { throw failure; }),
          runAgentTurn: vi.fn(),
          reportClientIssue
        } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } })
        .catch(() => undefined);
    });

    expect(reportClientIssue).not.toHaveBeenCalled();
    expect(session!.issues).toEqual([authoritative]);
  });

  it('reports artifact JSON parsing failures and replaces a focused local issue with its authoritative id', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    let finishReport!: (value: { clientIssueId: string; issue: OpenCreatorIssue }) => void;
    const reportClientIssue = vi.fn((
      _jobId: string,
      _request: { clientIssueId: string }
    ) => new Promise<{ clientIssueId: string; issue: OpenCreatorIssue }>(resolve => {
      finishReport = resolve;
    }));
    const openArtifact = vi.fn(async () => new Response('{invalid-json', {
      status: 200,
      headers: { 'content-type': 'application/json' }
    }));
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{ applyAction: vi.fn(), runAgentTurn: vi.fn(), openArtifact, reportClientIssue } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.openArtifactJson('artifact_1').catch(() => undefined);
    });
    await waitFor(() => expect(reportClientIssue).toHaveBeenCalledTimes(1));
    expect(openArtifact).toHaveBeenCalledWith('job_1', 'artifact_1');
    expect(session!.issues).toHaveLength(1);
    expect(session!.issues[0]).toMatchObject({
      source: 'client',
      operation: 'creator.read-artifact-json',
      status: 'open'
    });

    const localIssue = session!.issues[0]!;
    act(() => session!.focusIssue(localIssue));
    expect(session!.focusedIssue?.id).toBe(localIssue.id);
    const request = reportClientIssue.mock.calls[0]![1];
    const authoritative = creatorIssue({
      id: 'issue_authoritative',
      diagnosticId: 'OC-AUTH0001',
      fingerprint: localIssue.fingerprint,
      operation: 'creator.read-artifact-json'
    });
    await act(async () => {
      finishReport({ clientIssueId: request.clientIssueId, issue: authoritative });
      await Promise.resolve();
    });

    await waitFor(() => expect(session!.issues.map(issue => issue.id)).toEqual(['issue_authoritative']));
    expect(session!.focusedIssue?.id).toBe('issue_authoritative');
  });

  it('does not double-report an artifact transport rejection as a parsing failure', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const reportClientIssue = vi.fn(() => new Promise(() => undefined));
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: vi.fn(),
          openArtifact: vi.fn(async () => { throw new Error('transport unavailable'); }),
          reportClientIssue
        } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.openArtifactJson('artifact_1').catch(() => undefined);
    });

    expect(reportClientIssue).toHaveBeenCalledTimes(1);
    expect(reportClientIssue).toHaveBeenCalledWith('job_1', expect.objectContaining({
      operation: 'creator.open-artifact'
    }));
    expect(session!.issues).toHaveLength(1);
  });

  it('keeps pre-job failures on the creator launch surface and does not report them as job issues', () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const onPreJobFailure = vi.fn();
    const reportClientIssue = vi.fn();
    render(
      <CreatorSessionProvider
        initialJob={pendingJob()}
        onPreJobFailure={onPreJobFailure}
        service={{ applyAction: vi.fn(), runAgentTurn: vi.fn(), reportClientIssue } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    act(() => {
      session!.captureCreatorFailure('creator.launch', new Error('launch failed'), '创建任务失败。');
    });

    expect(onPreJobFailure).toHaveBeenCalledWith(
      'creator.launch',
      expect.any(Error),
      '创建任务失败。'
    );
    expect(reportClientIssue).not.toHaveBeenCalled();
    expect(session!.issues).toEqual([]);
  });

  it('merges repeated local failures into one issue occurrence', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{ applyAction: vi.fn(), runAgentTurn: vi.fn() } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    act(() => {
      session!.captureCreatorFailure('creator.client-operation', new Error('first'));
      session!.captureCreatorFailure('creator.client-operation', new Error('second'));
      session!.captureCreatorFailure('creator.client-operation', new Error('third'));
    });

    await waitFor(() => expect(session!.issues).toHaveLength(1));
    expect(session!.issues[0]!.occurrenceCount).toBe(3);
  });

  it.each(['subtitle', 'prepare-source-video'])('waits for daemon state after retrying %s and preserves the input version', async stageId => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const openIssue = creatorIssue({
      stageId,
      stageRunId: 'failed-stage',
      repairActions: [{
        kind: 'retry-operation',
        operationId: 'creator.retry-stage',
        requiresConfirmation: false,
        risk: 'normal'
      }]
    });
    const initialJob = { ...job(0, {}), issues: [openIssue], stages:
      [{ id: 'failed-stage', jobId: 'job_1', stageId, executor: stageId === 'subtitle' ? 'krillin' : 'download', status: 'failed',
        dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
        idempotencyKey: null, scopeKey: null, inputFingerprint: null,
        progress: (stageId === 'subtitle' ? {} : { inputResultVersion: 1 }) as CreatorStageRun['progress'],
        errorCode: 'network_unavailable', errorMessage: 'Download failed', startedAt: null, finishedAt: null
      } satisfies CreatorJob['stages'][number]] };
    const applyAction = vi.fn(async () => ({ job: initialJob }));
    const startAgentTurn = vi.fn(async () => ({ turn: undefined as never }));
    render(
      <CreatorSessionProvider
        initialJob={initialJob}
        service={{ applyAction, runAgentTurn: startAgentTurn, startAgentTurn } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    await act(async () => session!.repairIssue(openIssue));
    expect(applyAction).toHaveBeenCalledWith('job_1', expect.objectContaining({
      action: 'run-stage',
      input: { stageId, ...(stageId === 'subtitle' ? { resumedFromStageRunId: 'failed-stage' } : { inputResultVersion: 1 }) },
      repairIssueId: openIssue.id
    }));
    expect(session!.issues[0]!.status).toBe('open');

    act(() => session!.focusIssue(openIssue));
    await act(async () => session!.runAgentTurn('为什么失败？'));
    expect(startAgentTurn).toHaveBeenCalledWith('job_1', expect.objectContaining({
      message: '为什么失败？',
      focusedIssueId: openIssue.id
    }));
  });

  it('reports automatic settings persistence failures through the session issue path', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const reportClientIssue = vi.fn(() => new Promise(() => undefined));
    render(
      <CreatorSessionProvider
        initialJob={job(0, { targetLanguage: 'en' })}
        service={{
          applyAction: vi.fn(async () => { throw new Error('database unavailable'); }),
          runAgentTurn: vi.fn(),
          reportClientIssue
        } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    act(() => session!.updateDraft({ targetLanguage: 'ja' }));
    await act(async () => session!.flush().catch(() => undefined));

    expect(reportClientIssue).toHaveBeenCalledWith('job_1', expect.objectContaining({
      operation: 'creator.update-settings'
    }));
    expect(session!.issues).toHaveLength(1);
  });

  it('captures a blocked preflight only once across the nested action boundary', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const reportClientIssue = vi.fn(() => new Promise(() => undefined));
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{
          applyAction: vi.fn(),
          runAgentTurn: vi.fn(),
          reportClientIssue,
          preflight: vi.fn(async () => ({
            templateId: 'video-translation',
            templateVersion: 1,
            stageId: 'subtitle',
            executionMode: 'remote',
            canStart: false,
            ready: [],
            warning: [],
            blocked: [{
              id: 'llm',
              title: '服务未配置',
              message: '请先配置服务。',
              executionMode: 'remote'
            }],
            checkedAt: '2026-09-22T00:00:00.000Z'
          }))
        } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    await act(async () => {
      await session!.applyAction({ action: 'run-stage', input: { stageId: 'subtitle' } })
        .catch(() => undefined);
    });

    expect(reportClientIssue).toHaveBeenCalledTimes(1);
    expect(reportClientIssue).toHaveBeenCalledWith('job_1', expect.objectContaining({
      operation: 'creator.preflight',
      source: 'preflight'
    }));
    expect(session!.issues).toHaveLength(1);
    expect(session!.issues[0]).toMatchObject({ code: 'creator_llm_config_missing',
      category: 'configuration', publicFacts: { kind: 'configuration', upstreamMessage: '请先配置服务。' } });
  });

  it('uses the current display language and original evidence when asking about a local issue', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    const raw = '后台原文：本地模型准备失败';
    const startAgentTurn = vi.fn(async (_jobId: string, _request: { message: string; focusedIssueId?: string }) => ({ turn: undefined as never }));
    render(<LanguageProvider initialPreference="zh-CN"><LanguageSwitchControls /><CreatorSessionProvider initialJob={job(0, {})}
      service={{ applyAction: vi.fn(), runAgentTurn: startAgentTurn, startAgentTurn } as never}>
      <SessionCaptureHarness onSession={value => { session = value; }} />
    </CreatorSessionProvider></LanguageProvider>);
    act(() => session!.captureCreatorFailure('creator.prepare', new Error(raw), raw));
    await waitFor(() => expect(session!.issues).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'sv-SE' }));
    expect(startAgentTurn).not.toHaveBeenCalled();
    await act(async () => session!.runAgentTurn('用户问题保持原文'));
    expect(startAgentTurn).toHaveBeenCalledOnce();
    const request = startAgentTurn.mock.calls[0]![1];
    expect(request.message).toContain('用户问题保持原文');
    expect(request.message).toContain('Relaterat fel: ');
    expect(request.message).toContain('Felkod: CLIENT_OPERATION_FAILED');
    expect(request.message).toContain(raw);
    expect(request.focusedIssueId).toBeUndefined();
  });

  it('reconciles a focused local issue from a daemon snapshot without reporting another occurrence', async () => {
    let session: ReturnType<typeof useCreatorSession> | undefined;
    render(
      <CreatorSessionProvider
        initialJob={job(0, {})}
        service={{ applyAction: vi.fn(), runAgentTurn: vi.fn() } as never}
      >
        <SessionCaptureHarness onSession={value => { session = value; }} />
      </CreatorSessionProvider>
    );

    act(() => {
      session!.captureCreatorFailure('creator.offline-operation', new Error('offline'));
    });
    await waitFor(() => expect(session!.issues).toHaveLength(1));
    const localIssue = session!.issues[0]!;
    act(() => session!.focusIssue(localIssue));
    const authoritative = creatorIssue({
      id: 'issue_from_snapshot',
      diagnosticId: 'OC-SNAPSHOT',
      operation: localIssue.operation,
      fingerprint: localIssue.fingerprint
    });

    act(() => session!.applyRemoteSnapshot({
      ...job(1, {}),
      issues: [authoritative]
    }));

    expect(session!.issues).toEqual([authoritative]);
    expect(session!.focusedIssue?.id).toBe(authoritative.id);
  });
});

function SessionCaptureHarness(props: {
  onSession(value: ReturnType<typeof useCreatorSession>): void;
}) {
  const session = useCreatorSession();
  props.onSession(session);
  return null;
}

function creatorIssue(overrides: Partial<OpenCreatorIssue> = {}): OpenCreatorIssue {
  return {
    id: 'issue_1',
    diagnosticId: 'OC-ISSUE001',
    code: 'creator_stage_failed',
    scope: { kind: 'creator-job', jobId: 'job_1' },
    source: 'stage',
    category: 'execution',
    severity: 'error',
    status: 'open',
    operation: 'creator.retry-stage',
    summaryKey: 'issue.execution',
    summaryParams: {},
    fallbackMessage: '任务执行失败，请查看诊断。',
    retryable: true,
    repairActions: [{ kind: 'focus-agent' }],
    fingerprint: 'creator-stage-failed',
    occurrenceCount: 1,
    occurredAt: '2026-09-22T00:00:00.000Z',
    lastOccurredAt: '2026-09-22T00:00:00.000Z',
    ...overrides
  };
}

function timeline(turn: { status: 'completed' | 'running' | 'waiting_approval'; content: string }) {
  return {
    session: {
      id: 'session_1',
      jobId: 'job_1',
      threadId: 'thread_1',
      runtimeThreadId: 'runtime_thread_1',
      status: 'active' as const,
      hostGeneration: 7,
      createdAt: '2026-08-21T00:00:00.000Z',
      updatedAt: '2026-08-21T00:00:01.000Z',
      interruptedAt: null,
      closedAt: null
    },
    turns: [{
      id: 'turn_1',
      jobId: 'job_1',
      sessionId: 'session_1',
      role: 'assistant' as const,
      content: turn.content,
      status: turn.status,
      audit: [],
      createdAt: '2026-08-21T00:00:01.000Z'
    }],
    items: [],
    approvals: [],
    lastEventSequence: 1
  };
}
