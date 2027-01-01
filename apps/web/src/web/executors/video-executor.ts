import type { CreatorJob } from '@opencreator/protocol';
import { generationGateway, requestPath, type VideoReceipt } from '../adapters/web-gateway-http.js';
import { generationModel, validateReference } from './image-executor.js';

function assetId(value: unknown): string {
  if (typeof value !== 'string' || !/^ocasset_[a-f0-9]{48}$/.test(value)) throw new Error('invalid_video_asset');
  return value;
}

export async function uploadVideoReference(file: Blob, key: string) {
  validateReference(file, true);
  const result = await generationGateway.asset(file, key);
  assetId(result.assetId);
  if (!Number.isFinite(Date.parse(result.expiresAt))) throw new Error('invalid_asset_expiry');
  return result;
}

export type VideoSettings = { model: string; size: string; duration: number; generate_audio?: boolean };
export async function videoQuote(settings: VideoSettings, signal?: AbortSignal) {
  // Quotes share the job validator, but pricing does not require sending the user's draft.
  const quote = await generationGateway.quote({ ...settings, prompt: 'quote' }, crypto.randomUUID(), signal);
  const units = Number(quote.quotedUnits);
  if (!/^\d+$/.test(quote.quotedUnits) || !Number.isSafeInteger(units) || units <= 0) throw new Error('invalid_quote');
  return units / 1_000_000;
}

export async function submitVideo(state: CreatorJob['state'], key: string, reference?: Blob) {
  const images = Array.isArray(state.videoReferences) ? state.videoReferences.map(ref => {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref) || ref.role !== 'image') throw new Error('invalid_reference');
    return assetId(ref.assetId);
  }) : [];
  if (reference) images.unshift((await uploadVideoReference(reference, `${key}:reference`)).assetId);
  const receipt = await generationGateway.video({
    model: generationModel(state, 'video'), prompt: String(state.prompt ?? '').trim(),
    size: state.size, duration: state.duration,
    ...(typeof state.generateAudio === 'boolean' ? { generate_audio: state.generateAudio } : {}),
    ...(images.length ? { images } : {})
  }, key);
  if (!receipt.requestId) throw new Error('missing_request');
  requestPath(receipt.requestId);
  return receipt;
}

export function applyVideoReceipt(job: CreatorJob, receipt: VideoReceipt) {
  const stage = job.stages.at(-1)!;
  const id = receipt.requestId;
  if (typeof id !== 'string' || (stage.progress.videoGenerationResultId && stage.progress.videoGenerationResultId !== id)) {
    throw new Error('invalid_request');
  }
  const state = receipt.state;
  // Polling may resume after the user has already edited the next draft.
  const submitted = stage.progress.submittedPrompt ?? job.state.prompt;
  const prompt = typeof submitted === 'string' ? submitted.trim() : '';
  stage.progress = { videoGenerationResultId: id, phase: receipt.phase ?? receipt.status ?? 'generating',
    percent: receipt.progress ?? 0 };
  if (state === 'succeeded') {
    const version = stage.attempt;
    job.status = 'completed';
    stage.status = 'succeeded';
    stage.progress.percent = 100;
    job.state.resultVersion = version;
    const path = `OpenCreator-video-${version}.mp4`;
    job.artifacts.push({
      id: crypto.randomUUID(), jobId: job.id, version, kind: 'generated_video', status: 'completed', path,
      scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], createdAt: new Date().toISOString(),
      metadata: { requestId: id, fileName: path, resultVersion: version, model: job.state.model ?? '',
        duration: job.state.duration ?? 0, videoSize: job.state.size ?? '', ...(prompt ? { prompt } : {}) }
    });
  } else if (state === 'failed' || state === 'canceled') {
    job.status = stage.status = state;
    stage.errorCode = receipt.errorCode || null;
  } else {
    stage.progress.submittedPrompt = prompt;
    stage.status = receipt.status === 'queued' ? 'queued' : 'running';
    return;
  }
  stage.dispatchStatus = 'finished';
  stage.finishedAt = new Date().toISOString();
}
