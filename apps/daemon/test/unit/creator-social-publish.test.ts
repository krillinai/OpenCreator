import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultCreatorServicesConfig,
  type SocialPublishResult
} from '@opencreator/protocol';
import { createCreatorPreflight } from '../../src/creator/preflight.js';
import { CreatorProviderRequestLedger, hasPendingPaidCreatorRequests } from '../../src/creator/provider-requests.js';
import {
  createUploadPostClient,
  normalizeUploadPostResults,
  UploadPostApiError,
  type UploadPostClient,
  type UploadPostStatus,
  type UploadPostTransportRequest
} from '../../src/creator/publishing/upload-post-client.js';
import { socialPublishRequestKey } from '../../src/creator/publishing/social-publish.js';
import { createUploadPostPublishExecutor } from '../../src/creator/publishing/upload-post-publish-executor.js';
import { createCreatorRepository } from '../../src/creator/repository.js';
import { createCreatorService } from '../../src/creator/service.js';
import { createCreatorStageRunner } from '../../src/creator/stage-runner.js';
import { createDefaultCreatorTemplateRegistry } from '../../src/creator/templates/registry.js';
import { createAutoClipTemplate } from '../../src/creator/templates/auto-clip.js';
import { createKrillinCreatorServicesCapabilities } from '../../src/creator/krillin/capabilities.js';
import { openRuntimeDatabase } from '../../src/storage/database.js';

let tempDir = '';

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = '';
});

describe('Upload-Post client', () => {
  it('streams one multipart upload with the request id as Idempotency-Key', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'upload-post-client-'));
    const videoPath = join(tempDir, 'short.mp4');
    writeFileSync(videoPath, Buffer.from('fake-mp4-bytes'));
    const requests: Array<UploadPostTransportRequest & { text: string }> = [];
    const client = createUploadPostClient({
      apiKey: 'key-123',
      transport: async request => {
        requests.push({ ...request, text: request.body === undefined ? '' : await readAll(request.body) });
        return { status: 200, body: JSON.stringify({ success: true, request_id: 'req-1' }) };
      }
    });

    await client.submitVideo({
      requestId: 'req-1',
      profile: 'creator',
      platforms: ['tiktok', 'youtube'],
      videoPath,
      title: '三分钟讲清 RAG #Shorts',
      description: 'Longer text',
      youtubePrivacy: 'private',
      tiktokPrivacy: 'account-default',
      aiGenerated: true,
      signal: new AbortController().signal
    });

    const [request] = requests;
    expect(request!.url.toString()).toBe('https://api.upload-post.com/api/upload');
    expect(request!.headers.Authorization).toBe('Apikey key-123');
    expect(request!.headers['Idempotency-Key']).toBe('req-1');
    expect(Number(request!.headers['Content-Length'])).toBe(Buffer.byteLength(request!.text));
    const fields = multipartFields(request!.text);
    expect(fields).toEqual(expect.arrayContaining([
      ['user', 'creator'],
      ['title', '三分钟讲清 RAG #Shorts'],
      ['request_id', 'req-1'],
      ['async_upload', 'true'],
      ['platform[]', 'tiktok'],
      ['platform[]', 'youtube'],
      ['description', 'Longer text'],
      ['is_ai_generated', 'true'],
      ['privacyStatus', 'private']
    ]));
    expect(fields.some(([name]) => name === 'privacy_level')).toBe(false);
    expect(request!.text).toContain('fake-mp4-bytes');
  });

  it('maps HTTP errors to typed errors and 404 status lookups to not_found', async () => {
    const client = createUploadPostClient({
      apiKey: 'bad',
      transport: async request => request.method === 'GET'
        ? { status: 404, body: JSON.stringify({ status: 'not_found' }) }
        : { status: 401, body: JSON.stringify({ message: 'Invalid API key' }) }
    });
    await expect(client.getStatus('missing', new AbortController().signal))
      .resolves.toMatchObject({ status: 'not_found' });
    tempDir = mkdtempSync(join(tmpdir(), 'upload-post-client-'));
    const videoPath = join(tempDir, 'short.mp4');
    writeFileSync(videoPath, 'x');
    await expect(client.submitVideo({
      requestId: 'r', profile: 'p', platforms: ['x'], videoPath, title: 't', description: '',
      youtubePrivacy: 'private', tiktokPrivacy: 'SELF_ONLY', aiGenerated: false,
      signal: new AbortController().signal
    })).rejects.toMatchObject({ code: 'upload_post_auth_failed', status: 401 });
  });

  it('normalizes private, skipped, inbox and failed platform results', () => {
    expect(normalizeUploadPostResults([
      { platform: 'youtube', success: true, platform_post_id: 'abc', post_url: 'Post uploaded as Private. No public URL available.' },
      { platform: 'tiktok', success: true, post_url: 'Video sent to Inbox (No Public URL)', fallback_to_inbox: true },
      { platform: 'linkedin', success: false, skipped: true },
      { platform: 'x', success: false, error_message: 'Duplicate content' },
      { platform: 'instagram', success: true, post_url: 'https://instagram.com/reel/1' }
    ])).toEqual([
      { platform: 'youtube', status: 'completed', url: 'https://www.youtube.com/watch?v=abc', postId: 'abc', note: null, error: null, inbox: false },
      { platform: 'tiktok', status: 'completed', url: null, postId: null, note: 'Video sent to Inbox (No Public URL)', error: null, inbox: true },
      { platform: 'linkedin', status: 'skipped', url: null, postId: null, note: null, error: null, inbox: false },
      { platform: 'x', status: 'failed', url: null, postId: null, note: null, error: 'Duplicate content', inbox: false },
      { platform: 'instagram', status: 'completed', url: 'https://instagram.com/reel/1', postId: null, note: null, error: null, inbox: false }
    ]);
  });
});

