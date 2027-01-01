import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCreatorTelemetryOutbox } from '../../src/telemetry/outbox.js';
import {
  createCreatorTelemetryEvent,
  sanitizeCreatorTelemetryEvent,
  type CreatorTelemetryAccountSnapshot,
  type CreatorTelemetryEvent
} from '../../src/telemetry/events.js';
import { createCreatorTelemetrySink, creatorStageTelemetryOutcome } from '../../src/telemetry/creator.js';
import type { CreatorJob, CreatorStageRun } from '@opencreator/protocol';
import { registerTelemetryRoutes } from '../../src/telemetry/routes.js';
import { openRuntimeDatabase } from '../../src/storage/database.js';
import { createCreatorRepository } from '../../src/creator/repository.js';
import { createCreatorService } from '../../src/creator/service.js';
import { createCreatorIssueService } from '../../src/creator/issues.js';
import { createCreatorStageRunner } from '../../src/creator/stage-runner.js';
import { CreatorExecutorError } from '../../src/creator/executor.js';
import { attachFailureDiagnostic, failureDiagnosticFromError, processFailureDiagnostic } from '../../src/telemetry/diagnostic.js';
import { KrillinCliError } from '../../src/creator/krillin/cli-runner.js';
import { createDefaultCreatorTemplateRegistry } from '../../src/creator/templates/registry.js';
import type { OpenCreatorIssue, PublicErrorFacts } from '@opencreator/protocol';

let tempDir = '';
afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = '';
});

const account: CreatorTelemetryAccountSnapshot = {
  authState: 'signed_in',
  rechargeState: 'pending',
  accountStateObservedAt: '2026-10-26T00:00:00.000Z'
};

function event(eventId = '9d9dd73e-b27f-4f0f-a5ef-0f5763d04c1a'): CreatorTelemetryEvent {
  return {
    event_id: eventId,
    event_type: 'task_finished',
    occurred_at: '2026-10-26T00:00:01.000Z',
    task_id: 'creator_job_1',
    attempt_id: 'creator_stage_run_1',
    feature: 'smart-dubbing',
    outcome: 'failed',
    auth_state: 'signed_in',
    recharge_state: 'unknown',
    account_state_observed_at: '2026-10-26T00:00:00.000Z',
    failure: { error_code: 'creator_stage_failed' }
  };
}

