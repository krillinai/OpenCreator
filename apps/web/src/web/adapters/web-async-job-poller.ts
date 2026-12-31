import type { CreatorJob } from '@opencreator/protocol';
import { applyVideoReceipt } from '../executors/video-executor.js';
import { GatewayError, generationGateway } from './web-gateway-http.js';
import type { WebJobStore } from './web-job-store.js';

export function startVideoPoller(store: WebJobStore, save: (job: CreatorJob) => Promise<void>,
  status = generationGateway.status) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  async function poll(job: CreatorJob) {
    const stage = job.stages.at(-1);
    const id = stage?.progress.videoGenerationResultId;
    if (job.templateId !== 'video-generation' || !stage || typeof id !== 'string' ||
      (stage.status !== 'running' && stage.status !== 'queued')) return;
    try {
      const receipt = await status(id);
      applyVideoReceipt(job, receipt);
    } catch (error) {
      // A session timeout or transient gateway failure must not lose a paid job.
      if (!(error instanceof GatewayError && error.status === 410)) return;
      applyVideoReceipt(job, { requestId: id, state: 'failed', errorCode: error.code });
    }
    if (!stopped) await save(job);
  }
  async function scan() {
    try {
      const { jobs } = await store.listJobs();
      if (!stopped) await Promise.allSettled(jobs.map(poll));
    } catch { /* Retry when IndexedDB is available again. */ }
    if (!stopped) timer = setTimeout(scan, 12_000);
  }
  void scan();
  return () => { stopped = true; clearTimeout(timer); };
}