describe('confirm-social-publish', () => {
  it('only lets the user confirm, and only for a finished clip of the task', () => {
    const { db, service, jobId, clipId } = setupClippedJob();
    const job = service.getJob(jobId)!;
    const input = confirmationInput(clipId);

    expect(() => service.applyAction(jobId, {
      actor: 'agent',
      action: 'confirm-social-publish',
      expectedRevision: job.revision,
      input
    })).toThrow(/Only the user/);
    expect(() => service.applyAction(jobId, {
      actor: 'user',
      action: 'confirm-social-publish',
      expectedRevision: job.revision,
      input: { ...input, clipArtifactId: 'missing-clip' }
    })).toThrow(/finished clip of this task/);
    expect(() => service.applyAction(jobId, {
      actor: 'user',
      action: 'run-stage',
      expectedRevision: job.revision,
      input: { stageId: 'social-publish' }
    })).toThrow(/requires a confirmation/);

    const confirmed = service.applyAction(jobId, {
      actor: 'user',
      action: 'confirm-social-publish',
      expectedRevision: job.revision,
      input
    }).job;
    expect(confirmed.state.socialPublish).toMatchObject({
      platforms: ['tiktok', 'youtube'],
      youtubePrivacy: 'private',
      clipArtifactId: clipId,
      id: expect.stringMatching(/^[0-9a-f-]{36}$/)
    });
    // A recorded confirmation does not let the Agent start the upload either.
    expect(() => service.applyAction(jobId, {
      actor: 'agent',
      action: 'run-stage',
      expectedRevision: confirmed.revision,
      input: { stageId: 'social-publish' }
    })).toThrow(/Only the user/);
    db.close();
  });

  it('refuses to forge a confirmation through settings patches', () => {
    const { db, service, jobId, clipId } = setupClippedJob();
    const job = service.getJob(jobId)!;
    for (const action of ['update-settings', 'undo-action']) {
      expect(() => service.applyAction(jobId, {
        actor: 'agent',
        action,
        expectedRevision: job.revision,
        input: { patch: { socialPublish: { ...confirmationInput(clipId), id: crypto.randomUUID(), confirmedAt: 'now' } } }
      })).toThrow(/confirm-social-publish/);
    }
    db.close();
  });
});

describe('confirm-social-publish and other runs', () => {
  it('waits for the active task and accepts clips of an earlier result version', () => {
    const { db, repository, service, jobId, clipId } = setupClippedJob();
    const job = service.getJob(jobId)!;
    repository.updateJob({ id: jobId, status: 'running', revision: job.revision, state: job.state });
    const confirmation = {
      actor: 'user' as const,
      action: 'confirm-social-publish',
      expectedRevision: job.revision,
      input: confirmationInput(clipId)
    };
    expect(() => service.applyAction(jobId, confirmation)).toThrow(/active task/);
    repository.updateJob({ id: jobId, status: 'completed', revision: job.revision, state: job.state });
    repository.setArtifactStatus(clipId, 'stale');
    expect(service.applyAction(jobId, confirmation).job.status).toBe('completed');
    db.close();
  });
});