describe('creator telemetry outbox', () => {
  it('keeps task start and failure events while a trace batch is being written', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-task-trace-busy-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    const write = outbox.enqueueTrace;
    let release = () => {};
    const busy = new Promise<void>(resolve => { release = resolve; });
    const enqueue = vi.spyOn(outbox, 'enqueueTrace').mockImplementationOnce(async events => {
      await busy;
      await write(events);
    });
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const previous = { id: 'previous-download', templateId: 'video-download' } as CreatorJob;
    const job = { id: 'next-download', templateId: 'video-download', status: 'failed', revision: 3 } as CreatorJob;
    const stage = { id: 'next-stage', stageId: 'download', executor: 'download', attempt: 1, progress: {}, errorCode: 'network_unavailable' } as CreatorStageRun;
    try {
      sink.taskStarted(previous);
      await new Promise<void>(resolve => setImmediate(resolve));
      sink.taskStarted(job);
      sink.traceStageStarted(job, stage);
      sink.taskState(job);
      sink.stageFinished(job, stage, job.templateId, 'failed');
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(enqueue).toHaveBeenCalledTimes(1);
      release();
      await expect.poll(async () => (await outbox.listTrace()).filter(event => event.task_id === job.id).map(event => event.event_type)).toEqual([
        'task_started', 'stage_started', 'task_state', 'stage_finished'
      ]);
    } finally {
      release();
      await Promise.allSettled(enqueue.mock.results.map(result => result.value));
      await outbox.closeTrace();
      db.close();
    }
  });

  it.each(['video-download', 'transcription', 'image-generation', 'video-generation', 'smart-dubbing', 'auto-clip', 'unsupported-template'])('scopes task lifecycle reporting to supported tasks: %s', async templateId => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-task-lifecycle-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const job = { id: 'fixture-job', templateId, status: 'failed', revision: 3 } as CreatorJob;
    const stage = { id: 'fixture-stage', stageId: 'generate', executor: templateId, attempt: 1, progress: {}, errorCode: 'network_unavailable' } as CreatorStageRun;
    try {
      sink.taskStarted(job);
      sink.traceStageStarted(job, stage);
      sink.taskState(job);
      sink.stageFinished(job, stage, templateId, 'failed');
      await new Promise<void>(resolve => setImmediate(resolve));
      const traces = await outbox.listTrace();
      expect(outbox.list()).toHaveLength(1);
      expect(traces.map(({ event_type, feature, outcome }) => [event_type, feature, outcome])).toEqual(templateId === 'unsupported-template' ? [] : [
        ['task_started', templateId, undefined], ['stage_started', templateId, undefined],
        ['task_state', templateId, 'failed'], ['stage_finished', templateId, 'failed']
      ]);
    } finally {
      await outbox.closeTrace();
      db.close();
    }
  });

  it('keeps the transcription position in a failed subtitle trace without adding a user message', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-task-trace-subtitle-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    try {
      sink.stageFinished({ id: 'creator_job_1', templateId: 'video-translation' } as CreatorJob, {
        id: 'subtitle-attempt', stageId: 'subtitle', executor: 'krillinai', progress: {}, attempt: 1,
        errorCode: 'audio_transcription_pending'
      } as CreatorStageRun, 'video-translation', 'unknown', undefined, {
        version: 1, operation: 'krillinai.subtitle', causes: [],
        transcription: { segment_number: 2, attempt_number: 1 }
      });
      await new Promise<void>(resolve => setImmediate(resolve));
      const traces = await outbox.listTrace();
      expect(traces).toHaveLength(1);
      expect(traces[0]).toMatchObject({ event_type: 'stage_finished', outcome: 'unknown', attempt_id: 'subtitle-attempt',
        failure: { diagnostic: { transcription: { segment_number: 2, attempt_number: 1 } } } });
      expect(traces[0]?.failure).not.toHaveProperty('user_message');
    } finally {
      await outbox.closeTrace();
      db.close();
    }
  });

  it('reports the video translation launch and preflight rejection separately from legacy stage events', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-task-trace-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    let snapshot: { auth_state: 'signed_in' | 'signed_out'; account_id?: string; payment_state?: 'recharged' } = {
      auth_state: 'signed_in', account_id: 'fixture-account', payment_state: 'recharged'
    };
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account, readStartAccount: () => snapshot });
    const job = { id: 'creator_job_1', templateId: 'video-translation', status: 'draft', revision: 0 } as CreatorJob;
    sink.taskStarted(job);
    snapshot = { auth_state: 'signed_out' };
    sink.taskStarted(job);
    sink.preflightRejected(job, 'subtitle', new CreatorExecutorError('creator_llm_config_missing', 'sensitive source URL'));
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(outbox.list()).toEqual([]);
    const traces = await outbox.listTrace();
    expect(traces.map(trace => [trace.event_type, trace.stage_id, trace.code])).toEqual([
      ['task_started', undefined, undefined],
      ['preflight_rejected', 'subtitle', 'creator_llm_config_missing']
    ]);
    expect(traces[0]).toMatchObject({ auth_state: 'signed_in', account_id: 'fixture-account', payment_state: 'recharged' });
    expect(traces[1]).not.toHaveProperty('account_id');
    expect(JSON.stringify(traces)).not.toContain('sensitive');
    await outbox.closeTrace();
    expect(await outbox.listTrace()).toEqual(traces);
    await outbox.closeTrace();
    db.close();
    expect(() => sink.taskStarted(job)).not.toThrow();
    await new Promise<void>(resolve => setImmediate(resolve));
  });

  it('respects opt-out and uses a separate deduplication key for each translation setup step', async () => {
    const enqueueTrace = vi.fn<ReturnType<typeof createCreatorTelemetryOutbox>['enqueueTrace']>(async () => {});
    const sink = createCreatorTelemetrySink({ outbox: { enqueueTrace, clear: vi.fn() } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>,
      readAccount: () => account, enabled: false });
    const sessionId = '6df6b339-c470-4430-a90c-193e8999a136';
    sink.translationSetup({ sessionId, step: 'entered' });
    sink.setEnabled(true);
    for (const step of ['blocked', 'blocked', 'configured'] as const) sink.translationSetup({ sessionId, step });
    await new Promise<void>(resolve => setImmediate(resolve));
    const traces = enqueueTrace.mock.calls[0]![0];
    expect(traces.map(trace => trace.code)).toEqual(['blocked', 'blocked', 'configured']);
    expect(new Set(traces.map(trace => trace.event_id)).size).toBe(2);
    expect(traces.every(trace => trace.event_type === 'translation_setup' && trace.task_id === `setup:${sessionId}`)).toBe(true);
    expect(traces.every(trace => trace.failure === undefined)).toBe(true);
  });

  it('attaches failure.error_code only when translation setup is blocked with a reason', async () => {
    const enqueueTrace = vi.fn<ReturnType<typeof createCreatorTelemetryOutbox>['enqueueTrace']>(async () => {});
    const sink = createCreatorTelemetrySink({
      outbox: { enqueueTrace, clear: vi.fn() } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>,
      readAccount: () => account
    });
    const sessionId = '6df6b339-c470-4430-a90c-193e8999a136';
    sink.translationSetup({ sessionId, step: 'blocked', reason: 'llm_missing' });
    sink.translationSetup({ sessionId, step: 'blocked' });
    sink.translationSetup({ sessionId, step: 'entered', reason: 'llm_missing' });
    await new Promise<void>(resolve => setImmediate(resolve));
    const traces = enqueueTrace.mock.calls[0]![0];
    expect(traces[0]).toMatchObject({ event_type: 'translation_setup', code: 'blocked', failure: { error_code: 'llm_missing' } });
    expect(traces[1]).not.toHaveProperty('failure');
    expect(traces[2]).not.toHaveProperty('failure');
  });

  it('uses distinct deduplication event_ids and sets stage_id for each cta_clicked action within one session', async () => {
    const enqueueTrace = vi.fn<ReturnType<typeof createCreatorTelemetryOutbox>['enqueueTrace']>(async () => {});
    const sink = createCreatorTelemetrySink({
      outbox: { enqueueTrace, clear: vi.fn() } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>,
      readAccount: () => account
    });
    const sessionId = '6df6b339-c470-4430-a90c-193e8999a136';
    sink.translationSetup({ sessionId, step: 'cta_clicked', action: 'signin_clicked' });
    sink.translationSetup({ sessionId, step: 'cta_clicked', action: 'custom_expanded' });
    sink.translationSetup({ sessionId, step: 'cta_clicked', action: 'signin_clicked' });
    sink.translationSetup({ sessionId, step: 'entered', action: 'signin_clicked' });
    await new Promise<void>(resolve => setImmediate(resolve));
    const traces = enqueueTrace.mock.calls[0]![0];
    expect(traces[0]).toMatchObject({ event_type: 'translation_setup', code: 'cta_clicked', stage_id: 'signin_clicked' });
    expect(traces[1]).toMatchObject({ event_type: 'translation_setup', code: 'cta_clicked', stage_id: 'custom_expanded' });
    expect(traces[0]!.event_id).not.toBe(traces[1]!.event_id);
    expect(traces[0]!.event_id).toBe(traces[2]!.event_id);
    expect(traces[3]).not.toHaveProperty('stage_id');
  });

  it('stamps originating app_version on both telemetry events and task traces from sink appVersion or OPENCREATOR_APP_VERSION', async () => {
    const enqueue = vi.fn();
    const enqueueTrace = vi.fn<ReturnType<typeof createCreatorTelemetryOutbox>['enqueueTrace']>(async () => {});
    const sink = createCreatorTelemetrySink({
      outbox: { enqueue, enqueueTrace, clear: vi.fn() } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>,
      readAccount: () => account,
      appVersion: '3.3.9'
    });
    const job = {
      id: 'job_ver_1',
      projectId: 'project_1',
      templateId: 'video-translation',
      templateVersion: 2,
      status: 'running' as const,
      revision: 1,
      state: { sourceType: 'file' },
      agentThreadId: null,
      stages: [],
      artifacts: [],
      providerRequests: [],
      activities: [],
      createdAt: '2026-12-26T00:00:00Z',
      updatedAt: '2026-12-26T00:00:00Z'
    };
    const stage = {
      id: 'stage_ver_1',
      jobId: 'job_ver_1',
      stageId: 'subtitle',
      executor: 'krillinai',
      status: 'succeeded' as const,
      dispatchStatus: 'finished' as const,
      claimOwner: null,
      claimExpiresAt: null,
      attempt: 1,
      idempotencyKey: null,
      scopeKey: null,
      inputFingerprint: null,
      progress: {},
      errorCode: null,
      errorMessage: null,
      startedAt: '2026-12-26T00:00:00Z',
      finishedAt: '2026-12-26T00:00:10Z'
    };
    sink.taskStarted(job);
    sink.stageFinished(job, stage, 'video-translation', 'succeeded');
    sink.translationSetup({ sessionId: '6df6b339-c470-4430-a90c-193e8999a137', step: 'entered' });
    await new Promise<void>(resolve => setImmediate(resolve));

    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ app_version: '3.3.9' }),
      'stage_ver_1:task_finished'
    );
    const traces = enqueueTrace.mock.calls[0]![0];
    expect(traces).toHaveLength(3);
    expect(traces.every(trace => trace.app_version === '3.3.9')).toBe(true);
  });

  it('reports only a source category for video translation launches', async () => {
    const enqueueTrace = vi.fn<ReturnType<typeof createCreatorTelemetryOutbox>['enqueueTrace']>(async () => {});
    const sink = createCreatorTelemetrySink({ outbox: { enqueueTrace } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>, readAccount: () => account });
    const cases = [
      ['video-translation', 'file', 'https://www.youtube.com/watch?v=private-video', 'upload'],
      ['video-translation', 'subtitle', '', 'subtitle'],
      ['video-translation', 'url', 'https://youtu.be/private-video', 'youtube'],
      ['video-translation', 'url', 'https://b23.tv/private-video', 'bilibili'],
      ['video-translation', 'url', '分享视频 https://v.douyin.com/private-video/ 复制打开抖音', 'douyin'],
      ['video-translation', 'url', 'https://example.test/private-video?token=private-token', 'other_link'],
      ['video-translation', 'url', '/tmp/private-video.mp4', undefined],
      ['video-download', 'url', 'https://youtu.be/private-video', undefined]
    ] as const;
    for (const [index, [templateId, sourceType, sourceUrl]] of cases.entries()) {
      sink.taskStarted({ id: `source-job-${index}`, projectId: 'project_1', templateId, templateVersion: 2, status: 'draft', revision: 0,
        state: { sourceType, sourceUrl, sourceFileName: 'private-video.mp4' }, agentThreadId: null,
        stages: [], artifacts: [], providerRequests: [], activities: [], createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' });
    }
    await new Promise<void>(resolve => setImmediate(resolve));
    const traces = enqueueTrace.mock.calls[0]?.[0];
    expect(traces?.map(trace => trace.translation_source)).toEqual(cases.map(([, , , expected]) => expected));
    expect(JSON.stringify(traces)).not.toMatch(/private-|youtu\.be|b23\.tv/);
  });

  it('persists, deduplicates, bounds and acknowledges events', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-outbox-'));
    const path = join(tempDir, 'app.sqlite');
    let db = openRuntimeDatabase(path);
    let outbox = createCreatorTelemetryOutbox(db, { maxPendingEvents: 50 });
    const recent = { ...event(), occurred_at: new Date().toISOString() };
    outbox.enqueue(recent, 'attempt:task_finished');
    outbox.enqueue({ ...recent, event_id: 'c5a6e39d-383e-4a24-bfba-5563a6b72dd1' }, 'attempt:task_finished');
    expect(outbox.count()).toBe(1);
    db.close();

    db = openRuntimeDatabase(path);
    outbox = createCreatorTelemetryOutbox(db);
    expect(outbox.list()).toEqual([recent]);
    const app = Fastify();
    void registerTelemetryRoutes(app, outbox);
    return app.ready().then(async () => {
      const page = await app.inject('/telemetry/events?limit=50');
      expect(page.statusCode).toBe(200);
      expect(page.json().events).toHaveLength(1);
      const rejected = await app.inject({
        method: 'POST', url: '/telemetry/events/ack', payload: { event_ids: ['not-a-uuid'] }
      });
      expect(rejected.statusCode).toBe(400);
      const acked = await app.inject({
        method: 'POST', url: '/telemetry/events/ack', payload: { event_ids: [event().event_id] }
      });
      expect(acked.json()).toEqual({ acknowledged: 1 });
      expect(outbox.list()).toEqual([]);
      await app.close();
      db.close();
    });
  });

  it('keeps the task collector isolated from a locked trace database and the legacy outbox', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-task-trace-lock-'));
    const path = join(tempDir, 'app.sqlite');
    const db = openRuntimeDatabase(path);
    const outbox = createCreatorTelemetryOutbox(db);
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const app = Fastify();
    await registerTelemetryRoutes(app, outbox, sink);
    const trace = { event_id: 'c5a6e39d-383e-4a24-bfba-5563a6b72dd1', event_type: 'task_started' as const,
      occurred_at: new Date().toISOString(), task_id: 'creator_job_1', feature: 'video-translation' };
    try {
      outbox.enqueue(event(trace.event_id), 'fixture');
      await outbox.enqueueTrace([trace]);
      const lock = new Database(`${path}.task-trace`, { timeout: 0 });
      try {
        lock.exec('BEGIN EXCLUSIVE');
        const pulled = await app.inject('/telemetry/task-events');
        expect(pulled.statusCode).toBe(200);
        expect(pulled.json()).toEqual({ events: [] });
        expect(outbox.count()).toBe(1);
      } finally {
        lock.close();
      }
      expect((await app.inject('/telemetry/task-events')).json()).toEqual({ events: [trace] });
      const ack = await app.inject({ method: 'POST', url: '/telemetry/task-events/ack', payload: { event_ids: [trace.event_id] } });
      expect(ack.json()).toEqual({ acknowledged: 1 });
      expect(outbox.count()).toBe(1);
      await outbox.enqueueTrace([trace]);
      await app.inject({ method: 'POST', url: '/telemetry/enabled', payload: { enabled: false } });
      expect((await app.inject('/telemetry/task-events')).json()).toEqual({ events: [] });
      expect(await outbox.listTrace()).toEqual([]);
    } finally {
      await app.close();
      await outbox.closeTrace();
      db.close();
    }
  });

  it('drops events outside the server acceptance window before reporting', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-expired-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    outbox.enqueue({ ...event(), occurred_at: '2026-01-01T00:00:00.000Z' }, 'old');
    const app = Fastify();
    await registerTelemetryRoutes(app, outbox);
    const response = await app.inject('/telemetry/events');
    expect(response.json()).toEqual({ events: [] });
    expect(outbox.count()).toBe(0);
    await app.close();
    db.close();
  });

  it('validates the telemetry setting and clears pending events when disabled', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-setting-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const app = Fastify();
    await registerTelemetryRoutes(app, outbox, sink);
    outbox.enqueue(event(), 'first');

    const invalid = await app.inject({ method: 'POST', url: '/telemetry/enabled', payload: { enabled: 'false' } });
    expect(invalid.statusCode).toBe(400);
    expect(outbox.count()).toBe(1);

    const disabled = await app.inject({ method: 'POST', url: '/telemetry/enabled', payload: { enabled: false } });
    expect(disabled.json()).toEqual({ enabled: false });
    expect((await app.inject('/telemetry/events')).json()).toEqual({ events: [] });
    sink.stageStarted({ id: 'job_1' } as CreatorJob, { id: 'stage_1' } as CreatorStageRun, 'test');
    expect(outbox.count()).toBe(0);

    const enabled = await app.inject({ method: 'POST', url: '/telemetry/enabled', payload: { enabled: true } });
    expect(enabled.json()).toEqual({ enabled: true });
    outbox.enqueue(event(), 'second');
    expect(outbox.count()).toBe(1);
    await app.close();
    db.close();
  });
});

