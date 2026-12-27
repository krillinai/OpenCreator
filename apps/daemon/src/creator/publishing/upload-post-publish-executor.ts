import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type {
  CreatorJson,
  CreatorProviderRequest,
  SocialPublishConfirmation,
  SocialPublishResult
} from '@opencreator/protocol';
import type { CreatorServicesConfigStore } from '../../creator-services/config-store.js';
import type { CreatorExecutor } from '../executor.js';
import { CreatorExecutorError } from '../executor.js';
import type { CreatorProviderRequestLedger } from '../provider-requests.js';
import {
  findPublishableClip,
  readSocialPublishConfirmation,
  socialPublishRequestKey,
  uploadPostPublishExecutorId
} from './social-publish.js';
import {
  createUploadPostClient,
  UploadPostApiError,
  type UploadPostClient,
  type UploadPostStatus
} from './upload-post-client.js';

const provider = 'upload-post';
const finalStatuses = new Set(['completed', 'failed']);

export function createUploadPostPublishExecutor(input: {
  configStore: Pick<CreatorServicesConfigStore, 'read'>;
  ledger: CreatorProviderRequestLedger;
  createClient?: (config: { apiKey: string; proxy: string }) => UploadPostClient;
  pollIntervalMs?: number;
  waitTimeoutMs?: number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => Date;
}): CreatorExecutor {
  const pollIntervalMs = input.pollIntervalMs ?? 10_000;
  const waitTimeoutMs = input.waitTimeoutMs ?? 10 * 60_000;
  const sleep = input.sleep ?? ((ms: number, signal: AbortSignal) => delay(ms, undefined, { signal }));
  const now = input.now ?? (() => new Date());

  return {
    id: uploadPostPublishExecutorId,
    async run(stage) {
      const confirmation = readSocialPublishConfirmation(stage.job.state.socialPublish);
      if (confirmation === undefined) {
        throw new CreatorExecutorError(
          'creator_social_publish_confirmation_required',
          'Publishing requires a confirmation from the user'
        );
      }
      const clip = findPublishableClip(stage.job.artifacts, confirmation.clipArtifactId);
      if (clip === undefined) {
        throw new CreatorExecutorError('creator_stage_input_missing', 'The confirmed clip is unavailable');
      }
      const config = await input.configStore.read();
      const { apiKey, profile } = config.publishing.uploadPost;
      if (apiKey.trim().length === 0 || profile.trim().length === 0) {
        throw new CreatorExecutorError(
          'creator_publishing_config_missing',
          'Configure the Upload-Post API key and profile in AI Services → Publishing'
        );
      }
      const client = (input.createClient ?? createUploadPostClient)({ apiKey, proxy: config.proxy });
      const total = confirmation.platforms.length;
      const requestKey = socialPublishRequestKey(stage.job.id, confirmation.id);
      const previous = input.ledger.findLatest(provider, requestKey);
      let ledgerId: string;
      if (previous === undefined || previous.status === 'registered' || previous.status === 'failed') {
        // Nothing left this machine, or Upload-Post definitively rejected the request.
        ledgerId = input.ledger.registerBeforeSubmit({
          jobId: stage.job.id,
          provider,
          stageRunId: stage.stageRun.id,
          requestKey,
          // The profile is left out on purpose: after a rejection the user may fix it
          // in the settings and retry the same confirmation.
          request: {
            requestId: confirmation.id,
            platforms: confirmation.platforms,
            title: confirmation.title,
            description: confirmation.description,
            youtubePrivacy: confirmation.youtubePrivacy,
            tiktokPrivacy: confirmation.tiktokPrivacy,
            aiGenerated: confirmation.aiGenerated,
            clipArtifactId: clip.id
          },
          billingSideEffect: false
        }).id;
        input.ledger.markSubmitting(ledgerId);
        stage.reportProgress({ phase: 'uploading', percent: 5, completed: 0, failed: 0, total, ledgerId });
        await submit(input.ledger, ledgerId, client, { confirmation, profile, videoPath: clip.path, signal: stage.signal });
      } else {
        // This confirmation was already sent, so running the stage again only resumes
        // tracking it. The file is never sent twice for one confirmation.
        ledgerId = previous.id;
        if (previous.status !== 'succeeded') {
          await resolveByRequestId(input.ledger, previous, client, confirmation.id, stage.signal);
        }
      }

      const status = await waitForResult(client, confirmation.id, {
        signal: stage.signal,
        pollIntervalMs,
        deadline: Date.now() + waitTimeoutMs,
        sleep,
        onProgress(current) {
          stage.reportProgress({
            phase: 'publishing',
            percent: Math.min(95, 10 + Math.round((current.completed / Math.max(1, total)) * 85)),
            completed: current.completed,
            failed: current.results.filter(result => result.status === 'failed').length,
            total,
            ledgerId
          });
        }
      });
      if (previous?.status !== 'succeeded') input.ledger.markSucceeded(ledgerId);

      const result: SocialPublishResult = {
        provider,
        confirmationId: confirmation.id,
        requestId: confirmation.id,
        clipArtifactId: clip.id,
        status: summarize(status),
        platforms: confirmation.platforms,
        results: status.results,
        finishedAt: now().toISOString()
      };
      const path = join(stage.workdir, 'social-publish.json');
      await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
      const failed = status.results.filter(item => item.status === 'failed').length;
      return {
        outputs: [{
          kind: 'social_publish_result',
          status: 'completed',
          path,
          sourceArtifactIds: [clip.id],
          metadata: {
            fileName: 'social-publish.json',
            mimeType: 'application/json',
            provider,
            requestId: confirmation.id,
            confirmationId: confirmation.id,
            clipArtifactId: clip.id,
            publishStatus: result.status,
            results: status.results as unknown as CreatorJson,
            ledgerId
          }
        }],
        progress: {
          phase: 'completed',
          percent: 100,
          completed: status.results.length - failed,
          failed,
          total,
          ledgerId
        }
      };
    }
  };
}

