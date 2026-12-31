import { sha256Hex, validateWav } from './web-gateway-http.js';
import type { FittedDubbingSegment, ProjectState } from '../engine/types.js';
import type { CreatorArtifact, CreatorJob } from '@opencreator/protocol';
import { projectTimeline, serializeSrtVariant } from '../engine/subtitle/srt.js';
import { WebMediaCache } from './web-media-cache.js';
import { thumbnailByteLimit } from '../engine/media/video-thumbnail.js';
import { normalizeSubtitleStyle } from '../engine/subtitle/subtitle-presets.js';

export const webProjectId = 'web';
type Metadata = { job: CreatorJob; accessed: number; sizes: Record<string, number> };
type Binary = { artifactId: string; jobId: string; blob: Blob; take?: Omit<AudioTake, 'wav'> };
export type CachedWaveform = { fingerprint: string; duration: number; peaks: Uint8Array };
export type SaveOptions = {
  jobId?: string; title?: string; status?: CreatorJob['status'];
  stageId?: string; percent?: number; errorCode?: string;
};

export interface AudioTake extends Partial<Pick<FittedDubbingSegment, 'unitId' | 'cueIds' | 'spokenText' | 'previousSpokenText' |
  'previousCueTexts' | 'previousTake' | 'actualStartSec' | 'actualEndSec' | 'borrowedWindowMs' | 'status' | 'skipTts'>> {
  savedAt?: number;
  voiceModel?: string;
  takeKey: string;
  fingerprintKey: string;
  cueId: string;
  textHash: string;
  voiceId: string;
  wav: Blob;
  naturalDurationMs: number;
  speedFactor: number;
}

export function fingerprintKey({ name, size, lastModified }: Pick<File, 'name' | 'size' | 'lastModified'>) {
  return `${name}:${size}:${lastModified}`;
}

export function captionHash(project: ProjectState, ids: string[]) {
  return sha256Hex(JSON.stringify(ids.map(id => {
    const cue = project.cues.find(c => c.id === id);
    // Preserve legacy hashes unless the user explicitly replaced the target.
    return cue && [id, cue.targetText, cue.sourceText, cue.startSec, cue.endSec, cue.sentenceId, cue.subSegmentIndex,
      ...(cue.targetEdited ? [true] : [])];
  })));
}

function originalKey(jobId: string, takeKey: string, model: string, spokenHash: string) {
  return `${jobId}:original:${takeKey}:${model}:${spokenHash}`;
}

export async function makeAudioTake(project: ProjectState, segment: FittedDubbingSegment): Promise<AudioTake> {
  const { cueId, text, wav, naturalDurationMs, speedFactor, unitId, cueIds, spokenText, previousSpokenText,
    actualStartSec, actualEndSec, borrowedWindowMs, status, skipTts } = segment;
  const { fingerprintKey, voiceId } = project;
  const textHash = cueIds ? await captionHash(project, cueIds) : await sha256Hex(text);
  return {
    takeKey: `${fingerprintKey}:${cueId}:${textHash}:${voiceId}`,
    savedAt: Date.now(), voiceModel: project.voiceModel, unitId, cueIds, spokenText, previousSpokenText,
    previousCueTexts: segment.previousCueTexts, previousTake: segment.previousTake,
    ...(status === 'pending_fit' ? {} : { actualStartSec, actualEndSec, borrowedWindowMs }), status, skipTts,
    fingerprintKey, cueId, textHash, voiceId, wav, naturalDurationMs, speedFactor
  };
}

const connections = new Map<string, Promise<IDBDatabase>>();