describe('creator telemetry event safety', () => {
  it('keeps actionable process evidence without source URLs, credentials or paths', () => {
    const output = 'ERROR: [youtube] Unable to download API page: [Errno 61] Connection refused after 3 attempts https://youtube.com/watch?v=private Authorization: Bearer secret';
    const diagnostic = processFailureDiagnostic({
      operation: 'yt-dlp.probe', tool: 'yt-dlp', version: '2026.10.01', exitCode: 1,
      output, proxy: 'http://user:password@127.0.0.1:7890', sourceUrl: 'https://youtube.com/watch?v=private'
    });
    expect(diagnostic).toMatchObject({
      operation: 'yt-dlp.probe', process: { tool: 'yt-dlp', exit_code: 1 },
      network: { route: 'proxy', peer: 'unknown', platform: 'youtube', proxy_scope: 'loopback', proxy_port: 7890 },
      evidence: ['api_page_failed', 'connection_refused', 'internal_attempts_3']
    });
    const error = attachFailureDiagnostic(new CreatorExecutorError('network_unavailable', output), diagnostic);
    const fromError = failureDiagnosticFromError(error, 'download.probe');
    expect(fromError?.causes).toEqual([{ name: 'CreatorExecutorError', code: 'network_unavailable' }]);
    expect(JSON.stringify(fromError)).not.toMatch(/private|password|Bearer|youtube\.com/);
  });

  it('identifies an explicit local proxy refusal and direct platform refusal separately', () => {
    const proxy = processFailureDiagnostic({ operation: 'yt-dlp.download', tool: 'yt-dlp',
      output: 'ProxyError: proxy connection refused', proxy: 'http://localhost:7890' });
    const direct = processFailureDiagnostic({ operation: 'yt-dlp.download', tool: 'yt-dlp',
      output: 'ERROR: Connection refused', proxy: '', sourceUrl: 'https://www.bilibili.com/video/test' });
    expect(proxy.network).toMatchObject({ route: 'proxy', peer: 'proxy', proxy_scope: 'loopback' });
    expect(direct.network).toMatchObject({ route: 'direct', peer: 'platform', platform: 'bilibili' });
  });

  it('recognizes Go TTS errors and structured diagnostics without false missing markers', () => {
    const requestId = `ocreq_${'d'.repeat(48)}`;
    const edgeHttp = processFailureDiagnostic({
      operation: 'krillinai.tts',
      tool: 'krillinai',
      version: '3.3.6',
      exitCode: 2,
      output: 'edge-tts failed: exit status 1: WSServerHandshakeError: 403',
      proxy: '',
      errorCode: 'generate_speech_failed',
      upstreamCode: 'edge_tts_http_403',
      httpStatus: 403,
      provider: 'edge-tts'
    });
    expect(edgeHttp.evidence).toContain('http_403');
    expect(edgeHttp.network).toMatchObject({ route: 'direct', peer: 'platform' });
    expect(edgeHttp.missing).toBeUndefined();

    const gateway402 = processFailureDiagnostic({
      operation: 'krillinai.subtitle',
      tool: 'krillinai',
      version: '3.3.6',
      exitCode: 1,
      output: 'Insufficient credits',
      proxy: '',
      errorCode: 'credits_insufficient',
      upstreamCode: 'credits_insufficient',
      httpStatus: 402,
      provider: 'openai',
      requestId
    });
    expect(gateway402.evidence).toEqual(['http_402']);
    expect(gateway402.network).toMatchObject({ route: 'direct', peer: 'gateway' });
    expect(gateway402.missing).toBeUndefined();

    const localOverrun = processFailureDiagnostic({
      operation: 'krillinai.tts',
      tool: 'krillinai',
      version: '3.3.6',
      exitCode: 2,
      output: 'dubbing blocked due to 2 segment(s) exceeding 1.10x hard speed ceiling',
      proxy: '',
      errorCode: 'generate_speech_failed',
      upstreamCode: 'tts_timing_overrun',
      provider: 'dubbing'
    });
    expect(localOverrun.network).toBeUndefined();
    expect(localOverrun.missing).toBeUndefined();

    for (const errorCode of ['transcription_config_missing', 'tts_config_missing', 'render_video_failed', 'subtitle_style_load_failed', 'usage']) {
      const structured = processFailureDiagnostic({
        operation: 'krillinai.render-horizontal',
        tool: 'krillinai',
        version: '3.3.10',
        exitCode: 1,
        output: 'structured cli error',
        proxy: '',
        errorCode,
        upstreamCode: errorCode
      });
      expect(structured.missing).toBeUndefined();
      expect(structured.network).toBeUndefined();
    }

    const unrecognized = processFailureDiagnostic({
      operation: 'krillinai.render-horizontal',
      tool: 'krillinai',
      version: '3.3.10',
      exitCode: 0,
      output: 'unrecognized raw output',
      proxy: '',
      errorCode: 'krillin_cli_failed'
    });
    expect(unrecognized.missing).toContain('process_output_unrecognized');

    const renderMediaNetwork = processFailureDiagnostic({
      operation: 'krillinai.render-horizontal',
      tool: 'krillinai',
      version: '3.3.10',
      exitCode: 2,
      output: 'connection refused',
      proxy: '',
      errorCode: 'prepare_media_for_render_failed',
      upstreamCode: 'prepare_media_for_render_failed'
    });
    expect(renderMediaNetwork.network).toMatchObject({ route: 'direct', peer: 'platform' });
  });
  it('drops arbitrary details and never emits raw error content', () => {
    const sanitized = sanitizeCreatorTelemetryEvent({
      ...event(),
      app_version: '3.2.9',
      failure: {
        stage: 'tts',
        executor: 'smart-dubbing',
        category: 'provider',
        error_code: 'creator_provider_request_failed',
        http_status: 502,
        provider: 'example',
        upstream_code: 'UPSTREAM_FAILED',
        retryable: true,
        retry_count: 1,
        progress_percent: 40,
        expected_count: 5,
        succeeded_count: 2,
        failed_count: 3,
        artifact_delivered: false,
        user_message: 'Creator stage failed.',
        detail: { prompt: 'secret', sourceText: 'secret' },
        technicalDetail: '/private/file.srt',
        stack: 'Error: secret'
      }
    } as CreatorTelemetryEvent);
    expect(sanitized.failure).toEqual({
      stage: 'tts', executor: 'smart-dubbing', category: 'provider',
      error_code: 'creator_provider_request_failed', http_status: 502,
      provider: 'example', upstream_code: 'UPSTREAM_FAILED', retryable: true,
      retry_count: 1, progress_percent: 40, expected_count: 5,
      succeeded_count: 2, failed_count: 3, artifact_delivered: false,
      user_message: 'Creator stage failed.'
    });
    expect(JSON.stringify(sanitized)).not.toContain('secret');
    expect(JSON.stringify(sanitized)).not.toContain('/private/file.srt');
  });

  it('keeps only safe user and Gateway correlation IDs', () => {
    const requestId = `ocreq_${'a'.repeat(48)}`;
    const sanitized = sanitizeCreatorTelemetryEvent({
      ...event(), user_id: 'account-123',
      failure: { error_code: 'audio_transcription_api_failed', request_id: requestId }
    });
    expect(sanitized.user_id).toBe('account-123');
    expect(sanitized.failure?.request_id).toBe(requestId);
    expect(sanitizeCreatorTelemetryEvent({
      ...event(), user_id: 'secret\nvalue', failure: { request_id: 'foreign-request-id' }
    }).failure?.request_id).toBeUndefined();
    expect(sanitizeCreatorTelemetryEvent({ ...event(), user_id: 'secret\nvalue' }).user_id).toBeUndefined();
  });

  it('uses the current failure request ID even when an older issue has a different ID', () => {
    const current = `ocreq_${'c'.repeat(48)}`;
    const stale = `ocreq_${'d'.repeat(48)}`;
    const result = createCreatorTelemetryEvent({
      eventType: 'task_finished', occurredAt: '2026-10-26T00:00:01.000Z',
      job: { id: 'job_1' } as CreatorJob,
      stage: { id: 'attempt_1', stageId: 'tts', executor: 'krillinai', attempt: 1,
        startedAt: null, finishedAt: null, errorCode: 'provider_failed', progress: {} } as CreatorStageRun,
      feature: 'smart-dubbing', outcome: 'failed', account,
      issue: { code: 'provider_failed', publicFacts: { kind: 'unavailable', requestId: stale } } as OpenCreatorIssue,
      failureFacts: { kind: 'unavailable', requestId: current, httpStatus: 502 }
    });
    expect(result.failure).toMatchObject({ request_id: current, http_status: 502 });
  });

  it('isolates account lookup and outbox failures from Creator execution', () => {
    const job = { id: 'creator_job_1' } as CreatorJob;
    const stage = { id: 'creator_stage_run_1' } as CreatorStageRun;
    const brokenAccount = createCreatorTelemetrySink({
      outbox: { enqueue: () => { throw new Error('disk full'); } } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>,
      readAccount: () => { throw new Error('account unavailable'); }
    });
    expect(() => brokenAccount.stageStarted(job, stage, 'smart-dubbing')).not.toThrow();
    const brokenOutbox = createCreatorTelemetrySink({
      outbox: { enqueue: () => { throw new Error('disk full'); } } as unknown as ReturnType<typeof createCreatorTelemetryOutbox>,
      readAccount: () => account
    });
    expect(() => brokenOutbox.stageFinished(job, stage, 'smart-dubbing', 'failed')).not.toThrow();
  });

  it('stops collection and clears pending events when telemetry is disabled', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-disabled-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    outbox.enqueue(event(), 'first');
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    sink.setEnabled(false);
    expect(outbox.count()).toBe(0);
    sink.stageStarted({ id: 'job_1' } as CreatorJob, { id: 'stage_1' } as CreatorStageRun, 'test');
    expect(outbox.count()).toBe(0);
    sink.setEnabled(true);
    db.close();
  });
});

