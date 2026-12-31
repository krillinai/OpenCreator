import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createProject, effectiveDurationSec } from '../engine/types.js';
import { encodeMonoWav } from '../engine/media/extract-audio.js';
import { fingerprintKey, makeAudioTake, WebJobStore, withWakeLock } from './web-job-store.js';

beforeEach(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function fixture(id = 'local') {
  const file = new File(['video'], `${id}.mp4`, { lastModified: 70 });
  const key = fingerprintKey(file);
  const project = { ...createProject(key, 'zh'), file, idempotencyKey: 'temporary', voiceId: 'voice' };
  project.cues.push({ id: 'a', startSec: 0, endSec: 1, sourceText: 'Hello', targetText: 'Hola' });
  const samples = new Float32Array(24000);
  const take = await makeAudioTake(project, {
    cueId: 'a', text: 'Hola', wav: encodeMonoWav(samples, 24000), samples,
    sampleRate: 24000, naturalDurationMs: 1000, speedFactor: 1, borrowedWindowMs: 1000,
    status: 'ok', actualStartSec: 0
  });
  return { key, project, take };
}

function binaryCount(name: string, id: string) {
  return new Promise<number>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const count = db.transaction('blobs').objectStore('blobs').index('jobId').count(id);
      count.onsuccess = () => resolve(count.result);
      count.onerror = () => reject(count.error);
      db.close();
    };
  });
}

it('lists only metadata and loads a projected draft, SRT and WAV on demand, then cascades deleteFiles=false', async () => {
  const name = crypto.randomUUID();
  const store = new WebJobStore(name);
  const { key, project, take } = await fixture();
  expect(key).toBe('local.mp4:5:70');
  expect(effectiveDurationSec(500, project.clipLimitSec)).toBe(500);
  expect(effectiveDurationSec(500, 180)).toBe(180);
  expect(await store.saveProject(project, [take], { jobId: 'job' })).toBe('saved');
  expect(await binaryCount(name, 'job')).toBe(3);
  const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction');
  const { jobs } = await store.listJobs('web');
  expect(transactions.mock.calls.map(([stores]) => stores)).toEqual(['jobs']);
  expect(jobs[0]).toMatchObject({ id: 'job', status: 'completed', artifacts: [{ kind: 'bilingual_subtitle' }] });
  expect(JSON.stringify(jobs)).not.toContain('Hola');
  const artifact = jobs[0]?.artifacts[0];
  if (!artifact) throw new Error('missing_subtitle');
  expect(await (await store.openArtifact('job', artifact.id)).text()).toContain('Hola\nHello');
  await expect(store.openArtifact('wrong', artifact.id)).rejects.toThrow('artifact_unavailable');
  const saved = await store.loadProject('job');
  expect(saved.project).toMatchObject({ originalVolume: 0, clipLimitSec: null, cues: project.cues });
  expect(saved.project).not.toHaveProperty('file');
  expect(saved.project).not.toHaveProperty('idempotencyKey');
  expect(saved.audioTakes[0]?.takeKey).toBe(take.takeKey);
  expect(saved.audioTakes[0]?.wav.size).toBe(take.wav.size);
  await store.deleteJob('job', { deleteFiles: false });
  expect(await binaryCount(name, 'job')).toBe(0);
  expect((await store.listJobs()).jobs).toEqual([]);
});

it('keys waveform bytes by media and effective duration and removes them with the project', async () => {
  const name = crypto.randomUUID();
  const store = new WebJobStore(name);
  const { project, key } = await fixture();
  const peaks = new Uint8Array(4000).fill(39);
  await store.saveProject(project);
  await store.saveWaveform(key, key, 900, peaks);
  await store.saveProject(project);
  expect(Array.from((await store.loadWaveform(key, key, 900))!)).toEqual(Array.from(peaks));
  expect((await store.loadProject(key)).waveform?.peaks.byteLength).toBe(4000);
  expect(await store.loadWaveform(key, 'different', 900)).toBeUndefined();
  expect(await store.loadWaveform(key, key, 180)).toBeUndefined();
  await store.deleteJob(key);
  await store.saveWaveform(key, key, 900, peaks);
  expect(await binaryCount(name, key)).toBe(0);
});

