import type { CreatorActionRequest, CreatorArtifact, CreatorEventEnvelope, CreatorJob, CreatorStageRun } from '@opencreator/protocol';
import { createImageExecutor, validateReference } from '../executors/image-executor.js';
import { applyVideoReceipt, submitVideo, uploadVideoReference, videoQuote } from '../executors/video-executor.js';
import { trackEvent } from '../engine/ui/telemetry.js';
import { startVideoPoller } from './web-async-job-poller.js';
import { generationGateway, GatewayError } from './web-gateway-http.js';
import type { WebGatewayAccountService } from './web-gateway-account.js';
import { webProjectId, type WebJobStore } from './web-job-store.js';
import { createPaywallBridge } from './web-paywall-bridge.js';

type Tool = 'image-generation' | 'video-generation';
type Listener = (event: CreatorEventEnvelope) => void;
const now = () => new Date().toISOString();

function trackGeneration(job: CreatorJob, event: 'start' | 'done' | 'failed') {
  const kind = job.templateId === 'image-generation' ? 'image' : 'video';
  trackEvent(job.stages.at(-1)!.id, `web_${kind}_gen_${event}`, '');
}

export function pendingGeneration(templateId: Tool): CreatorJob {
  return {
    id: `pending:${webProjectId}:${templateId}`, projectId: webProjectId, templateId,
    templateVersion: templateId === 'image-generation' ? 2 : 1, revision: 0, status: 'draft',
    state: templateId === 'video-generation' ? { videoServiceSource: 'gateway' } : {},
    agentThreadId: null, artifacts: [], activities: [], stages: [], providerRequests: [],
    createdAt: now(), updatedAt: now()
  };
}

function imageArtifact(job: CreatorJob, blob: Blob, fileName: string, candidate?: number): CreatorArtifact {
  const version = candidate ? job.stages.length : job.artifacts.length + 1;
  const prompt = typeof job.state.prompt === 'string' ? job.state.prompt.trim() : '';
  return {
    id: crypto.randomUUID(), jobId: job.id, kind: candidate ? 'generated_image' : 'reference_image',
    version, status: 'completed', path: fileName, scopeKey: null, inputFingerprint: null, sha256: null,
    sourceArtifactIds: [], createdAt: now(), metadata: { fileName, mimeType: blob.type, bytes: blob.size,
      ...(candidate ? { candidate, resultVersion: version } : {}), ...(candidate && prompt ? { prompt } : {}) }
  };
}