describe('social-publish stage', () => {
  it('publishes the confirmed clip once and records per-platform results', async () => {
    const { db, repository, service, templates, jobId, clipId, videoPath } = setupClippedJob();
    const confirmationId = confirm(service, jobId, clipId);
    const client = fakeClient([
      { status: 'processing', completed: 1, total: 2, results: [] },
      {
        status: 'completed',
        completed: 2,
        total: 2,
        results: normalizeUploadPostResults([
          { platform: 'tiktok', success: true, platform_post_id: 'v_pub_1' },
          { platform: 'youtube', success: true, platform_post_id: 'yt1', post_url: 'Post uploaded as Private. No public URL available.' }
        ])
      }
    ]);
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');

    expect(client.submitVideo).toHaveBeenCalledTimes(1);
    expect(client.submitVideo.mock.calls[0]![0]).toMatchObject({
      requestId: confirmationId,
      profile: 'creator',
      videoPath,
      platforms: ['tiktok', 'youtube']
    });
    const done = service.getJob(jobId)!;
    expect(done.status).toBe('completed');
    const artifact = done.artifacts.find(item => item.kind === 'social_publish_result')!;
    const result = JSON.parse(readFileSync(artifact.path!, 'utf8')) as SocialPublishResult;
    expect(result).toMatchObject({
      provider: 'upload-post',
      requestId: confirmationId,
      clipArtifactId: clipId,
      status: 'completed',
      results: [
        { platform: 'tiktok', status: 'completed', postId: 'v_pub_1' },
        { platform: 'youtube', status: 'completed', url: 'https://www.youtube.com/watch?v=yt1' }
      ]
    });
    expect(done.providerRequests).toEqual([
      expect.objectContaining({
        provider: 'upload-post',
        requestKey: socialPublishRequestKey(jobId, confirmationId),
        status: 'succeeded',
        remoteTaskId: confirmationId
      })
    ]);

    expect(done.artifacts.find(item => item.id === clipId)!.status).toBe('completed');
    expect(done.state.latestResultVersion).toBeUndefined();

    // Running the stage again without a new confirmation only refreshes the status.
    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');
    expect(client.submitVideo).toHaveBeenCalledTimes(1);
    expect(service.getJob(jobId)!.providerRequests).toHaveLength(1);
    await runner.close();
    db.close();
  });

  it('never re-sends the video after a dropped connection', async () => {
    const { db, repository, service, templates, jobId, clipId } = setupClippedJob();
    confirm(service, jobId, clipId);
    const client = fakeClient([
      { status: 'in_progress', completed: 0, total: 1, results: [] },
      { status: 'completed', completed: 1, total: 1, results: normalizeUploadPostResults([{ platform: 'tiktok', success: true }]) }
    ]);
    client.submitVideo.mockRejectedValueOnce(new Error('socket hang up'));
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');
    expect(client.submitVideo).toHaveBeenCalledTimes(1);
    await runner.close();
    db.close();
  });

  it('keeps the finished clips when the outcome of an upload is unknown', async () => {
    const { db, repository, service, templates, jobId, clipId } = setupClippedJob();
    confirm(service, jobId, clipId);
    const client = fakeClient([{ status: 'not_found', completed: 0, total: null, results: [] }]);
    client.submitVideo.mockRejectedValueOnce(new Error('socket hang up'));
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('failed');
    const job = service.getJob(jobId)!;
    expect(job.status).toBe('completed');
    expect(job.providerRequests[0]!.status).toBe('unknown_remote_acceptance');
    // An unresolved publish must not block signing out of the official services.
    expect(hasPendingPaidCreatorRequests([job])).toBe(false);
    expect(latestStage(service, jobId).errorCode).toBe('creator_provider_resolution_required');
    await runner.close();
    db.close();
  });

  it('lets the user retry the same confirmation after Upload-Post rejected it', async () => {
    const { db, repository, service, templates, jobId, clipId } = setupClippedJob();
    confirm(service, jobId, clipId);
    const client = fakeClient([
      { status: 'completed', completed: 1, total: 1, results: normalizeUploadPostResults([{ platform: 'tiktok', success: true }]) }
    ]);
    client.submitVideo.mockRejectedValueOnce(new UploadPostApiError('upload_post_auth_failed', 'Upload-Post: Invalid API key', 401));
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('failed');
    expect(latestStage(service, jobId).errorCode).toBe('creator_publishing_auth_failed');
    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');
    expect(client.submitVideo).toHaveBeenCalledTimes(2);
    await runner.close();
    db.close();
  });

  it('never submits the same confirmation twice after an ambiguous 5xx, even after a restart', async () => {
    const { db, repository, service, templates, jobId, clipId } = setupClippedJob();
    confirm(service, jobId, clipId);
    const client = fakeClient([{ status: 'not_found', completed: 0, total: null, results: [] }]);
    client.submitVideo.mockRejectedValueOnce(new UploadPostApiError('upload_post_http_error', 'Upload-Post: HTTP 503', 503));
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('failed');
    expect(latestStage(service, jobId).errorCode).toBe('creator_provider_resolution_required');
    expect(service.getJob(jobId)!.providerRequests[0]!.status).toBe('unknown_remote_acceptance');
    expect(client.getStatus).toHaveBeenCalledWith(expect.any(String), expect.any(AbortSignal));

    // Running it again only asks Upload-Post for the request; the file is not re-sent.
    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('failed');
    expect(latestStage(service, jobId).errorCode).toBe('creator_provider_resolution_required');
    expect(client.submitVideo).toHaveBeenCalledTimes(1);
    await runner.close();

    // A restarted daemon (new ledger, runner and executor on the same database) finds the
    // request by its id once Upload-Post knows it, and finishes tracking it.
    const later = fakeClient([
      { status: 'in_progress', completed: 0, total: 2, results: [] },
      { status: 'completed', completed: 2, total: 2, results: normalizeUploadPostResults([{ platform: 'tiktok', success: true }]) }
    ]);
    const restarted = stageRunner(repository, templates, later);
    expect((await restarted.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');
    expect(later.submitVideo).not.toHaveBeenCalled();
    expect(service.getJob(jobId)!.providerRequests).toEqual([expect.objectContaining({ status: 'succeeded' })]);
    await restarted.close();
    db.close();
  });

  it('checks a publish that was interrupted mid-upload instead of sending it again', async () => {
    const { db, repository, service, templates, jobId, clipId } = setupClippedJob();
    const confirmationId = confirm(service, jobId, clipId);
    const ledger = new CreatorProviderRequestLedger(repository);
    const request = ledger.registerBeforeSubmit({
      jobId,
      provider: 'upload-post',
      stageRunId: queuePublish(repository, jobId).id,
      requestKey: socialPublishRequestKey(jobId, confirmationId),
      request: {},
      billingSideEffect: false
    });
    ledger.markSubmitting(request.id);
    const client = fakeClient([
      { status: 'completed', completed: 1, total: 1, results: normalizeUploadPostResults([{ platform: 'tiktok', success: true }]) }
    ]);
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');
    expect(client.submitVideo).not.toHaveBeenCalled();
    expect(client.getStatus).toHaveBeenCalledWith(confirmationId, expect.any(AbortSignal));
    await runner.close();
    db.close();
  });

  it('keeps tracking a request that Upload-Post accepted despite a 5xx answer', async () => {
    const { db, repository, service, templates, jobId, clipId } = setupClippedJob();
    confirm(service, jobId, clipId);
    const client = fakeClient([
      { status: 'processing', completed: 0, total: 1, results: [] },
      { status: 'completed', completed: 1, total: 1, results: normalizeUploadPostResults([{ platform: 'tiktok', success: true }]) }
    ]);
    client.submitVideo.mockRejectedValueOnce(new UploadPostApiError('upload_post_http_error', 'Upload-Post: HTTP 502', 502));
    const runner = stageRunner(repository, templates, client);

    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('succeeded');
    expect(client.submitVideo).toHaveBeenCalledTimes(1);
    expect(service.getJob(jobId)!.providerRequests[0]!.status).toBe('succeeded');
    await runner.close();
    db.close();
  });

  it('does not publish when the clip file is gone', async () => {
    const { db, repository, service, templates, jobId, clipId, videoPath } = setupClippedJob();
    confirm(service, jobId, clipId);
    rmSync(videoPath);
    const client = fakeClient([{ status: 'completed', completed: 0, total: 0, results: [] }]);
    const runner = stageRunner(repository, templates, client);
    expect((await runner.runStageRun(queuePublish(repository, jobId).id)).status).toBe('failed');
    expect(latestStage(service, jobId).errorCode).toBe('creator_stage_input_missing');
    expect(client.submitVideo).not.toHaveBeenCalled();
    expect(service.getJob(jobId)!.providerRequests).toHaveLength(0);
    await runner.close();
    db.close();
  });

  it('is blocked by preflight until Upload-Post is configured', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'social-publish-preflight-'));
    const stage = createAutoClipTemplate().stages.find(item => item.id === 'social-publish')!;
    const preflight = (config: ReturnType<typeof createDefaultCreatorServicesConfig>) => createCreatorPreflight({
      configStore: { read: async () => config },
      readCapabilities: () => createKrillinCreatorServicesCapabilities('win32', 'x64'),
      resourceRoot: join(tempDir, 'runtime'),
      jobsRoot: join(tempDir, 'jobs'),
      executorIds: ['upload-post-publish']
    });
    const { db, service, jobId } = setupClippedJob({ keepTempDir: true });
    const job = service.getJob(jobId)!;

    const missing = await preflight(createDefaultCreatorServicesConfig()).check(job, stage);
    expect(missing.canStart).toBe(false);
    expect(missing.blocked).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'publishing',
      repair: expect.objectContaining({ deepLink: '#/settings?tab=ai-services&section=publishing' })
    })]));

    const ready = await preflight(configured()).check(job, stage);
    expect(ready).toMatchObject({ canStart: true, executionMode: 'remote', blocked: [] });
    db.close();
  });

});