it('round trips positioned subtitle styles without dropping shadow or outline settings', async () => {
  const store = new WebJobStore(crypto.randomUUID());
  const { project, key } = await fixture();
  Object.assign(project.style, { posX: .2, posY: .37, bottomMarginPct: 63, translationPosition: 'bottom',
    presetId: 'mine', fontFamily: 'serif', fontWeight: 'regular', outlineWidth: 0, outlineColor: '#345678',
    shadowEnabled: true, shadowOpacity: .35, shadowColor: '#123456', shadowOffsetX: -4, shadowOffsetY: 8, shadowBlur: 7 });
  await store.saveProject(project);
  expect((await store.loadProject(key)).project?.style).toEqual(project.style);
});

it('persists a lightweight cover separately without changing the history date or the subtitle download', async () => {
  const store = new WebJobStore(crypto.randomUUID());
  const { project, key } = await fixture();
  await store.saveProject(project);
  const before = (await store.listJobs()).jobs[0]!;
  const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
  await store.saveThumbnail(key, key, jpeg);
  const loaded = await store.loadProject(key);
  expect(loaded.project?.thumbnail?.size).toBe(jpeg.size);
  expect((await store.listJobs()).jobs[0]?.updatedAt).toBe(before.updatedAt);
  await store.saveProject(project);
  const job = (await store.listJobs()).jobs[0]!;
  expect(job.artifacts.map(item => item.kind)).toEqual(['cover_image', 'bilingual_subtitle']);
  expect(await (await store.openProjectCover(key)).text()).toBe('jpeg');
  await store.deleteJob(key);
  await store.saveThumbnail(key, key, jpeg);
  expect((await store.listJobs()).jobs).toHaveLength(0);
});

it.each([['ducked', 0.15], ['original', 1]] as const)('normalizes an existing %s recording without dropping takes', async (mixMode, originalVolume) => {
  const name = crypto.randomUUID();
  const store = new WebJobStore(name);
  const { project, take } = await fixture();
  await store.saveProject(project, [take], { jobId: 'legacy' });
  // Write the historical shape directly, bypassing the current save projection.
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put({ artifactId: 'legacy:draft', jobId: 'legacy',
        blob: new Blob([JSON.stringify({ ...project, mixMode, originalVolume })]) });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
  const restored = await store.loadProject('legacy');
  expect(restored.project?.originalVolume).toBe(0);
  expect(restored.project).not.toHaveProperty('mixMode');
  expect(restored.audioTakes[0]?.takeKey).toBe(take.takeKey);
});

it('pins ungrouped legacy recordings to their saved voice and keeps identical IDs from different models separate', async () => {
  const name = crypto.randomUUID();
  const store = new WebJobStore(name);
  const { project, take } = await fixture();
  const jobId = 'old-voice';
  await store.saveProject(project, [], { jobId });
  const { wav, voiceId, voiceModel, ...legacy } = take;
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put({ artifactId: `${jobId}:take:${take.takeKey}`, jobId, blob: wav, take: legacy });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
  expect((await store.loadProject(jobId)).audioTakes[0]).toMatchObject({ voiceModel, voiceId });
  const other = { ...project, voiceModel: 'tts-1' as const };
  await store.saveProject(other, [{ ...take, voiceModel: other.voiceModel }], { jobId });
  await store.saveProject({ ...other, voiceId: 'another' }, [], { jobId });
  const { audioTakes } = await store.loadProject(jobId);
  expect(audioTakes.map(t => `${t.voiceModel}:${t.voiceId}`).sort()).toEqual(['grok-tts:voice', 'tts-1:voice']);
  expect(audioTakes.every(t => t.wav.size === wav.size)).toBe(true);
});

