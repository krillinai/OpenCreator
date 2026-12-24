import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { createDefaultCreatorServicesConfig } from '@opencreator/protocol';
import { afterEach, expect, it, vi } from 'vitest';
import { createCreatorRepository } from '../../src/creator/repository.js';
import { CreatorProviderRequestLedger } from '../../src/creator/provider-requests.js';
import { createGatewayCreatorSource } from '../../src/gateway/creator-service-source.js';
import { openRuntimeDatabase } from '../../src/storage/database.js';

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

async function fixture(firstStatus: 503 | 200 | 202 | 400 | 402 | 'transport_error' | 'proxy_503' = 503, recovery?: {
  lookup?: 'not_found' | 'other_404' | 'unavailable' | 'transport_error';
  resend?: 202 | 'transport_error' | 'first_retry_disconnects';
  waitForOriginalStatus?: Promise<void>;
  retryDelays?: number[];
}) {
  const root = await mkdtemp(join(tmpdir(), 'oc-gateway-transcription-'));
  const db = openRuntimeDatabase(join(root, 'runtime.sqlite'));
  const repository = createCreatorRepository(db);
  const job = repository.createJob({ projectId: 'project', templateId: 'video-translation', templateVersion: 1, status: 'running', state: {} });
  const stage = repository.createStageRun({ jobId: job.id, stageId: 'subtitle', executor: 'krillin', status: 'running' });
  const manual = createDefaultCreatorServicesConfig();
  const transcript = { text: 'Hello', language: 'en', segments: [{ start: 0, end: 1, text: 'Hello' }] };
  let originalState: 'reserved' | 'outcome_unknown' | 'waiting_upstream' | 'succeeded' | 'failed' = 'outcome_unknown';
  let originalBillingState: 'reconciling' | 'released' = 'reconciling';
  let originalErrorCode: string | undefined;
  let resultExpired = false;
  let accountId = 'a';
  let gatewayBase = 'https://gateway.example/v1';
  let lookup = recovery?.lookup;
  const postedKeys: string[] = [];
  const rejected = firstStatus === 400 || firstStatus === 402;
  const firstCode = firstStatus === 402 ? 'credits_insufficient' : firstStatus === 400 ? 'invalid_request' : 'request_outcome_unknown';
  const originalId = () => `ocreq_${createHash('sha256').update(`a:${postedKeys[0]}`).digest('hex').slice(0, 48)}`;
  const fetcher = vi.fn<typeof fetch>(async (url, options) => {
    if (options?.method === 'POST') {
      const key = new Headers(options.headers).get('idempotency-key')!;
      postedKeys.push(key);
      const id = `ocreq_${createHash('sha256').update(`a:${key}`).digest('hex').slice(0, 48)}`;
      if (postedKeys.length === 1) {
        if (firstStatus === 'transport_error') throw new TypeError('offline POST disconnected');
        if (firstStatus === 'proxy_503') return new Response('Proxy unavailable', { status: 503 });
        if (firstStatus === 200) {
          originalState = 'succeeded';
          return Response.json(transcript, { headers: { 'X-Request-ID': id } });
        }
        return Response.json(firstStatus === 202 ? { requestId: id, state: 'outcome_unknown' } : { error: { code: firstCode } },
          { status: firstStatus, headers: rejected ? {} : { 'X-Request-ID': id } });
      }
      if (recovery?.resend === 'first_retry_disconnects' && postedKeys.length === 2) {
        lookup = 'transport_error';
        throw new TypeError('offline resend disconnected');
      }
      if (recovery?.resend === 'transport_error') {
        throw new TypeError('offline resend disconnected');
      }
      if (recovery?.resend === 202) {
        lookup = undefined;
        originalState = 'waiting_upstream';
        return Response.json({ requestId: id, state: originalState }, { status: 202, headers: { 'X-Request-ID': id } });
      }
      if (id === originalId()) {
        lookup = undefined;
        originalState = 'succeeded';
      }
      return Response.json(transcript, { headers: { 'X-Request-ID': id } });
    }
    if (String(url).endsWith('/result')) {
      const headers = { 'X-Request-ID': originalId() };
      if (resultExpired) return Response.json({ error: { code: 'result_expired' } }, { status: 410, headers });
      if (originalErrorCode === 'upstream_rejected') {
        return Response.json({ error: { code: 'upstream_rejected', upstreamStatus: 429 } }, { status: 429, headers });
      }
      return Response.json(transcript, { headers });
    }
    const id = String(url).split('/').at(-1)!;
    if (id === originalId()) {
      if (recovery?.waitForOriginalStatus) await recovery.waitForOriginalStatus;
      if (lookup === 'transport_error') throw new TypeError('offline GET disconnected');
      if (lookup === 'other_404') return new Response('Not Found', { status: 404 });
      if (lookup === 'unavailable') return Response.json({ error: { code: 'request_not_found' } }, { status: 503 });
      if (rejected || lookup === 'not_found') return Response.json({ error: { code: 'request_not_found' } }, { status: 404 });
    }
    return Response.json({ requestId: id, state: id === originalId() ? originalState : 'succeeded', errorCode: originalErrorCode,
      billingState: id === originalId() ? originalState === 'succeeded' ? 'settled' : originalBillingState : 'settled' });
  });
  const source = createGatewayCreatorSource({ ledger: new CreatorProviderRequestLedger(repository), readStageRun: repository.getStageRun,
    videoTranscriptionRetryDelays: recovery?.retryDelays ?? [],
    readJobTemplateId: () => job.templateId,
    readJobBinding: () => ({ source: 'gateway', accountId: 'a', bindingVersion: 'a:1', models: { transcription: 'whisper-1' }, capabilities: { transcription: ['subtitle_timestamps'] } }),
    account: {
      peekState: () => ({ source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: accountId, email: 'a@example.test', verified: true }, bindingVersion: 'a:1', models: [], activationError: null }),
      modelCredentials: async () => ({ accountId, transport: 'gateway', modelKey: 'offline-key', keyVersion: '1', bindingVersion: 'a:1', baseUrl: gatewayBase, defaults: { transcription: 'whisper-1' }, models: [] })
    },
    manual: { read: async () => manual, write: async value => value, reset: async () => manual },
    getLocalOrigin: () => 'http://127.0.0.1:39999', fetcher
  });
  const server = Fastify();
  await source.register(server);
  cleanup.push(async () => { await source.revoke(); await server.close(); db.close(); await rm(root, { recursive: true, force: true }); });
  const submitTranscription = async (audio = 'offline-audio') => {
    const config = await source.store.read();
    const form = new FormData();
    form.set('model', 'whisper-1');
    form.set('response_format', 'verbose_json');
    form.set('file', new Blob([audio], { type: 'audio/wav' }), 'segment.wav');
    const request = new Request('http://localhost', { method: 'POST', body: form });
    return server.inject({ method: 'POST', url: '/internal/krillin-llm/gateway/v1/audio/transcriptions',
      headers: { Authorization: `Bearer ${config.transcription.openai.apiKey}`, 'Content-Type': request.headers.get('content-type')! },
      payload: Buffer.from(await request.arrayBuffer()) });
  };
  const runTranscriptionStage = <T>(stageId: string, work: () => Promise<T>) => source.runForJob(job.id, stageId, work);
  const transcribe = (stageId = stage.id) => runTranscriptionStage(stageId, submitTranscription);
  const retryStage = (parent = stage.id) => repository.createStageRun({ jobId: job.id, stageId: 'subtitle', executor: 'krillin', status: 'running',
    progress: { resumedFromStageRunId: parent } });
  return { repository, job, stage, transcribe, runTranscriptionStage, submitTranscription, retryStage, postedKeys, fetcher, originalId,
    setLookup: (value: typeof lookup) => { lookup = value; },
    setGateway: (value: string) => { gatewayBase = value; },
    setAccount: (value: string) => { accountId = value; },
    expireResult: () => { resultExpired = true; },
    setOriginalState: (state: typeof originalState, billing: typeof originalBillingState = 'reconciling', code?: string) => {
      originalState = state; originalBillingState = billing; originalErrorCode = code;
    } };
}

