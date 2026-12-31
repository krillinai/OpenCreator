import { afterEach, expect, it, vi } from 'vitest';
import { createWebCreatorService } from './web-creator-service.js';
import { createWebGatewayAccount } from './web-gateway-account.js';
import { generationGateway } from './web-gateway-http.js';
import { WebJobStore } from './web-job-store.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each(['succeeded', 'failed', 'canceled'])('resumes a queued video after reload and records %s without fetching the movie', async state => {
  const store = new WebJobStore(crypto.randomUUID());
  const account = createWebGatewayAccount();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ account: { id: 'owner' }, models: [] })));
  vi.spyOn(generationGateway, 'video').mockResolvedValue({ requestId: 'remote', state: 'waiting_upstream', status: 'queued' });
  const status = vi.spyOn(generationGateway, 'status').mockResolvedValue({ requestId: 'remote', state });
  const download = vi.spyOn(generationGateway, 'download').mockResolvedValue(new Response('movie'));
  const first = createWebCreatorService(store, account);
  const job = await first.createJob('video-generation', { prompt: 'lake', officialModels: { video: 'movie' } });
  const pending = await first.applyAction(job.id, { action: 'run-stage', expectedRevision: 1, input: { stageId: 'generate' } });
  expect(pending.job.stages[0]?.status).toBe('queued');
  first.dispose();
  const next = createWebCreatorService(store, account);
  try {
    await vi.waitFor(async () => expect((await store.readJob(job.id)).status).toBe(state === 'succeeded' ? 'completed' : state));
    expect(status).toHaveBeenCalledExactlyOnceWith('remote');
    expect(download).not.toHaveBeenCalled();
    if (state === 'succeeded') {
      const [artifact] = (await store.readJob(job.id)).artifacts;
      expect(artifact?.metadata.requestId).toBe('remote');
      await next.openArtifact(job.id, artifact!.id);
      expect(download).toHaveBeenCalledExactlyOnceWith('remote');
    }
  } finally { next.dispose(); account.dispose(); }
});