function setupClippedJob(options: { keepTempDir?: boolean } = {}) {
  if (!options.keepTempDir || !tempDir) tempDir = mkdtempSync(join(tmpdir(), 'creator-social-publish-'));
  const db = openRuntimeDatabase(join(tempDir, 'runtime.sqlite'));
  const repository = createCreatorRepository(db);
  const templates = createDefaultCreatorTemplateRegistry();
  const service = createCreatorService({ repository, templates });
  const job = service.createJob({ projectId: 'p1', templateId: 'auto-clip', state: {} });
  const videoPath = join(tempDir, 'short.mp4');
  writeFileSync(videoPath, 'video');
  const clip = repository.insertArtifact({
    jobId: job.id, kind: 'auto_clip_video', status: 'completed', path: videoPath,
    sha256: sha256(videoPath), sourceArtifactIds: [], metadata: { start: 0, end: 30 }
  });
  const current = service.getJob(job.id)!;
  repository.updateJob({ id: job.id, status: 'completed', revision: current.revision, state: current.state });
  return { db, repository, service, templates, jobId: job.id, clipId: clip.id, videoPath };
}

function confirmationInput(clipId: string) {
  return {
    platforms: ['tiktok', 'youtube'],
    title: 'RAG in one minute #Shorts',
    description: 'A 30 second explainer.',
    youtubePrivacy: 'private',
    tiktokPrivacy: 'SELF_ONLY',
    aiGenerated: true,
    clipArtifactId: clipId
  };
}