it('transcribes distinct segments in one subtitle run while the first receipt is still being reconciled', async () => {
  let releaseOriginalStatus!: () => void;
  const originalStatus = new Promise<void>(resolve => { releaseOriginalStatus = resolve; });
  const f = await fixture(200, { waitForOriginalStatus: originalStatus });

  await f.runTranscriptionStage(f.stage.id, async () => {
    try {
      const first = await f.submitTranscription('first audio segment');
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({ text: 'Hello' });
      expect(f.repository.listProviderRequests(f.job.id)).toMatchObject([
        { remoteTaskId: f.originalId(), status: 'waiting_remote' }
      ]);

      const second = await f.submitTranscription('second audio segment');
      expect(second.statusCode).toBe(200);
      expect(second.json()).toMatchObject({ text: 'Hello' });
      expect(f.postedKeys).toHaveLength(2);
      expect(f.postedKeys[0]).not.toBe(f.postedKeys[1]);
    } finally {
      releaseOriginalStatus();
    }
  });

  expect(f.repository.listProviderRequests(f.job.id)).toMatchObject([
    { stageRunId: f.stage.id, status: 'succeeded' },
    { stageRunId: f.stage.id, status: 'succeeded' }
  ]);
});

it('resends the same transcription once if the first POST disconnects and the gateway has no request', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found' });
  const result = await f.transcribe();
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toEqual([f.postedKeys[0], f.postedKeys[0]]);
  const [first, status, resend] = f.fetcher.mock.calls;
  expect(status).toEqual([`https://gateway.example/v1/requests/${f.originalId()}`, expect.objectContaining({ method: 'GET' })]);
  expect(resend?.[0]).toBe(first?.[0]);
  expect(resend?.[1]?.body).toBe(first?.[1]?.body);
  expect(new Headers(resend?.[1]?.headers).get('authorization')).toBe(new Headers(first?.[1]?.headers).get('authorization'));
});