function openDatabase(database: string): Promise<IDBDatabase> {
  const existing = connections.get(database);
  if (existing) return existing;
  const forget = () => {
    if (connections.get(database) === connection) connections.delete(database);
  };
  const connection = new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('jobs', { keyPath: 'job.id' });
      db.createObjectStore('blobs', { keyPath: 'artifactId' }).createIndex('jobId', 'jobId');
    };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => { forget(); db.close(); };
      db.onclose = forget;
      resolve(db);
    };
    open.onerror = () => reject(open.error);
  });
  connections.set(database, connection);
  void connection.catch(forget);
  return connection;
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function remove(tx: IDBTransaction, id: string) {
  const blobs = tx.objectStore('blobs');
  const keys = await read(blobs.index('jobId').getAllKeys(id));
  for (const key of keys) blobs.delete(key);
  tx.objectStore('jobs').delete(id);
}

function bytes(row: Metadata) {
  return Object.values(row.sizes).reduce((sum, size) => sum + size, 0);
}

function publishCover(row: Metadata) {
  const { job } = row;
  const id = `${job.id}:cover`;
  // History uses the last artifact for download. Keep drafts without subtitles as drafts.
  job.artifacts = job.artifacts.filter(item => item.id !== id);
  if (row.sizes[id] && job.artifacts.length) {
    job.artifacts.unshift({ id, jobId: job.id, kind: 'cover_image', version: 1, status: 'completed',
      path: 'cover.jpg', scopeKey: null, inputFingerprint: null, sha256: null,
      sourceArtifactIds: [], metadata: { previewOnly: true }, createdAt: job.createdAt });
  }
}

async function others(tx: IDBTransaction, id: string) {
  const rows: Metadata[] = await read(tx.objectStore('jobs').getAll());
  return rows.filter(row => row.job.id !== id).sort((a, b) => a.accessed - b.accessed);
}

// Explicitly project the text fields. UI state can also carry a source File,
// temporary URLs, decoded audio and in-flight request metadata.
function draftRecord(project: ProjectState): ProjectState {
  const { fingerprintKey, cues, brief, targetLanguage, voiceModel, voiceId, style, clipLimitSec } = project;
  const guide = brief.guide;
  return {
    fingerprintKey, targetLanguage, voiceModel, voiceId, clipLimitSec, originalVolume: 0, updatedAt: Date.now(),
    sourceLanguage: project.sourceLanguage, confirmedTarget: project.confirmedTarget,
    transcript: project.transcript, partialAsr: project.partialAsr, chatCache: project.chatCache,
    subtitleProgress: project.subtitleProgress, voiceCaptions: project.voiceCaptions,
    firstAudioPtsSec: project.firstAudioPtsSec, durationSec: project.durationSec, dubbing: project.dubbing,
    style: normalizeSubtitleStyle(style),
    cues: cues.map(({ id, startSec, endSec, sourceText, targetText, targetEdited, sentenceId, subSegmentIndex, protectedBefore, protectedAfter }) =>
      ({ id, startSec, endSec, sourceText, targetText, targetEdited, sentenceId, subSegmentIndex, protectedBefore, protectedAfter })),
    brief: {
      terms: brief.terms.map(({ src, tgt, note }) => ({ src, tgt, note })),
      guide: guide && { tone: guide.tone, register: guide.register, context: guide.context }
    }
  };
}

export type SaveResult = 'saved' | 'text-only' | 'unavailable';

export class WebJobStore {
  constructor(private readonly database = 'opencreator-web-jobs', private readonly limit = 150 * 1024 * 1024) {}

  readonly media = new WebMediaCache(work => this.transaction('media', tx => work(tx.objectStore('blobs'))));