describe('creator stage telemetry outcome mapping', () => {
  it('keeps the specific cause of local caption and preview connection failures', () => {
    const captionError = new KrillinCliError(
      'platform_caption_access_failed',
      'platform caption failed: downloadYouTubeSubtitle yt-dlp error after 3 attempts: exit status 1: ERROR: [youtube] Unable to download API page: [Errno 61] Connection refused for https://example.test/private'
    );
    const failure = (code: string, facts: PublicErrorFacts) => createCreatorTelemetryEvent({
      eventType: 'task_finished',
      occurredAt: '2026-10-26T00:00:01.000Z',
      job: { id: 'creator_job_1' } as CreatorJob,
      stage: {
        id: 'creator_stage_run_1', stageId: 'subtitle', executor: 'krillinai', attempt: 1,
        startedAt: null, finishedAt: null, errorCode: code, progress: {}
      } as CreatorStageRun,
      feature: 'video-translation',
      outcome: 'failed',
      account,
      issue: { code, publicFacts: facts } as OpenCreatorIssue
    }).failure;

    expect(captionError.publicFacts.upstreamCode).toBe('platform_caption_access_failed');
    expect(failure('platform_caption_access_failed', captionError.publicFacts)?.upstream_code)
      .toBe('connection_refused');
    expect(failure('network_unavailable', { kind: 'connection-refused', provider: 'yt-dlp' })?.upstream_code)
      .toBe('connection_refused');
    expect(failure('network_unavailable', {
      kind: 'connection-refused', provider: 'yt-dlp', upstreamCode: 'PROVIDER_SPECIFIC_CODE'
    })?.upstream_code).toBe('PROVIDER_SPECIFIC_CODE');
    expect(JSON.stringify(failure('platform_caption_access_failed', captionError.publicFacts)))
      .not.toContain('example.test');
  });

  it('preserves blocked, canceled, interrupted and unknown outcomes', () => {
    const job = { status: 'needs_input' } as CreatorJob;
    const stage = { status: 'failed', progress: {} } as CreatorStageRun;
    expect(creatorStageTelemetryOutcome(job, stage)).toBe('needs_input');
    expect(creatorStageTelemetryOutcome({ ...job, status: 'failed' }, stage)).toBe('failed');
    expect(creatorStageTelemetryOutcome(job, { ...stage, status: 'canceled' })).toBe('canceled');
    expect(creatorStageTelemetryOutcome(job, { ...stage, status: 'interrupted' })).toBe('interrupted');
    expect(creatorStageTelemetryOutcome(job, stage, true)).toBe('unknown');
    expect(creatorStageTelemetryOutcome(job, { ...stage, status: 'succeeded' })).toBe('succeeded');
    expect(creatorStageTelemetryOutcome(job, {
      ...stage,
      status: 'succeeded',
      progress: { status: 'partial_success' }
    })).toBe('partial_success');
  });

  it('records partial output impact without including creative content', () => {
    const finished = createCreatorTelemetryEvent({
      eventType: 'task_finished',
      occurredAt: '2026-10-26T00:00:01.000Z',
      job: { id: 'creator_job_1', artifacts: [{ status: 'completed' }] } as CreatorJob,
      stage: {
        id: 'creator_stage_run_1', stageId: 'generate', executor: 'image', attempt: 1,
        startedAt: null, finishedAt: null, errorCode: null,
        progress: { status: 'partial_success', percent: 60, total: 5, completed: 3, failed: 2 }
      } as unknown as CreatorStageRun,
      feature: 'image-generation',
      outcome: 'partial_success',
      account
    });
    expect(finished.failure).toMatchObject({
      progress_percent: 60,
      expected_count: 5,
      succeeded_count: 3,
      failed_count: 2,
      artifact_delivered: true,
      user_message: 'Creator stage partially succeeded.'
    });
  });
});

