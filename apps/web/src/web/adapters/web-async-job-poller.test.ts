import { afterEach, expect, it, vi } from 'vitest';
import { createWebCreatorService } from './web-creator-service.js';
import { createWebGatewayAccount } from './web-gateway-account.js';
import { generationGateway } from './web-gateway-http.js';
import { WebJobStore } from './web-job-store.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each(['succeeded', 'failed', 'canceled'] as const)('resumes a queued video after reload and records %s without fetching the movie', async state => {
  const store = new WebJobStore(crypto.randomUUID());
  const account = createWebGatewayAccount();
  const requestId = `ocreq_${'f'.repeat(48)}`;
  const events: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/v1/site-events') events.push([init.credentials, JSON.parse(String(init.body))]);
    return Response.json({ account: { id: 'owner' }, models: [] });
  });
  vi.spyOn(generationGateway, 'video').mockResolvedValue({ requestId, state: 'submitting', status: 'queued', progress: null });
  const status = vi.spyOn(generationGateway, 'status').mockResolvedValue({ requestId, state,
    errorCode: state === 'failed' ? 'video_generation_failed' : '' });
  const download = vi.spyOn(generationGateway, 'download').mockResolvedValue(new Response('movie'));
  const first = createWebCreatorService(store, account);
  const job = await first.createJob('video-generation', { prompt: ' lake ', officialModels: { video: 'movie' } });
  const pending = await first.applyAction(job.id, { action: 'run-stage', expectedRevision: 1, input: { stageId: 'generate' } });
  expect(pending.job.stages[0]?.status).toBe('queued');
  await first.applyAction(job.id, { action: 'update-settings', expectedRevision: pending.job.revision, input: { patch: { prompt: 'next draft' } } });
  first.dispose();
  const next = createWebCreatorService(store, account);
  try {
    await vi.waitFor(async () => expect((await store.readJob(job.id)).status).toBe(state === 'succeeded' ? 'completed' : state));
    expect(status).toHaveBeenCalledExactlyOnceWith(requestId);
    const expected = ['web_video_gen_start'];
    if (state !== 'canceled') expected.push(state === 'succeeded' ? 'web_video_gen_done' : 'web_video_gen_failed');
    expect(events).toEqual(expected.map(event => ['omit', { event, page: '/app', target: '' }]));
    expect(download).not.toHaveBeenCalled();
    if (state === 'succeeded') {
      const [artifact] = (await store.readJob(job.id)).artifacts;
      expect(artifact?.metadata.requestId).toBe(requestId);
      expect(artifact?.metadata.prompt).toBe('lake');
      await next.openArtifact(job.id, artifact!.id);
      expect(download).toHaveBeenCalledExactlyOnceWith(requestId);
    }
  } finally { next.dispose(); account.dispose(); }
});