  // Keep all awaits inside work restricted to IndexedDB requests. Resolve after commit,
  // since a successful put can still be followed by a quota abort.
  private async transaction<T>(mode: 'list' | 'write' | 'media', work: (tx: IDBTransaction) => Promise<T>) {
    const db = await openDatabase(this.database);
    const tx = mode === 'list' ? db.transaction('jobs') :
      db.transaction(mode === 'media' ? 'blobs' : ['jobs', 'blobs'], 'readwrite');
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('transaction_aborted'));
    });
    try {
      const result = await work(tx);
      await committed;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
      await committed.catch(() => undefined);
      throw error;
    }
  }

  listJobs(projectId?: string, options?: { signal?: AbortSignal }) {
    return this.transaction('list', async tx => {
      options?.signal?.throwIfAborted();
      const rows: Metadata[] = await read(tx.objectStore('jobs').getAll());
      options?.signal?.throwIfAborted();
      return { jobs: rows.map(row => row.job).filter(job => !projectId || job.projectId === projectId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) };
    });
  }

  async deleteJob(jobId: string, _options?: { deleteFiles?: boolean }) {
    await this.transaction('write', tx => remove(tx, jobId));
    await this.media.deleteProjectMedia(jobId);
  }

  async readJob(id: string) {
    return this.transaction('list', async tx => {
      const row = await read<Metadata | undefined>(tx.objectStore('jobs').get(id));
      if (!row) throw new Error('job_not_found');
      return row.job;
    });
  }

  // Commit metadata and binary outputs atomically. Late poll replies cannot
  // resurrect deleted jobs or overwrite a newer run in another tab.
  async writeGeneration(job: CreatorJob, files: Map<string, Blob> = new Map()) {
    if (!['image-generation', 'video-generation'].includes(job.templateId)) throw new Error('invalid_template');
    await this.transaction('write', async tx => {
      const jobs = tx.objectStore('jobs');
      const previous = await read<Metadata | undefined>(jobs.get(job.id));
      if ((previous?.job.revision ?? 0) !== job.revision - 1 ||
          (previous && previous.job.templateId !== job.templateId)) throw new Error('revision_conflict');
      const sizes = { ...previous?.sizes };
      for (const [artifactId, blob] of files) {
        sizes[artifactId] = blob.size;
        tx.objectStore('blobs').put({ jobId: job.id, artifactId, blob });
      }
      jobs.put({ job, accessed: Date.now(), sizes });
    });
  }

  private async touch(tx: IDBTransaction, id: string) {
    const jobs = tx.objectStore('jobs');
    const row: Metadata | undefined = await read(jobs.get(id));
    if (row) jobs.put({ ...row, accessed: Date.now() });
    return row;
  }

  async openArtifact(jobId: string, artifactId: string) {
    const blob = await this.transaction('write', async tx => {
      const row = await this.touch(tx, jobId);
      if (!row?.job.artifacts.some(item => item.id === artifactId)) return;
      const record: Binary | undefined = await read(tx.objectStore('blobs').get(artifactId));
      if (record?.jobId === jobId) return record.blob;
    });
    if (!blob) throw new Error('artifact_unavailable');
    return new Response(blob);
  }

  async saveThumbnail(jobId: string, fingerprint: string, blob: Blob | undefined) {
    if (blob && (blob.type !== 'image/jpeg' || !blob.size || blob.size >= thumbnailByteLimit)) return;
    await this.transaction('write', async tx => {
      const jobs = tx.objectStore('jobs');
      const row: Metadata | undefined = await read(jobs.get(jobId));
      if (!row || row.job.state.fingerprintKey !== fingerprint) return;
      const artifactId = `${jobId}:cover`;
      if (blob) {
        row.sizes[artifactId] = blob.size;
        const total = (await others(tx, jobId)).reduce((sum, item) => sum + bytes(item), bytes(row));
        if (total > this.limit) return;
        tx.objectStore('blobs').put({ artifactId, jobId, blob });
      } else {
        delete row.sizes[artifactId];
        tx.objectStore('blobs').delete(artifactId);
      }
      publishCover(row);
      jobs.put(row);
    });
  }

  async openProjectCover(jobId: string) {
    const record = await this.transaction('media', tx =>
      read<Binary | undefined>(tx.objectStore('blobs').get(`${jobId}:cover`)));
    if (!record || record.jobId !== jobId) throw new Error('artifact_unavailable');
    return new Response(record.blob);
  }

  async loadWaveform(jobId: string, fingerprint: string, duration: number) {
    const db = await openDatabase(this.database);
    const record = await read<CachedWaveform | undefined>(
      db.transaction('blobs').objectStore('blobs').get(`${jobId}:waveform`));
    if (record?.fingerprint === fingerprint && record.duration === duration && record.peaks?.length <= 4000) return record.peaks;
  }

  saveWaveform(jobId: string, fingerprint: string, duration: number, peaks: Uint8Array) {
    return this.transaction('write', async tx => {
      const jobs = tx.objectStore('jobs');
      const row: Metadata | undefined = await read(jobs.get(jobId));
      if (!row || peaks.length > 4000 || !peaks.length) return;
      const artifactId = `${jobId}:waveform`;
      row.sizes[artifactId] = peaks.length;
      if (bytes(row) > this.limit) return;
      tx.objectStore('blobs').put({ artifactId, jobId, fingerprint, duration, peaks: peaks.slice() });
      jobs.put(row);
    });
  }

  async loadProject(jobId: string) {
    const records = await this.transaction('write', async tx => {
      if (!await this.touch(tx, jobId)) return [];
      return read<(Binary | (CachedWaveform & { artifactId: string }))[]>(tx.objectStore('blobs').index('jobId').getAll(jobId));
    });
    const waveform = records.find(item => 'peaks' in item);
    const binaries = records.filter(item => 'blob' in item);
    const json = binaries.find(item => item.artifactId === `${jobId}:draft`);
    const project: (ProjectState & { mixMode?: string }) | undefined = json && JSON.parse(await json.blob.text());
    if (project) {
      project.voiceModel ||= 'grok-tts';
      project.voiceId ||= binaries.find(record => record.take?.voiceId)?.take?.voiceId ?? '';
      if (project.targetLanguage === 'zh') project.targetLanguage = 'zh_cn';
      delete project.mixMode;
      project.originalVolume = 0;
      project.style = normalizeSubtitleStyle(project.style);
      project.thumbnail = binaries.find(item => item.artifactId === `${jobId}:cover`)?.blob;
    }
    // Pin legacy ownership before the draft can be saved with a different active voice.
    const legacy = binaries.filter(record => record.take && (!record.take.voiceModel || !record.take.voiceId));
    if (project && legacy.length) await this.transaction('media', async tx => {
      const blobs = tx.objectStore('blobs');
      for (const record of legacy) {
        record.take!.voiceModel ||= project.voiceModel;
        record.take!.voiceId ||= project.voiceId;
        const current = await read<Binary | undefined>(blobs.get(record.artifactId));
        if (current?.take && (!current.take.voiceModel || !current.take.voiceId)) {
          current.take.voiceModel ||= project.voiceModel;
          current.take.voiceId ||= project.voiceId;
          blobs.put(current);
        }
      }
    });
    const audioTakes = binaries.flatMap(record => record.take ? [{ ...record.take, wav: record.blob }] : []);
    await Promise.all(audioTakes.map(take => validateWav(take.wav)));
    return { project, audioTakes, waveform };
  }

  async originalRecording(jobId: string, project: ProjectState, segment: FittedDubbingSegment, text: string) {
    const ids = segment.cueIds ?? [segment.cueId];
    const [hash, spokenHash] = await Promise.all([captionHash(project, ids), sha256Hex(text)]);
    const key = `${project.fingerprintKey}:${segment.cueId}:${hash}:${project.voiceId}`;
    const wav = await this.transaction('media', async tx => {
      const blobs = tx.objectStore('blobs');
      const original = await read<Binary | undefined>(blobs.get(originalKey(jobId, key, project.voiceModel, spokenHash)));
      if (original) return original.blob;
      // A timing edit changes the caption hash, but the recording is still valid for the same script and voice.
      const prefix = `${jobId}:original:${project.fingerprintKey}:${segment.cueId}:`;
      const suffix = `:${project.voiceId}:${project.voiceModel}:${spokenHash}`;
      const keys = await read<IDBValidKey[]>(blobs.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`)));
      const previous = keys.find(id => typeof id === 'string' && id.endsWith(suffix));
      if (previous) return (await read<Binary>(blobs.get(previous))).blob;
      // Older single-line projects used the displayed text hash directly.
      if (ids.length !== 1) return;
      const oldKey = `${project.fingerprintKey}:${segment.cueId}:${spokenHash}:${project.voiceId}`;
      const legacy = await read<Binary | undefined>(blobs.get(`${jobId}:take:${project.voiceModel}:${oldKey}`)) ??
        await read<Binary | undefined>(blobs.get(`${jobId}:take:${oldKey}`));
      if (legacy?.take && (!legacy.take.voiceModel || legacy.take.voiceModel === project.voiceModel)) return legacy.blob;
    });
    if (wav) await validateWav(wav);
    return wav;
  }

  async saveProject(project: ProjectState, newTakes: AudioTake[] = [], options: SaveOptions = {}): Promise<SaveResult> {
    const draft = draftRecord(project);
    const jobId = options.jobId ?? draft.fingerprintKey;
    const { fingerprintKey } = draft;
    const takes = await Promise.all(newTakes.map(async take => {
      const { cueId, voiceId, textHash, wav, naturalDurationMs, speedFactor, savedAt, voiceModel, unitId, cueIds,
        spokenText, previousSpokenText, actualStartSec, actualEndSec, borrowedWindowMs, status, skipTts } = take;
      if (take.fingerprintKey !== fingerprintKey || wav instanceof File) throw new Error('invalid_audio_take');
      await validateWav(wav);
      const takeKey = `${fingerprintKey}:${cueId}:${textHash}:${voiceId}`;
      const originalId = previousSpokenText && voiceModel && !take.previousTake
        ? originalKey(jobId, takeKey, voiceModel, await sha256Hex(previousSpokenText)) : undefined;
      return { originalId, jobId, artifactId: `${jobId}:take:${voiceModel ?? draft.voiceModel}:${takeKey}`, blob: wav,
        take: { takeKey, fingerprintKey, cueId, voiceId, textHash, naturalDurationMs, speedFactor, savedAt, voiceModel,
          unitId, cueIds, spokenText, previousSpokenText, actualStartSec, actualEndSec, borrowedWindowMs, status, skipTts,
          previousCueTexts: take.previousCueTexts, previousTake: take.previousTake } };
    }));
    const text: Binary[] = [{ artifactId: `${jobId}:draft`, jobId,
      blob: new Blob([JSON.stringify(draft)], { type: 'application/json' }) }];
    const now = new Date().toISOString();
    const artifacts: CreatorArtifact[] = [];
    const subtitleId = `${jobId}:subtitle`;
    if (draft.cues.length) {
      text.push({ artifactId: subtitleId, jobId,
        blob: new Blob([serializeSrtVariant(projectTimeline(draft), 'bilingual')], { type: 'application/x-subrip' }) });
      artifacts.push({ id: subtitleId, jobId, kind: 'bilingual_subtitle', version: 1, status: 'completed',
        path: 'subtitles.srt', scopeKey: null, inputFingerprint: null, sha256: null,
        sourceArtifactIds: [], metadata: {}, createdAt: now });
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const textOnly = attempt === 2;
      // A linked rewrite must never replace the draft without its matching take and undo audio.
      if (textOnly && takes.some(record => record.take.previousCueTexts)) return 'unavailable';
      try {
        const removed: string[] = [];
        await this.transaction('write', async tx => {
          const jobs = tx.objectStore('jobs');
          const blobs = tx.objectStore('blobs');
          const previous: Metadata | undefined = await read(jobs.get(jobId));
          const status = options.status ?? (artifacts.length ? 'completed' : 'draft');
          const job: CreatorJob = {
            id: jobId, projectId: webProjectId, templateId: 'video-translation', templateVersion: 1,
            revision: (previous?.job.revision ?? 0) + 1, status,
            state: { sourceFileName: options.title ?? previous?.job.state.sourceFileName ?? fingerprintKey.replace(/:\d+:\d+$/, ''),
              targetLanguage: draft.targetLanguage, fingerprintKey },
            agentThreadId: null, artifacts, activities: [], providerRequests: [],
            stages: status === 'running' || status === 'failed' ? [{
              id: `${jobId}:stage`, jobId, stageId: options.stageId ?? 'subtitle', executor: 'web', status,
              dispatchStatus: status === 'failed' ? 'finished' : 'claimed', attempt: 1,
              claimOwner: null, claimExpiresAt: null, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
              progress: { percent: options.percent ?? 0 }, errorCode: options.errorCode ?? null, errorMessage: null,
              startedAt: previous?.job.stages[0]?.startedAt ?? now, finishedAt: status === 'failed' ? now : null
            }] : [],
            createdAt: previous?.job.createdAt ?? now, updatedAt: now
          };
          // Quota fallback may skip new recordings, never erase existing paid takes.
          const replace = previous?.job.state.fingerprintKey !== fingerprintKey;
          if (previous && previous.job.state.fingerprintKey !== fingerprintKey) removed.push(jobId);
          const sizes = replace ? {} : { ...previous?.sizes };
          if (replace) await remove(tx, jobId);
          if (!artifacts.length) {
            delete sizes[subtitleId];
            blobs.delete(subtitleId);
          }
          if (!textOnly) for (const { originalId, artifactId, take } of takes) {
            if (!originalId) continue;
            const old = await read<Binary | undefined>(blobs.get(artifactId)) ??
              await read<Binary | undefined>(blobs.get(`${jobId}:take:${take.takeKey}`));
            if (old?.take && old.take.spokenText === take.previousSpokenText && old.take.voiceModel === take.voiceModel) {
              sizes[originalId] = old.blob.size;
              blobs.put({ jobId, artifactId: originalId, blob: old.blob });
            }
          }
          for (const record of textOnly ? text : [...text, ...takes]) {
            sizes[record.artifactId] = record.blob.size + (record.take?.previousTake?.wav?.size ?? 0);
            blobs.put(record);
          }
          const row: Metadata = { job, accessed: Date.now(), sizes };
          const older = await others(tx, jobId);
          let total = older.reduce((sum, item) => sum + bytes(item), bytes(row));
          const coverId = `${jobId}:cover`;
          if (total > this.limit && sizes[coverId]) {
            total -= sizes[coverId];
            delete sizes[coverId];
            blobs.delete(coverId);
          }
          publishCover(row);
          if (bytes(row) > this.limit) throw new DOMException('job_too_large', 'QuotaExceededError');
          for (const item of older) {
            if (total <= this.limit) break;
            await remove(tx, item.job.id);
            removed.push(item.job.id);
            total -= bytes(item);
          }
          jobs.put(row);
        });
        for (const id of removed) void this.media.deleteProjectMedia(id);
        return textOnly ? 'text-only' : 'saved';
      } catch (error) {
        if ((error as DOMException)?.name !== 'QuotaExceededError') throw error;
        if (error instanceof DOMException && error.message === 'job_too_large') {
          attempt = Math.max(attempt, 1);
        } else if (attempt === 0) {
          // Reclaim disposable video before falling back to draft eviction.
          if (await this.media.evictOldestOtherSource(jobId)) continue;
          const removed = await this.transaction('write', async tx => {
            const [oldest] = await others(tx, jobId);
            if (oldest) await remove(tx, oldest.job.id);
            return oldest?.job.id;
          });
          if (removed) await this.media.deleteProjectMedia(removed);
        }
      }
    }
    return 'unavailable';
  }
}

export function guardBeforeUnload() {
  const prevent = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('beforeunload', prevent);
  return () => window.removeEventListener('beforeunload', prevent);
}

export async function withWakeLock<T>(work: () => Promise<T>): Promise<T> {
  const remove = guardBeforeUnload();
  let lock: WakeLockSentinel | undefined;
  try {
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* Optional in background tabs. */ }
    return await work();
  } finally {
    remove();
    await lock?.release().catch(() => undefined);
  }
}
