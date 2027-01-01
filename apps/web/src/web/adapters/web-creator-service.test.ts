import { afterEach, expect, it, vi } from 'vitest';
import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { createWebCreatorService } from './web-creator-service.js';
import { createWebGatewayAccount } from './web-gateway-account.js';
import { clearCsrfToken, generationGateway } from './web-gateway-http.js';
import { WebJobStore } from './web-job-store.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); clearCsrfToken(); });
const requestId = `ocreq_${'1'.repeat(48)}`;
it('forwards cached translation covers to the history service', async () => {
  const account = createWebGatewayAccount();
  const store = new WebJobStore(crypto.randomUUID());
  const cover = vi.spyOn(store, 'openProjectCover').mockResolvedValue(new Response('thumbnail'));
  const service = createWebCreatorService(store, account);
  try {
    expect(await (await service.openProjectCover('translation')).text()).toBe('thumbnail');
    expect(cover).toHaveBeenCalledWith('translation');
  } finally { service.dispose(); account.dispose(); }
});
it('resumes a video submission after verified payment without changing the reservation key', async () => {
  const account = createWebGatewayAccount();
  const service = createWebCreatorService(new WebJobStore(crypto.randomUUID()), account);
  const keys: string[] = [];
  vi.spyOn(window, 'open').mockReturnValue({ close: vi.fn(), location: { replace: vi.fn() } } as unknown as Window);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (url.endsWith('/me')) return Response.json({ account: { id: 'owner' } });
    if (url.endsWith('/checkout')) return Response.json({ orderId: 'order', url: 'https://checkout.stripe.com/pay' });
    if (url.endsWith('/orders/order')) return Response.json({ order: { id: 'order', status: 'completed' } });
    if (url.endsWith('/summary')) return Response.json({ balance: { availableUnits: '10000000' } });
    if (!url.endsWith('/jobs')) return Response.json({ models: [], plans: [] });
    keys.push(new Headers(init.headers).get('Idempotency-Key')!);
    return keys.length === 1 ? new Response(null, { status: 402 }) : Response.json({ requestId, state: 'submitting' });
  });
  try {
    const job = await service.createJob('video-generation', { prompt: 'sea', officialModels: { video: 'movie' } });
    const result = service.applyAction(job.id, { action: 'run-stage', expectedRevision: 1, input: { stageId: 'generate' } });
    await vi.waitFor(() => expect(service.access.getSnapshot()).toMatchObject({ kind: 'payment', status: 'ready' }));
    const dialog = service.access.getSnapshot();
    if (dialog?.kind !== 'payment') throw new Error('missing_payment');
    await dialog.checkout('starter', 'usd', 'en');
    const channel = new BroadcastChannel('opencreator-billing');
    channel.postMessage({ type: 'order_completed', orderId: 'order' });
    channel.close();
    expect((await result).job.stages[0]?.progress.videoGenerationResultId).toBe(requestId);
    expect(keys).toEqual([expect.any(String), keys[0]]);
  } finally { service.dispose(); account.dispose(); }
});
it('resumes a 401 request with its original key, saves the result and cascades deletes', async () => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
  const database = crypto.randomUUID();
  const store = new WebJobStore(database);
  const account = createWebGatewayAccount();
  const service = createWebCreatorService(store, account);
  const keys: string[] = [];
  const events: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/v1/site-events') {
      events.push([init.credentials, JSON.parse(String(init.body))]);
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (url.endsWith('/me')) return Response.json({ account: { id: 'owner' } });
    if (url.includes('/catalog')) return Response.json({ models: [] });
    expect(url).toBe('/v1/images/generations');
    keys.push(new Headers(init.headers).get('Idempotency-Key')!);
    return keys.length === 1 ? new Response(null, { status: 401 }) : Response.json({ data: [{ b64_json: 'YWJj' }] });
  });
  try {
    const job = await service.createJob('image-generation', { prompt: ' lake ', officialModels: { image: 'test' } });
    await service.applyAction(job.id, { action: 'run-stage', expectedRevision: 1, input: { stageId: 'generate' } });
    await vi.waitFor(() => expect(service.access.getSnapshot()?.kind).toBe('auth'));
    const auth = service.access.getSnapshot();
    if (auth?.kind === 'auth') auth.verify();
    const reopened = new WebJobStore(database);
    await vi.waitFor(async () => expect((await reopened.readJob(job.id)).status).toBe('completed'));
    expect(events).toEqual(['web_image_gen_start', 'web_image_gen_done'].map(event =>
      ['omit', { event, page: '/app', target: '' }]));
    expect(keys).toEqual([expect.any(String), keys[0]]);
    const saved = await reopened.readJob(job.id);
    const result = saved.artifacts.at(-1)!;
    expect(result.metadata.prompt).toBe('lake');
    expect(await (await reopened.openArtifact(job.id, result.id)).text()).toBe('abc');
    const file = new File(['png'], 'lake.png', { type: 'image/png' });
    const ref = await service.uploadReferenceImage(job.id, { file, expectedRevision: saved.revision });
    await service.deleteJob(job.id);
    expect((await reopened.listJobs()).jobs).toHaveLength(0);
    await expect(reopened.openArtifact(job.id, ref.artifact.id)).rejects.toThrow();
    await expect(reopened.openArtifact(job.id, result.id)).rejects.toThrow();
    const count = await new Promise<number>(resolve => {
      const db = indexedDB.open(database);
      db.onsuccess = () => {
        const request = db.result.transaction('blobs').objectStore('blobs').count();
        request.onsuccess = () => { resolve(request.result); db.result.close(); };
      };
    });
    expect(count).toBe(0);
  } finally { service.dispose(); account.dispose(); }
});