it('evicts the least recently accessed job and all of its binaries at the total size limit', async () => {
  const name = crypto.randomUUID();
  const store = new WebJobStore(name, 100_000);
  const now = vi.spyOn(Date, 'now').mockReturnValue(100);
  for (const id of ['a', 'b', 'c']) {
    if (id === 'c') {
      now.mockReturnValue(300);
      await store.loadProject('a');
    }
    const { project, take } = await fixture(id);
    expect(await store.saveProject(project, [take], { jobId: id })).toBe('saved');
    now.mockReturnValue(200);
  }
  expect((await store.listJobs()).jobs.map(job => job.id).sort()).toEqual(['a', 'c']);
  expect(await binaryCount(name, 'b')).toBe(0);
});

it.each([[1, 'saved'], [2, 'text-only'], [3, 'unavailable']] as const)(
  'retries after quota exhaustion and preserves text when possible (%i failures)', async (failures, result) => {
    const name = crypto.randomUUID();
    const store = new WebJobStore(name);
    const { project, take } = await fixture();
    await store.saveProject(project, [take], { jobId: 'old' });
    const put = IDBObjectStore.prototype.put;
    let remaining: number = failures;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value) {
      if (this.name === 'jobs' && remaining-- > 0) throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, value);
    });
    expect(await store.saveProject(project, [take], { jobId: 'new' })).toBe(result);
    expect(await binaryCount(name, 'old')).toBe(0);
    expect(await binaryCount(name, 'new')).toBe(failures === 1 ? 3 : failures === 2 ? 2 : 0);
  }
);

it('keeps existing paid WAVs when another edit exceeds the project quota', async () => {
  const store = new WebJobStore(crypto.randomUUID(), 60_000);
  const { project, take } = await fixture();
  await store.saveProject(project, [take]);
  expect(await store.saveProject(project, [{ ...take, textHash: 'edited' }])).toBe('text-only');
  expect((await store.loadProject(project.fingerprintKey)).audioTakes.map(t => t.takeKey)).toEqual([take.takeKey]);
});

it('shares concurrent opens and reconnects after version changes and unexpected closure', async () => {
  const name = crypto.randomUUID();
  const open = vi.spyOn(indexedDB, 'open');
  const store = new WebJobStore(name);
  await Promise.all([store.listJobs(), store.listJobs(), new WebJobStore(name).listJobs()]);
  expect(open).toHaveBeenCalledOnce();
  const first = open.mock.results[0]!.value.result as IDBDatabase;
  first.onversionchange!(new IDBVersionChangeEvent('versionchange'));
  await store.listJobs();
  expect(open).toHaveBeenCalledTimes(2);
  const second = open.mock.results[1]!.value.result as IDBDatabase;
  second.close();
  second.onclose!(new Event('close'));
  await store.listJobs();
  expect(open).toHaveBeenCalledTimes(3);
});

it('rejects invalid audio before opening the database', async () => {
  const { project, take } = await fixture();
  const open = vi.spyOn(indexedDB, 'open');
  await expect(new WebJobStore().saveProject(project, [{ ...take, wav: new Blob(['{}']) }]))
    .rejects.toMatchObject({ code: 'invalid_wav' });
  expect(open).not.toHaveBeenCalled();
});

it.each(['running', 'failed'] as const)('provides a history stage for a %s translation', async status => {
  const store = new WebJobStore(crypto.randomUUID());
  const { project } = await fixture();
  project.cues = [];
  await store.saveProject(project, [], { status });
  expect((await store.listJobs()).jobs[0]?.stages).toMatchObject([{ status, stageId: 'subtitle' }]);
});

it('releases wake lock and removes the unload guard on error', async () => {
  const release = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { wakeLock: { request: async () => ({ release }) } });
  const close = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await expect(withWakeLock(async () => {
    expect(close()).toBe(false);
    throw new Error('failed');
  })).rejects.toThrow('failed');
  expect(close()).toBe(true);
  expect(release).toHaveBeenCalledOnce();
});