export function createWebCreatorService(store: WebJobStore, account: WebGatewayAccountService) {
  const access = createPaywallBridge();
  const listeners = new Map<string, Set<Listener>>();
  async function resume<T>(key: string, work: () => Promise<T>) {
    const accountId = (await account.getState()).account?.id ?? '';
    return access.resume(work, { taskId: key, accountId, stage: 'preflight',
      flush: async () => {}, onBalance: () => { void account.getSummary?.().catch(() => undefined); } });
  }
  const executeImages = createImageExecutor((body, key) =>
    resume(key.split(':')[0]!, () => generationGateway.image(body, key)));

  async function save(job: CreatorJob, files?: Map<string, Blob>) {
    job.revision++;
    job.updatedAt = now();
    await store.writeGeneration(job, files);
    for (const notify of listeners.get(job.id) ?? []) notify({
      id: crypto.randomUUID(), kind: 'snapshot_changed', jobId: job.id,
      revision: job.revision, createdAt: job.updatedAt, payload: {}
    });
  }
  async function saveResult(job: CreatorJob, files?: Map<string, Blob>) {
    await save(job, files);
    if (job.status === 'completed') trackGeneration(job, 'done');
    if (job.status === 'failed') trackGeneration(job, 'failed');
  }
  let dismissed = false;
  const unsubscribe = account.subscribe((state) => { if (state.authState === 'signed_in') dismissed = false; });
  const stop = startVideoPoller(store, saveResult, async id => {
    if (dismissed) return generationGateway.status(id);
    try {
      return await resume(id, () => generationGateway.status(id));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') dismissed = true;
      throw error;
    }
  });

  async function getJob(id: string) {
    const job = await store.readJob(id);
    if (!['image-generation', 'video-generation'].includes(job.templateId)) throw new Error('invalid_template');
    return { job };
  }

  async function run(job: CreatorJob, stage: CreatorStageRun) {
    const files = new Map<string, Blob>();
    try {
      const ref = job.state.referenceImageArtifactId;
      const reference = typeof ref === 'string' ? await (await store.openArtifact(job.id, ref)).blob() : undefined;
      if (job.templateId === 'video-generation') {
        const receipt = await resume(stage.id, () => submitVideo(job.state, stage.id, reference));
        applyVideoReceipt(job, receipt);
      } else {
        const { images, partial } = await executeImages(job.state, stage.id, reference);
        images.forEach((blob, i) => {
          const name = `OpenCreator-image-${stage.attempt}-${i + 1}.${blob.type.split('/')[1]}`;
          const artifact = imageArtifact(job, blob, name, i + 1);
          files.set(artifact.id, blob);
          job.artifacts.push(artifact);
        });
        job.state.resultVersion = stage.attempt;
        job.status = partial ? 'failed' : 'completed';
        stage.status = partial ? 'failed' : 'succeeded';
        stage.errorCode = partial ? 'partial_generation' : null;
        stage.progress = { percent: 100 };
      }
    } catch (error) {
      job.status = stage.status = error instanceof DOMException && error.name === 'AbortError' ? 'canceled' : 'failed';
      stage.errorCode = error instanceof GatewayError ? error.code : 'generation_failed';
    }
    if (job.status !== 'running') {
      stage.finishedAt = now();
      stage.dispatchStatus = 'finished';
    }
    await saveResult(job, files);
  }

  return {
    access, getJob, videoQuote,
    dispose() { stop(); unsubscribe(); listeners.clear(); access.dispose(); },
    subscribeJobEvents(id: string, listener: Listener) {
      const group = listeners.get(id) ?? new Set<Listener>();
      listeners.set(id, group);
      group.add(listener);
      return { close() { group.delete(listener); if (!group.size) listeners.delete(id); } };
    },
    async createJob(tool: Tool, state: CreatorJob['state']) {
      const job = pendingGeneration(tool);
      job.id = crypto.randomUUID();
      Object.assign(job.state, state);
      await save(job);
      return job;
    },
    async applyAction(id: string, request: CreatorActionRequest) {
      const { job } = await getJob(id);
      if (job.revision !== request.expectedRevision) throw new Error('revision_conflict');
      if (request.action === 'update-settings') {
        Object.assign(job.state, request.input.patch);
        await save(job);
      } else if (request.action === 'run-stage' && request.input.stageId === 'generate' && job.status !== 'running') {
        const stage: CreatorStageRun = {
          id: crypto.randomUUID(), jobId: id, stageId: 'generate', executor: 'web', status: 'running',
          dispatchStatus: 'claimed', attempt: job.stages.length + 1, claimOwner: null, claimExpiresAt: null,
          idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: { percent: 0 },
          startedAt: now(), finishedAt: null, errorCode: null, errorMessage: null
        };
        job.stages.push(stage);
        job.status = 'running';
        await save(job);
        trackGeneration(job, 'start');
        if (job.templateId === 'image-generation') {
          const snapshot = structuredClone(job);
          void run(snapshot, snapshot.stages.at(-1)!).catch(async () => {
            const pending = await store.readJob(id);
            const latest = pending.stages.at(-1);
            if (!latest || latest.id !== stage.id || pending.status !== 'running') return;
            pending.status = latest.status = 'failed';
            latest.errorCode = 'image_storage_failed';
            latest.finishedAt = now();
            latest.dispatchStatus = 'finished';
            await saveResult(pending);
          }).catch(() => { /* The draft was deleted or storage is unavailable. */ });
        } else await run(job, stage);
      } else throw new Error('unsupported_action');
      return { job, receipt: { actor: 'user' as const, action: request.action, summary: '',
        affectedArtifacts: [], newRevision: job.revision, createdAt: job.updatedAt } };
    },
    async uploadReferenceImage(id: string, input: { file: File; expectedRevision: number }) {
      const { job } = await getJob(id);
      if (job.revision !== input.expectedRevision) throw new Error('revision_conflict');
      validateReference(input.file, job.templateId === 'video-generation');
      const artifact = imageArtifact(job, input.file, input.file.name);
      job.artifacts.push(artifact);
      job.state.referenceImageArtifactId = artifact.id;
      await save(job, new Map([[artifact.id, input.file]]));
      return { job, artifact, deduplicated: false };
    },
    uploadVideoReference(file: File) {
      const key = crypto.randomUUID();
      return resume(key, () => uploadVideoReference(file, key));
    },
    async cancelJob(id: string) {
      const { job } = await getJob(id);
      const stage = job.stages.at(-1);
      const remote = stage?.progress.videoGenerationResultId;
      if (job.status !== 'running' || !stage || typeof remote !== 'string') throw new Error('not_cancelable');
      const ack = await resume(id, () => generationGateway.cancel(remote, `${stage.id}:cancel`));
      if (!ack.ok) throw new Error('not_cancelable');
      // The gateway also acknowledges requests that finished before cancellation.
      const receipt = await resume(id, () => generationGateway.status(remote));
      applyVideoReceipt(job, receipt);
      await saveResult(job);
      if (receipt.state !== 'canceled') throw new Error('not_cancelable');
      return { job, stage, control: 'canceled' as const };
    },
    async openArtifact(id: string, artifactId: string) {
      const job = await store.readJob(id);
      const video = job.artifacts.find(item => item.id === artifactId && item.kind === 'generated_video');
      const remote = video?.metadata.requestId;
      if (typeof remote === 'string') return resume(id, () => generationGateway.download(remote));
      return store.openArtifact(id, artifactId);
    },
    listJobs: store.listJobs.bind(store), deleteJob: store.deleteJob.bind(store),
    openProjectCover: store.openProjectCover.bind(store),
    async runAgentTurn(): Promise<never> { throw new Error('agent_unavailable'); }
  };
}