it('recovers after a non-JSON proxy 503 if the gateway confirms the request is missing', async () => {
  const f = await fixture('proxy_503', { lookup: 'not_found' });
  expect((await f.transcribe()).json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toEqual(Array(2).fill(f.postedKeys[0]));
});

it('recovers a finished transcription without resending after a lost response', async () => {
  const f = await fixture('transport_error');
  f.setOriginalState('succeeded');
  const result = await f.transcribe();
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toHaveLength(1);
});

it('does not resend when the gateway has already reserved the original request', async () => {
  const f = await fixture('transport_error');
  f.setOriginalState('reserved');
  const result = await f.transcribe();
  expect(result.statusCode).toBe(409);
  expect(result.json()).toMatchObject({ error: { code: 'request_outcome_unknown' } });
  expect(f.postedKeys).toHaveLength(1);
});

it('treats a same-key resend receipt as pending rather than as subtitles', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 202 });
  const result = await f.transcribe();
  expect(result.statusCode).toBe(409);
  expect(result.json()).toMatchObject({ error: { code: 'request_outcome_unknown' } });
  expect(f.postedKeys).toEqual([f.postedKeys[0], f.postedKeys[0]]);
  f.setOriginalState('succeeded');
  expect((await f.transcribe(f.retryStage().id)).json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toHaveLength(2);
});

it('is able to resume with the original key when both the first POST and its first resend disconnect', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 'first_retry_disconnects' });
  expect((await f.transcribe()).statusCode).toBe(409);
  expect(f.postedKeys).toEqual([f.postedKeys[0], f.postedKeys[0]]);
  f.setLookup('not_found');
  const result = await f.transcribe(f.retryStage().id);
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toEqual(Array(3).fill(f.postedKeys[0]));
});