describe('creator stage telemetry lifecycle', () => {
  it('reports the exact failed attempt diagnostic without changing the stage result', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-failure-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const repository = createCreatorRepository(db);
    const templates = createDefaultCreatorTemplateRegistry();
    const service = createCreatorService({ repository, templates });
    const outbox = createCreatorTelemetryOutbox(db);
    const telemetry = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const job = service.createJob({ projectId: 'project_1', templateId: 'smart-dubbing', state: {} });
    const runner = createCreatorStageRunner({
      repository, templates, telemetry, issueService: createCreatorIssueService(repository),
      executors: [{ id: 'smart-dubbing', run: async () => {
        throw attachFailureDiagnostic(new CreatorExecutorError('network_unavailable', 'Connection refused'),
          processFailureDiagnostic({ operation: 'yt-dlp.probe', tool: 'yt-dlp', output: 'ProxyError: proxy connection refused', proxy: 'http://127.0.0.1:7890' }));
      } }],
      workRoot: join(tempDir, 'jobs')
    });
    const result = await runner.run(job.id, 'tts');
    expect(result.status).toBe('failed');
    expect(outbox.list().find(item => item.event_type === 'task_finished')?.failure?.diagnostic)
      .toMatchObject({ operation: 'yt-dlp.probe', network: { route: 'proxy', peer: 'proxy', proxy_port: 7890 } });
    await runner.close();
    db.close();
  });

  it('records success and needs_input with stable task and attempt ids', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-life-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const repository = createCreatorRepository(db);
    const templates = createDefaultCreatorTemplateRegistry();
    const service = createCreatorService({ repository, templates });
    const issueService = createCreatorIssueService(repository);
    const outbox = createCreatorTelemetryOutbox(db);
    const telemetry = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const successJob = service.createJob({ projectId: 'project_1', templateId: 'smart-dubbing', state: {} });
    const successRunner = createCreatorStageRunner({
      repository, templates, issueService, telemetry,
      executors: [{ id: 'smart-dubbing', run: async () => ({ outputs: [] }) }],
      workRoot: join(tempDir, 'jobs')
    });
    const succeeded = await successRunner.run(successJob.id, 'tts');
    await successRunner.close();
    const successEvents = outbox.list();
    expect(successEvents.map(item => item.event_type)).toEqual(['task_started', 'task_finished']);
    expect(successEvents[1]).toMatchObject({
      task_id: successJob.id, attempt_id: succeeded.id, feature: 'smart-dubbing', outcome: 'succeeded'
    });
    outbox.ack(successEvents.map(item => item.event_id));

    const waitingJob = service.createJob({ projectId: 'project_1', templateId: 'image-generation', state: {} });
    const waitingRunner = createCreatorStageRunner({
      repository, templates, issueService, telemetry,
      executors: [{ id: 'image', run: async () => ({ outputs: [] }) }],
      workRoot: join(tempDir, 'jobs'),
      beforeRun() {
        throw new CreatorExecutorError('creator_image_config_missing', '/private/prompt and secret.srt');
      }
    });
    const waiting = await waitingRunner.run(waitingJob.id, 'generate');
    await waitingRunner.close();
    // Pre-start failures (beforeRun) must not emit an orphan task_finished/stage_finished without stageStarted.
    expect(outbox.list()).toEqual([]);
    await telemetry.flushPending(1_000);
    const traces = await outbox.listTrace();
    const preflight = traces.find(item => item.task_id === waitingJob.id && item.event_type === 'preflight_rejected');
    expect(preflight).toMatchObject({
      task_id: waitingJob.id,
      feature: 'image-generation',
      stage_id: 'generate',
      outcome: 'needs_input',
      code: 'creator_image_config_missing'
    });
    expect(traces.filter(item => item.task_id === waitingJob.id && (item.event_type === 'stage_started' || item.event_type === 'stage_finished'))).toEqual([]);
    expect(waiting.status).toBe('failed');
    expect(JSON.stringify(preflight)).not.toContain('/private');
    expect(JSON.stringify(preflight)).not.toContain('secret');
    await outbox.closeTrace();
    db.close();
  });

  it('freezes auth_state and user_id at stageStarted when user signs in mid-stage', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-mid-login-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const repository = createCreatorRepository(db);
    const templates = createDefaultCreatorTemplateRegistry();
    const service = createCreatorService({ repository, templates });
    const outbox = createCreatorTelemetryOutbox(db, { appVersion: '3.3.11' });
    let currentAccount: CreatorTelemetryAccountSnapshot = {
      authState: 'signed_out',
      rechargeState: 'unknown',
      accountStateObservedAt: '2026-12-31T00:00:00.000Z'
    };
    const telemetry = createCreatorTelemetrySink({
      outbox,
      appVersion: '3.3.11',
      readAccount: () => currentAccount,
      readExecutionMode: () => 'local'
    });
    const job = service.createJob({ projectId: 'project_1', templateId: 'video-download', state: {} });
    const runner = createCreatorStageRunner({
      repository,
      templates,
      telemetry,
      executors: [{
        id: 'download',
        run: async () => {
          // Simulate user logging in while the download stage is running.
          currentAccount = {
            userId: 'acc_logged_in_mid_stage',
            authState: 'signed_in',
            rechargeState: 'recharged',
            accountStateObservedAt: '2026-12-31T00:00:05.000Z'
          };
          return { outputs: [] };
        }
      }],
      workRoot: join(tempDir, 'jobs')
    });
    await runner.run(job.id, 'probe');
    await runner.close();
    const events = outbox.list();
    expect(events.map(item => item.event_type)).toEqual(['task_started', 'task_finished']);
    expect(events[0]).toMatchObject({ auth_state: 'signed_out', app_version: '3.3.11' });
    expect(events[1]).toMatchObject({ auth_state: 'signed_out', app_version: '3.3.11' });
    expect(events[0]?.user_id).toBeUndefined();
    expect(events[1]?.user_id).toBeUndefined();
    await telemetry.flushPending(1_000);
    await outbox.closeTrace();
    db.close();
  });

  it('drops request_started and succeeded request_finished, preserves failed request_finished, and attaches execution_mode + payment_state', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-slim-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db, { appVersion: '3.3.11' });
    const telemetry = createCreatorTelemetrySink({
      outbox,
      appVersion: '3.3.11',
      readAccount: () => account,
      readStartAccount: () => ({ auth_state: 'signed_in', account_id: 'acc_paid_1', payment_state: 'recharged' }),
      readExecutionMode: job => job.templateId === 'video-download' ? 'local' : job.state.mode === 'byok' ? 'byok' : 'official_gateway'
    });
    const gwJob = { id: 'job_gw', templateId: 'video-translation', status: 'running', revision: 1, state: { sourceType: 'file' } } as unknown as CreatorJob;
    const byokJob = { id: 'job_byok', templateId: 'image-generation', status: 'running', revision: 1, state: { mode: 'byok' } } as unknown as CreatorJob;
    const stage = { id: 'stage_gw_1', stageId: 'subtitle', executor: 'krillinai', attempt: 1, progress: {}, startedAt: '2026-12-31T00:00:00.000Z', finishedAt: '2026-12-31T00:00:02.000Z' } as unknown as CreatorStageRun;
    const byokStage = { ...stage, id: 'stage_byok_1', stageId: 'generate', executor: 'image' } as unknown as CreatorStageRun;

    telemetry.taskStarted(gwJob);
    telemetry.gatewayCall({ event_type: 'request_started', feature: 'video-translation', task_id: 'job_gw', operation: 'chat/completions', call_id: '11111111-1111-4111-8111-111111111111' });
    telemetry.gatewayCall({ event_type: 'request_finished', outcome: 'succeeded', feature: 'video-translation', task_id: 'job_gw', operation: 'chat/completions', call_id: '11111111-1111-4111-8111-111111111111', http_status: 200 });
    telemetry.gatewayCall({ event_type: 'request_finished', outcome: 'failed', feature: 'video-translation', task_id: 'job_gw', operation: 'chat/completions', call_id: '22222222-2222-4222-8222-222222222222', http_status: 502, gateway_request_id: `ocreq_${'b'.repeat(48)}` });
    telemetry.stageStarted(gwJob, stage, 'video-translation');
    telemetry.stageFinished(gwJob, stage, 'video-translation', 'succeeded');
    telemetry.taskStarted(byokJob);
    telemetry.stageStarted(byokJob, byokStage, 'image-generation');
    telemetry.stageFinished(byokJob, byokStage, 'image-generation', 'succeeded');

    await telemetry.flushPending(1_000);
    const traces = await outbox.listTrace();
    expect(traces.filter(t => t.event_type === 'request_started')).toEqual([]);
    expect(traces.filter(t => t.event_type === 'request_finished' && t.outcome === 'succeeded')).toEqual([]);
    expect(traces.filter(t => t.event_type === 'request_finished' && t.outcome === 'failed')).toEqual([
      expect.objectContaining({
        task_id: 'job_gw',
        http_status: 502,
        gateway_request_id: `ocreq_${'b'.repeat(48)}`,
        call_id: '22222222-2222-4222-8222-222222222222'
      })
    ]);
    expect(traces.find(t => t.task_id === 'job_gw' && t.event_type === 'task_started')).toMatchObject({
      auth_state: 'signed_in',
      account_id: 'acc_paid_1',
      payment_state: 'recharged',
      execution_mode: 'official_gateway'
    });
    expect(traces.find(t => t.task_id === 'job_gw' && t.event_type === 'stage_finished')).toMatchObject({
      execution_mode: 'official_gateway',
      outcome: 'succeeded'
    });
    expect(traces.find(t => t.task_id === 'job_byok' && t.event_type === 'stage_finished')).toMatchObject({
      execution_mode: 'byok',
      outcome: 'succeeded'
    });

    // Outbox stamps default app_version when omitted on direct enqueue.
    outbox.enqueue({ ...event(), app_version: undefined }, 'version-fallback-test');
    expect(outbox.list().find(item => item.event_id === event().event_id)?.app_version).toBe('3.3.11');

    // Verify .task-trace SQLite uses WAL mode and synchronous = NORMAL (1).
    await outbox.closeTrace();
    const traceDb = new Database(join(tempDir, 'app.sqlite.task-trace'));
    try {
      expect(String(traceDb.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
      expect(traceDb.pragma('synchronous', { simple: true })).toBe(1);
    } finally {
      traceDb.close();
    }
    db.close();
  });

  it('exposes has_running_stage and last_task_activity_at on /telemetry/activity-auth and respects ?limit on /telemetry/task-events', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-routes-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const outbox = createCreatorTelemetryOutbox(db);
    const sink = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    let running = false;
    const app = Fastify();
    await registerTelemetryRoutes(app, outbox, sink, () => 'signed_in', () => running);
    try {
      expect((await app.inject('/telemetry/activity-auth')).json()).toEqual({
        auth_state: 'signed_in',
        has_running_stage: false
      });
      running = true;
      sink.taskStarted({ id: 'job_route_1', templateId: 'video-download' } as CreatorJob);
      const activeResp = (await app.inject('/telemetry/activity-auth')).json();
      expect(activeResp).toMatchObject({ auth_state: 'signed_in', has_running_stage: true });
      expect(typeof activeResp.last_task_activity_at).toBe('string');

      await sink.flushPending(1_000);
      await outbox.enqueueTrace([
        { event_id: '11111111-1111-4111-8111-111111111101', event_type: 'task_started', occurred_at: new Date().toISOString(), task_id: 't1', feature: 'video-download' },
        { event_id: '11111111-1111-4111-8111-111111111102', event_type: 'task_started', occurred_at: new Date().toISOString(), task_id: 't2', feature: 'video-download' },
        { event_id: '11111111-1111-4111-8111-111111111103', event_type: 'task_started', occurred_at: new Date().toISOString(), task_id: 't3', feature: 'video-download' }
      ]);
      const limited = (await app.inject('/telemetry/task-events?limit=2')).json();
      expect(limited.events).toHaveLength(2);
    } finally {
      await app.close();
      await outbox.closeTrace();
      db.close();
    }
  });

  it('does not emit orphan stageFinished when cancel-scope cancels a queued stage that never started', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-cancel-queued-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    const repository = createCreatorRepository(db);
    const templates = createDefaultCreatorTemplateRegistry();
    const outbox = createCreatorTelemetryOutbox(db);
    const telemetry = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    const service = createCreatorService({ repository, templates, telemetry });
    const job = service.createJob({ projectId: 'project_1', templateId: 'image-generation', state: {} });
    const queuedStage = repository.createStageRun({ jobId: job.id, stageId: 'generate', executor: 'image', status: 'queued' });
    const req = repository.createProviderRequest({
      jobId: job.id,
      stageRunId: queuedStage.id,
      provider: 'openai',
      requestKey: 'req-queued-1',
      requestHash: 'hash-queued-1',
      status: 'unknown_remote_acceptance'
    });
    service.applyAction(job.id, {
      actor: 'user',
      action: 'resolve-provider-request',
      expectedRevision: repository.getJob(job.id)!.revision,
      input: { ledgerId: req.id, decision: 'cancel-scope' }
    });
    expect(outbox.list()).toEqual([]);
    db.close();
  });

  it('records restart recovery as interrupted without folding the outcome', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-telemetry-restart-'));
    const db = openRuntimeDatabase(join(tempDir, 'app.sqlite'));
    let repository = createCreatorRepository(db);
    const templates = createDefaultCreatorTemplateRegistry();
    const service = createCreatorService({ repository, templates });
    const job = service.createJob({ projectId: 'project_1', templateId: 'smart-dubbing', state: {} });
    repository.createStageRun({ jobId: job.id, stageId: 'tts', executor: 'smart-dubbing', status: 'running' });
    repository = createCreatorRepository(db);
    const recovered = repository.listRecoveredInterruptedStageRuns?.() ?? [];
    const outbox = createCreatorTelemetryOutbox(db);
    const telemetry = createCreatorTelemetrySink({ outbox, readAccount: () => account });
    for (const stage of recovered) {
      const current = repository.getJob(stage.jobId)!;
      telemetry.stageFinished(current, stage, current.templateId, 'interrupted');
    }
    expect(outbox.list()).toHaveLength(1);
    expect(outbox.list()[0]).toMatchObject({
      task_id: job.id,
      attempt_id: recovered[0]!.id,
      outcome: 'interrupted',
      failure: { error_code: 'creator_stage_interrupted_on_restart' }
    });
    db.close();
  });
});