async function submit(
  ledger: CreatorProviderRequestLedger,
  ledgerId: string,
  client: UploadPostClient,
  request: { confirmation: SocialPublishConfirmation; profile: string; videoPath: string; signal: AbortSignal }
): Promise<void> {
  const { confirmation, signal } = request;
  try {
    await client.submitVideo({
      requestId: confirmation.id,
      profile: request.profile,
      platforms: confirmation.platforms,
      videoPath: request.videoPath,
      title: confirmation.title,
      description: confirmation.description,
      youtubePrivacy: confirmation.youtubePrivacy,
      tiktokPrivacy: confirmation.tiktokPrivacy,
      aiGenerated: confirmation.aiGenerated,
      signal
    });
  } catch (error) {
    if (isDefinitiveRejection(error)) {
      // Upload-Post refused the request before creating anything, so the same
      // confirmation may be retried (for example after fixing the API key).
      ledger.markFailed(ledgerId, error);
      throw executorError(error);
    }
    if (signal.aborted) throw error;
    // A 5xx, a dropped connection or an unreadable response does not prove that
    // nothing was created. Never re-send the file: look the request up by its id.
    await resolveByRequestId(ledger, { id: ledgerId, status: 'submitting' }, client, confirmation.id, signal);
    return;
  }
  ledger.markWaitingRemote(ledgerId, confirmation.id);
}

/** Finds out what happened to a request that may or may not have been accepted. */
async function resolveByRequestId(
  ledger: CreatorProviderRequestLedger,
  request: Pick<CreatorProviderRequest, 'id' | 'status'>,
  client: UploadPostClient,
  requestId: string,
  signal: AbortSignal
): Promise<void> {
  let found: UploadPostStatus | undefined;
  try {
    found = await client.getStatus(requestId, signal);
  } catch (error) {
    if (signal.aborted) throw error;
  }
  if (found !== undefined && found.status !== 'not_found') {
    ledger.markWaitingRemote(request.id, requestId);
    return;
  }
  if (request.status !== 'unknown_remote_acceptance') ledger.markUnknownRemoteAcceptance(request.id);
  throw new CreatorExecutorError(
    'creator_provider_resolution_required',
    'The upload to Upload-Post was interrupted and its outcome is unknown'
  );
}

async function waitForResult(
  client: UploadPostClient,
  requestId: string,
  options: {
    signal: AbortSignal;
    pollIntervalMs: number;
    deadline: number;
    sleep: (ms: number, signal: AbortSignal) => Promise<void>;
    onProgress(status: UploadPostStatus): void;
  }
): Promise<UploadPostStatus & { timedOut?: true }> {
  let last: UploadPostStatus = { status: 'queued', completed: 0, total: null, results: [] };
  for (;;) {
    try {
      last = await client.getStatus(requestId, options.signal);
      options.onProgress(last);
      if (finalStatuses.has(last.status)) return last;
    } catch (error) {
      // A status poll that fails does not undo an accepted upload: keep waiting,
      // unless the key itself stopped working or the stage was stopped.
      if (options.signal.aborted) throw error;
      if (error instanceof UploadPostApiError && error.code === 'upload_post_auth_failed') throw executorError(error);
    }
    if (Date.now() >= options.deadline) return { ...last, timedOut: true };
    await options.sleep(options.pollIntervalMs, options.signal);
  }
}

function summarize(status: UploadPostStatus & { timedOut?: true }): SocialPublishResult['status'] {
  if (status.timedOut === true || !finalStatuses.has(status.status)) return 'submitted';
  const published = status.results.filter(result => result.status === 'completed').length;
  const failed = status.results.filter(result => (
    result.status === 'failed' || result.status === 'retryable'
  )).length;
  if (published === 0) return 'failed';
  return failed > 0 || status.results.some(result => result.status === 'skipped') ? 'partial' : 'completed';
}

/**
 * Only a 4xx answer is a definitive pre-acceptance rejection (a 408 timeout is not).
 * Everything else is ambiguous and must go through the request-id lookup.
 */
function isDefinitiveRejection(error: unknown): error is UploadPostApiError {
  return error instanceof UploadPostApiError
    && error.status !== undefined
    && error.status >= 400
    && error.status < 500
    && error.status !== 408;
}

function publishErrorCode(error: UploadPostApiError): string {
  if (error.code === 'upload_post_auth_failed') return 'creator_publishing_auth_failed';
  if (error.code === 'upload_post_rejected') return 'creator_publishing_rejected';
  if (error.code === 'upload_post_forbidden') return 'creator_publishing_forbidden';
  if (error.code === 'upload_post_rate_limited') return 'creator_publishing_rate_limited';
  return 'creator_publishing_failed';
}

function executorError(error: UploadPostApiError): CreatorExecutorError {
  return new CreatorExecutorError(publishErrorCode(error), error.message, {
    ...(error.status === undefined ? {} : { status: error.status })
  });
}