it.each(['other_404', 'unavailable', 'transport_error'] as const)('does not resend when the status check returns %s', async lookup => {
  const f = await fixture('transport_error', { lookup });
  expect((await f.transcribe()).statusCode).toBe(409);
  expect((await f.transcribe(f.retryStage().id)).statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(1);
});

it('logs the gateway transcription decision for an accepted pending request', async () => {
  const f = await fixture(202);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect((await f.transcribe()).statusCode).toBe(409);
    expect(warn).toHaveBeenCalledWith(JSON.stringify({
      event: 'gateway_transcription_reconciliation',
      gatewayRequestId: `ocreq_${createHash('sha256').update(`a:${f.postedKeys[0]}`).digest('hex').slice(0, 48)}`,
      initialStatus: 202,
      resolution: 'pending',
      publicCode: 'accepted'
    }));
  } finally {
    warn.mockRestore();
  }
});

it.each([503, 202] as const)('keeps an uncertain transcription from HTTP %i on its original request and recovers its result', async status => {
  const f = await fixture(status);
  expect((await f.transcribe()).statusCode).toBe(409);
  expect((await f.transcribe()).statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(1);
  f.setOriginalState('succeeded');
  const result = await f.transcribe(f.retryStage().id);
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toHaveLength(1);
});

it('uses a new request identity only after a confirmed rate-limit rejection is released', async () => {
  const f = await fixture();
  expect((await f.transcribe()).statusCode).toBe(409);
  f.setOriginalState('failed', 'reconciling');
  const retry = f.retryStage();
  expect((await f.transcribe(retry.id)).statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(1);
  f.setOriginalState('failed', 'released', 'upstream_rejected');
  const result = await f.transcribe(retry.id);
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toHaveLength(2);
  expect(f.postedKeys[1]).not.toBe(f.postedKeys[0]);
});

it.each([[400, 'invalid_request'], [402, 'credits_insufficient']] as const)('preserves HTTP %i and reuses the original identity only on a new stage', async (status, code) => {
  const f = await fixture(status);
  const rejection = await f.transcribe();
  expect(rejection.statusCode).toBe(status);
  expect(rejection.json()).toMatchObject({ error: { code } });
  expect(f.postedKeys).toHaveLength(1);
  const result = await f.transcribe(f.retryStage().id);
  expect(result.statusCode).toBe(200);
  expect(f.postedKeys).toHaveLength(2);
  expect(f.postedKeys[1]).toBe(f.postedKeys[0]);
});

it('does not create another attempt after reconciliation releases a request whose execution is unknown', async () => {
  const f = await fixture();
  expect((await f.transcribe()).statusCode).toBe(409);
  f.setOriginalState('failed', 'released', 'request_outcome_unknown');
  expect((await f.transcribe(f.retryStage().id)).statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(1);
});

it('keeps the replay budget across resumed stages and never uses a different key for a missing request', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 'transport_error' });
  expect((await f.transcribe()).json()).toMatchObject({ error: { code: 'transcription_submission_unconfirmed' } });
  const retry = f.retryStage();
  expect((await f.transcribe(retry.id)).statusCode).toBe(503);
  expect((await f.transcribe(f.retryStage(retry.id).id)).statusCode).toBe(503);
  expect(f.postedKeys).toEqual(Array(3).fill(f.postedKeys[0]));
  expect(f.repository.readTranscriptionRecovery(f.repository.listProviderRequests(f.job.id)[0]!.id).replays).toBe(2);
});

