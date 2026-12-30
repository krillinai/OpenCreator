const MiB = 1024 * 1024;
const maxFile = 512 * MiB;
const maxTotal = 1536 * MiB;
const directoryName = 'oc-project-media';
const metaKey = (id: string) => `source-meta:${id}`;
const sourceKey = (id: string) => `source:${id}`;

type MediaMetadata = Pick<File, 'name' | 'type' | 'lastModified' | 'size'> & {
  artifactId: string;
  projectId: string;
  lastAccessedAt: number;
  path?: string;
};
type BlobTransaction = <T>(work: (store: IDBObjectStore) => Promise<T>) => Promise<T>;

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function directory(create = false) {
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(directoryName, { create });
  } catch { return undefined; }
}

async function budget() {
  try {
    const { quota, usage } = await navigator.storage.estimate();
    if (quota !== undefined && usage !== undefined) return Math.min(maxTotal, Math.max(0, quota - usage) * 0.6);
  } catch { /* Estimates are optional. */ }
  return maxTotal;
}

// Serialize the space check, file publication and deletion across tabs. The
// fallback also orders rapid reselect/delete operations in a single document.
let queue = Promise.resolve();
function exclusive<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  const task = queue.then(async () => {
    if (navigator.locks) return await navigator.locks.request(directoryName, work);
    return await work();
  }).catch(() => fallback);
  queue = task.then(() => undefined);
  return task;
}

async function removeFile(dir: FileSystemDirectoryHandle | undefined, path?: string) {
  if (dir && path) await dir.removeEntry(path).catch(() => undefined);
}

// These records deliberately omit the jobId index used for draft artifacts.
// Listing and touching metadata never reads or rewrites a large fallback Blob.
export class WebMediaCache {
  constructor(private readonly transact: BlobTransaction) {}

  private metadata(jobId: string): Promise<MediaMetadata | undefined> {
    return this.transact(store => read(store.get(metaKey(jobId))));
  }

  private async remove(jobId: string, dir: FileSystemDirectoryHandle | undefined) {
    const path = await this.transact(async store => {
      const item: MediaMetadata | undefined = await read(store.get(metaKey(jobId)));
      store.delete(metaKey(jobId));
      store.delete(sourceKey(jobId));
      return item?.path;
    });
    await removeFile(dir, path);
  }

  deleteProjectMedia(jobId: string) {
    return exclusive(async () => {
      const dir = await directory();
      await this.remove(jobId, dir);
      await this.sweep(dir, jobId);
    }, undefined);
  }

  private list(): Promise<MediaMetadata[]> {
    return this.transact(store => read(store.getAll(IDBKeyRange.bound('source-meta:', 'source-meta;', false, true))));
  }

  evictOldestOtherSource(jobId: string) {
    return exclusive(async () => {
      const [oldest] = (await this.list()).filter(item => item.projectId !== jobId)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
      if (!oldest) return false;
      await this.remove(oldest.projectId, await directory());
      return true;
    }, false);
  }

  // A tab can disappear between creating a file and publishing its pointer.
  private async sweep(dir: FileSystemDirectoryHandle | undefined, jobId?: string) {
    if (!dir || !('keys' in dir)) return;
    const live = new Set((await this.list()).map(item => item.path));
    const files = dir as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    for await (const name of files.keys()) {
      if (jobId !== undefined && !name.startsWith(`${encodeURIComponent(jobId)}.`)) continue;
      if (!live.has(name) && /\.(media|part)$/.test(name)) await removeFile(dir, name);
    }
  }

  cacheProjectMedia(jobId: string, file: File) {
    return exclusive(async () => {
      if (!file.size || file.size > maxFile) return false;
      const limit = await budget();
      if (file.size > limit) return false;
      const dir = await directory(true);
      await this.sweep(dir).catch(() => undefined);
      const items = await this.list();
      const old = items.find(item => item.projectId === jobId);
      const others = items.filter(item => item !== old).sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
      let total = others.reduce((sum, item) => sum + item.size, file.size);
      for (const item of others) {
        if (total <= limit) break;
        await this.remove(item.projectId, dir);
        total -= item.size;
      }
      const { name, type, size, lastModified } = file;
      const meta: MediaMetadata = { artifactId: metaKey(jobId), projectId: jobId, name, type, size, lastModified,
        lastAccessedAt: Date.now() };
      // Write an immutable generation. The IDB commit is the atomic rename,
      // including on browsers without FileSystemFileHandle.move().
      if (dir) {
        const path = `${encodeURIComponent(jobId)}.${crypto.randomUUID()}.media`;
        try {
          const handle = await dir.getFileHandle(path, { create: true });
          await file.stream().pipeTo(await handle.createWritable());
          if ((await handle.getFile()).size !== size) throw new Error('incomplete_media');
          await this.transact(async store => {
            store.put({ ...meta, path });
            store.delete(sourceKey(jobId));
          });
          await removeFile(dir, old?.path);
          return true;
        } catch { await removeFile(dir, path); }
      }
      await this.transact(async store => {
        store.put({ artifactId: sourceKey(jobId), blob: file.slice(0, size, type) });
        store.put(meta);
      });
      await removeFile(dir, old?.path);
      return true;
    }, false);
  }

  private touch(item: MediaMetadata) {
    return this.transact(async store => { store.put({ ...item, lastAccessedAt: Date.now() }); });
  }

  touchProjectMedia(jobId: string) {
    return exclusive(async () => {
      const item = await this.metadata(jobId);
      if (item) await this.touch(item);
    }, undefined);
  }

  loadProjectMedia(jobId: string) {
    return exclusive(async () => {
      const item = await this.metadata(jobId);
      if (!item) return;
      let blob: Blob | undefined;
      if (item.path) {
        const dir = await directory();
        const handle = await dir?.getFileHandle(item.path);
        blob = await handle?.getFile();
      } else {
        const record = await this.transact(store => read(store.get(sourceKey(jobId))));
        blob = record?.blob;
      }
      if (!blob || blob.size !== item.size) return;
      await this.touch(item).catch(() => undefined);
      return new File([blob], item.name, { type: item.type, lastModified: item.lastModified });
    }, undefined);
  }
}
