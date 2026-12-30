import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createProject } from '../engine/types.js';
import { fingerprintKey, WebJobStore } from './web-job-store.js';

const video = (name = '原片.mp4', text = 'video') =>
  new File([text], name, { type: 'video/mp4', lastModified: 123456 });

function filesystem() {
  const files = new Map<string, Blob>();
  const dir = {
    async *keys() { yield* files.keys(); },
    removeEntry: async (name: string) => { files.delete(name); },
    getFileHandle: async (name: string, options?: { create: boolean }) => {
      if (options?.create) files.set(name, new Blob());
      if (!files.has(name)) throw new Error('missing');
      return {
        getFile: async () => files.get(name),
        createWritable: async () => {
          const parts: BlobPart[] = [];
          return new WritableStream<Uint8Array>({
            write(chunk) { parts.push(new Uint8Array(chunk)); },
            close() { files.set(name, new Blob(parts)); }
          });
        }
      };
    }
  };
  const getDirectoryHandle = vi.fn(async () => dir);
  const storage = { getDirectory: vi.fn(async () => ({ getDirectoryHandle })), estimate: vi.fn() };
  vi.stubGlobal('navigator', { storage });
  return { files, dir, storage, getDirectoryHandle };
}

beforeEach(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('streams to OPFS, restores exact metadata, replaces generations and removes orphan parts on deletion', async () => {
  const { files, getDirectoryHandle } = filesystem();
  const db = crypto.randomUUID();
  const store = new WebJobStore(db);
  const original = video();
  const stream = vi.spyOn(original, 'stream');
  expect(await store.media.cacheProjectMedia('job', original)).toBe(true);
  expect(stream).toHaveBeenCalledOnce();
  expect(getDirectoryHandle).toHaveBeenCalledWith('oc-project-media', { create: true });
  expect(files.size).toBe(1);
  const restored = await new WebJobStore(db).media.loadProjectMedia('job');
  expect(restored?.type).toBe(original.type);
  expect(fingerprintKey(restored!)).toBe(fingerprintKey(original));
  expect(await restored?.text()).toBe('video');
  await store.media.cacheProjectMedia('job', video('new.mp4', 'updated'));
  expect(files.size).toBe(1);
  expect(await (await store.media.loadProjectMedia('job'))?.text()).toBe('updated');
  files.set('job.part', new Blob());
  await store.deleteJob('job');
  expect(files.size).toBe(0);
  expect(await store.media.loadProjectMedia('job')).toBeUndefined();
});

it.each(['unsupported', 'missing writable', 'failed stream'])('uses a database Blob when OPFS is %s', async reason => {
  const { files, storage, dir } = filesystem();
  const store = new WebJobStore(crypto.randomUUID(), 2000);
  if (reason === 'unsupported') storage.getDirectory.mockRejectedValue(new Error('denied'));
  if (reason === 'missing writable') vi.spyOn(dir, 'getFileHandle').mockResolvedValue({} as FileSystemFileHandle);
  const file = video('file.mp4', 'x'.repeat(5000));
  if (reason === 'failed stream') vi.spyOn(file, 'stream').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  const draft = createProject(fingerprintKey(file), 'en');
  await store.saveProject(draft, [], { jobId: 'job' });
  expect(await store.media.cacheProjectMedia('job', file)).toBe(true);
  expect(await store.saveProject(draft, [], { jobId: 'job' })).toBe('saved');
  const restored = await store.media.loadProjectMedia('job');
  expect(restored).toBeInstanceOf(File);
  expect(fingerprintKey(restored!)).toBe(fingerprintKey(file));
  expect(restored?.type).toBe('video/mp4');
  expect(await restored?.text()).toBe('x'.repeat(5000));
  expect(files.size).toBe(0);
  await store.deleteJob('job');
  expect(await store.media.loadProjectMedia('job')).toBeUndefined();
});

it('evicts the least recently used source across both stores without touching subtitle history', async () => {
  const { storage, files } = filesystem();
  storage.estimate.mockResolvedValue({ quota: 120, usage: 100 }); // 12 bytes of media
  const now = vi.spyOn(Date, 'now').mockReturnValue(100);
  const store = new WebJobStore(crypto.randomUUID());
  const project = createProject('b', 'en');
  project.cues = [{ id: '1', sourceText: 'hello', targetText: 'hola', startSec: 0, endSec: 1 }];
  await store.saveProject(project, [], { jobId: 'b' });
  await store.media.cacheProjectMedia('a', video());
  now.mockReturnValue(200);
  storage.getDirectory.mockRejectedValueOnce(new Error('denied'));
  await store.media.cacheProjectMedia('b', video());
  now.mockReturnValue(300);
  await store.media.touchProjectMedia('a');
  now.mockReturnValue(400);
  await store.media.cacheProjectMedia('c', video());
  expect(files.size).toBe(2);
  expect(await store.media.loadProjectMedia('b')).toBeUndefined();
  expect((await store.loadProject('b')).project?.cues).toEqual(project.cues);
  expect(await store.media.loadProjectMedia('a')).toBeDefined();
  await store.media.cacheProjectMedia('a', video('new.mp4', '12345678'));
  expect(await store.media.loadProjectMedia('c')).toBeUndefined();
  expect((await store.media.loadProjectMedia('a'))?.name).toBe('new.mp4');
});

it('skips oversized sources before reading and tolerates blocked storage, quota failures and missing files', async () => {
  const { storage, files } = filesystem();
  const { media } = new WebJobStore(crypto.randomUUID());
  const large = video();
  Object.defineProperty(large, 'size', { value: 512 * 1024 ** 2 + 1 });
  expect(await media.cacheProjectMedia('job', large)).toBe(false);
  expect(storage.getDirectory).not.toHaveBeenCalled();
  storage.estimate.mockResolvedValueOnce({ quota: 12, usage: 5 });
  expect(await media.cacheProjectMedia('job', video())).toBe(false);
  storage.estimate.mockRejectedValueOnce(new Error('unavailable'));
  expect(await media.cacheProjectMedia('job', video())).toBe(true);
  files.clear();
  expect(await media.loadProjectMedia('job')).toBeUndefined();
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  expect(await media.cacheProjectMedia('job', video())).toBe(false);
  expect(files.size).toBe(0);
  vi.stubGlobal('indexedDB', undefined);
  expect(await media.cacheProjectMedia('job', video())).toBe(false);
  expect(await media.loadProjectMedia('job')).toBeUndefined();
  await media.touchProjectMedia('job');
  await media.deleteProjectMedia('job');
});

it('reclaims another video before discarding any drafts on a quota failure', async () => {
  const { files } = filesystem();
  const store = new WebJobStore(crypto.randomUUID());
  await store.saveProject(createProject('old', 'en'), [], { jobId: 'old' });
  await store.media.cacheProjectMedia('current', video());
  await store.media.cacheProjectMedia('old', video());
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(await store.saveProject(createProject('current', 'en'), [], { jobId: 'current' })).toBe('saved');
  expect(files.size).toBe(1);
  expect(await store.media.loadProjectMedia('current')).toBeDefined();
  expect((await store.loadProject('old')).project?.fingerprintKey).toBe('old');
});

it('orders deletion after an in-flight write without leaving a late source', async () => {
  const { files } = filesystem();
  const store = new WebJobStore(crypto.randomUUID());
  const saving = store.media.cacheProjectMedia('job', video());
  const deleting = store.deleteJob('job');
  await Promise.all([saving, deleting]);
  expect(files.size).toBe(0);
  expect(await store.media.loadProjectMedia('job')).toBeUndefined();
});