it('rechecks a cancel acknowledgement when the job already finished', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ account: { id: 'owner' }, models: [] })));
  vi.spyOn(generationGateway, 'video').mockResolvedValue({ requestId, state: 'submitting', status: 'completed', phase: 'downloading' });
  vi.spyOn(generationGateway, 'cancel').mockResolvedValue({ ok: true });
  vi.spyOn(generationGateway, 'status').mockResolvedValue({ requestId, state: 'succeeded', status: 'completed' });
  const account = createWebGatewayAccount();
  const store = new WebJobStore(crypto.randomUUID());
  const service = createWebCreatorService(store, account);
  try {
    const job = await service.createJob('video-generation', { prompt: 'lake', officialModels: { video: 'movie' } });
    const pending = await service.applyAction(job.id, { action: 'run-stage', expectedRevision: 1, input: { stageId: 'generate' } });
    expect(pending.job.status).toBe('running');
    await expect(service.cancelJob(job.id)).rejects.toThrow('not_cancelable');
    expect(generationGateway.status).toHaveBeenCalledWith(requestId);
    expect((await store.readJob(job.id)).status).toBe('completed');
  } finally { service.dispose(); account.dispose(); }
});

it('reports an image failure once per stage with no job details', async () => {
  const events: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/v1/site-events') events.push(JSON.parse(String(init.body)));
    return Response.json({ account: { id: 'owner' }, models: [] });
  });
  vi.spyOn(generationGateway, 'image').mockRejectedValue(new Error('unavailable'));
  const account = createWebGatewayAccount();
  const store = new WebJobStore(crypto.randomUUID());
  const service = createWebCreatorService(store, account);
  try {
    const job = await service.createJob('image-generation', { prompt: 'lake', candidateCount: 2, officialModels: { image: 'test' } });
    await service.applyAction(job.id, { action: 'run-stage', expectedRevision: 1, input: { stageId: 'generate' } });
    await vi.waitFor(async () => expect((await store.readJob(job.id)).status).toBe('failed'));
    expect(events).toEqual(['web_image_gen_start', 'web_image_gen_failed'].map(event => ({ event, page: '/app', target: '' })));
  } finally { service.dispose(); account.dispose(); }
});