function confirm(service: ReturnType<typeof createCreatorService>, jobId: string, clipId: string): string {
  const job = service.getJob(jobId)!;
  const confirmed = service.applyAction(jobId, {
    actor: 'user',
    action: 'confirm-social-publish',
    expectedRevision: job.revision,
    input: confirmationInput(clipId)
  }).job;
  return (confirmed.state.socialPublish as { id: string }).id;
}

function queuePublish(repository: ReturnType<typeof createCreatorRepository>, jobId: string) {
  return repository.createStageRun({
    jobId,
    stageId: 'social-publish',
    executor: 'upload-post-publish',
    status: 'queued'
  });
}

function latestStage(service: ReturnType<typeof createCreatorService>, jobId: string) {
  return service.getJob(jobId)!.stages.filter(stage => stage.stageId === 'social-publish').at(-1)!;
}

function stageRunner(
  repository: ReturnType<typeof createCreatorRepository>,
  templates: ReturnType<typeof createDefaultCreatorTemplateRegistry>,
  client: UploadPostClient
) {
  return createCreatorStageRunner({
    repository,
    templates,
    workRoot: join(tempDir, 'jobs'),
    executors: [createUploadPostPublishExecutor({
      configStore: { read: async () => configured() },
      ledger: new CreatorProviderRequestLedger(repository),
      createClient: () => client,
      pollIntervalMs: 0,
      sleep: async () => undefined
    })]
  });
}

function fakeClient(statuses: UploadPostStatus[]) {
  let index = 0;
  return {
    submitVideo: vi.fn(async (request: { requestId: string }) => ({ requestId: request.requestId })),
    getStatus: vi.fn(async () => statuses[Math.min(index++, statuses.length - 1)]!)
  };
}

function configured() {
  const config = createDefaultCreatorServicesConfig();
  config.publishing.uploadPost = { apiKey: 'key-123', profile: 'creator' };
  return config;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}

function multipartFields(body: string): Array<[string, string]> {
  return [...body.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)].map(match => [match[1]!, match[2]!]);
}