it('allows one additional same-key replay when the user retries an unconfirmed submission', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 'transport_error' });
  expect((await f.transcribe()).statusCode).toBe(503);
  expect(f.postedKeys).toHaveLength(3);
  f.repository.updateStageRun({ id: f.stage.id, status: 'failed', errorCode: 'audio_transcription_submission_unconfirmed' });
  expect((await f.transcribe(f.retryStage().id)).statusCode).toBe(503);
  expect((await f.transcribe(f.retryStage().id)).statusCode).toBe(503);
  expect(f.postedKeys).toEqual(Array(4).fill(f.postedKeys[0]));
});

it('shares a single recovery when the same unfinished segment is requested concurrently', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 'first_retry_disconnects' });
  expect((await f.transcribe()).statusCode).toBe(409);
  f.setLookup('not_found');
  const retry = f.retryStage();
  const [first, second] = await f.runTranscriptionStage(retry.id,
    () => Promise.all([f.submitTranscription(), f.submitTranscription()]));
  expect(first.json()).toMatchObject({ text: 'Hello' });
  expect(second.json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toEqual(Array(3).fill(f.postedKeys[0]));
});

it('keeps an accepted request read-only even if a later lookup returns request_not_found', async () => {
  const f = await fixture(202);
  expect((await f.transcribe()).statusCode).toBe(409);
  f.setLookup('not_found');
  expect((await f.transcribe(f.retryStage().id)).statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(1);
});

it('does not replay against a different account or gateway URL', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 'transport_error' });
  expect((await f.transcribe()).statusCode).toBe(503);
  f.setAccount('b');
  await expect(f.transcribe(f.retryStage().id)).rejects.toMatchObject({ code: 'task_source_mismatch' });
  f.setAccount('a');
  f.setGateway('https://other-gateway.example/v1');
  expect((await f.transcribe(f.retryStage().id)).json()).toMatchObject({ error: { code: 'task_source_mismatch' } });
  expect(f.postedKeys).toHaveLength(3);
  expect(f.fetcher.mock.calls.every(([url]) => String(url).startsWith('https://gateway.example/'))).toBe(true);
});

it('does not replay a pending receipt with a different audio fingerprint', async () => {
  const f = await fixture('transport_error', { lookup: 'not_found', resend: 'first_retry_disconnects' });
  expect((await f.transcribe()).statusCode).toBe(409);
  f.setLookup('not_found');
  const result = await f.runTranscriptionStage(f.retryStage().id, () => f.submitTranscription('different segment contents'));
  expect(result.statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(2);
});

it('finds the existing result on a later probe without posting again', async () => {
  const f = await fixture(202, { retryDelays: [10] });
  const fetch = f.fetcher.getMockImplementation()!;
  f.fetcher.mockImplementationOnce(fetch).mockImplementationOnce(async (url, options) => {
    const status = await fetch(url, options);
    f.setOriginalState('succeeded');
    return status;
  });
  expect((await f.transcribe()).json()).toMatchObject({ text: 'Hello' });
  expect(f.postedKeys).toHaveLength(1);
});

it('reports an expired stored result without submitting or charging again', async () => {
  const f = await fixture(202);
  f.setOriginalState('succeeded');
  f.expireResult();
  const response = await f.transcribe();
  expect(response.statusCode).toBe(410);
  expect(response.json()).toMatchObject({ error: { code: 'transcription_result_expired' } });
  expect(f.postedKeys).toHaveLength(1);
});

it.each(['outcome_unknown', 'waiting_upstream', 'failed'] as const)('blocks an unrelated stage while transcription is %s and not released', async state => {
  const f = await fixture();
  f.setOriginalState(state);
  expect((await f.transcribe()).statusCode).toBe(409);
  if (state === 'failed') expect((await f.transcribe(f.retryStage().id)).statusCode).toBe(409);
  const unrelated = f.repository.createStageRun({ jobId: f.job.id, stageId: 'subtitle', executor: 'krillin', status: 'running' });
  expect((await f.transcribe(unrelated.id)).statusCode).toBe(409);
  expect(f.postedKeys).toHaveLength(1);
});
