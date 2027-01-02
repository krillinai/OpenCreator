import { languages } from '../engine/wasm/translation.js';

export type HandoffTool = 'video-translation' | 'image-generation' | 'video-generation';
type Translation = {
  sourceLanguage: string;
  targetLanguage: string;
  bilingual: boolean;
  translationPosition: 'top' | 'bottom';
  dubbing: boolean;
  clipLimitSec: 180 | null;
};
export type HandoffIntent = {
  tool: HandoffTool;
  translation?: Partial<Translation>;
} & ({ autoStart: true; tool: 'video-translation'; sample: 'orbital-dawn' } | {
  autoStart: false;
  file?: File;
  generation?: { prompt: string; aspectRatio?: string; duration?: 5 | 10 };
  reselect?: true;
});

const pointerKey = 'oc.handoff.v1';
let pending: HandoffIntent | undefined;
let claim: Promise<void> | undefined;

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('opencreator-web-handoff', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('intents', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('blocked'));
    request.onsuccess = () => resolve(request.result);
  });
}

async function take(id: string) {
  const db = await openDatabase();
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction('intents', 'readwrite');
      const store = tx.objectStore('intents');
      const read = store.get(id);
      store.delete(id);
      tx.oncomplete = () => resolve(read.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function sweep() {
  const db = await openDatabase();
  try {
    const cursor = db.transaction('intents', 'readwrite').objectStore('intents').openCursor();
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) return;
      if (item.value?.expiresAt < Date.now()) item.delete();
      item.continue();
    };
  } finally { db.close(); }
}

function fields(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function language(value: unknown): value is string {
  return typeof value === 'string' && languages.includes(value);
}
function decode(value: unknown, tool: HandoffTool, id: string, expiresAt: number): HandoffIntent | undefined {
  if (!fields(value) || value.version !== 1 || value.id !== id || value.tool !== tool ||
      value.autoStart !== false || value.expiresAt !== expiresAt || expiresAt <= Date.now() ||
      typeof value.createdAt !== 'number' || value.createdAt > Date.now() || expiresAt !== value.createdAt + 600000 ||
      (value.sourcePage !== '/' && value.sourcePage !== '/zh/') || (value.sourceLocale !== 'zh' && value.sourceLocale !== 'en')) return;
  let file: File | undefined;
  if (value.file !== undefined) {
    const f = value.file;
    const media = tool === 'video-translation';
    const max = media ? 512 : tool === 'image-generation' ? 10 : 5;
    if (!fields(f) || !(f.blob instanceof Blob) || f.size !== f.blob.size || !f.size || f.size > max * 1048576 ||
        typeof f.name !== 'string' || typeof f.type !== 'string' || typeof f.lastModified !== 'number' ||
        !(media ? /\.(mp4|mov|webm|mp3|m4a|wav|srt)$/i : /\.(png|jpe?g|webp)$/i).test(f.name)) return;
    file = new File([f.blob], f.name, { type: f.type, lastModified: f.lastModified });
  }
  if (tool === 'video-translation') {
    const t = value.translation;
    if (!file || !fields(t) || !(t.sourceLanguage === '' || language(t.sourceLanguage)) || !language(t.targetLanguage)
      || typeof t.bilingual !== 'boolean' || typeof t.dubbing !== 'boolean'
      || (t.translationPosition !== 'top' && t.translationPosition !== 'bottom')
      || (t.clipLimitSec !== null && t.clipLimitSec !== 180)) return;
    return { tool, file, autoStart: false, translation: { sourceLanguage: t.sourceLanguage, targetLanguage: t.targetLanguage,
      bilingual: t.bilingual, dubbing: t.dubbing, translationPosition: t.translationPosition, clipLimitSec: t.clipLimitSec } };
  }
  const g = value.generation;
  if (!fields(g) || typeof g.prompt !== 'string' || g.prompt.length > 16000 ||
      (g.aspectRatio !== undefined && (typeof g.aspectRatio !== 'string' || !/^[1-9]\d{0,2}:[1-9]\d{0,2}$/.test(g.aspectRatio))) ||
      (g.duration !== undefined && g.duration !== 5 && g.duration !== 10)) return;
  return { tool, file, autoStart: false, generation: { prompt: g.prompt, aspectRatio: g.aspectRatio, duration: g.duration } };
}

async function claimFromLocation() {
  if (new URLSearchParams(location.search).get('auth_popup') === '1') return;
  const cleanup = () => { void sweep().catch(() => undefined); };
  if (window.requestIdleCallback) window.requestIdleCallback(cleanup);
  else window.setTimeout(cleanup, 1000);
  const [path, query] = location.hash.split('?');
  if (path !== '#/workbench') return;
  const params = new URLSearchParams(query);
  const id = params.get('handoff');
  const sample = params.get('sample');
  const fallback = params.get('fallback');
  const demo = sample !== null && ['orbital-dawn', 'sintel', '321', '1'].includes(sample);
  const tool = params.get('tool') ?? (demo && id === null && !fallback ? 'video-translation' : null);
  if (id === null && sample === null && fallback === null) return;
  for (const key of ['handoff', 'sample', 'fallback']) params.delete(key);
  history.replaceState(history.state, '', params.size ? `${path}?${params}` : path);
  if (params.has('jobId') || (tool !== 'video-translation' && tool !== 'image-generation' && tool !== 'video-generation')) return;
  const target = params.get('target');
  const bilingual = params.get('bilingual');
  const dubbing = params.get('dubbing');
  const settings: Partial<Translation> = {};
  if (language(target)) settings.targetLanguage = target;
  if (bilingual === 'off') settings.bilingual = false;
  if (bilingual === 'top' || bilingual === 'bottom') Object.assign(settings, { bilingual: true, translationPosition: bilingual });
  if (dubbing === '1' || dubbing === '0') settings.dubbing = dubbing === '1';
  if (id !== null || fallback === 'reselect') {
    pending = { tool, autoStart: false, reselect: true, ...(tool === 'video-translation' && { translation: settings }) };
    if (id === null) return;
    try {
      const raw = sessionStorage.getItem(pointerKey);
      sessionStorage.removeItem(pointerKey);
      const pointer: unknown = JSON.parse(raw ?? 'null');
      if (!fields(pointer) || pointer.id !== id || pointer.tool !== tool || typeof pointer.expiresAt !== 'number'
          || pointer.expiresAt <= Date.now() || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return;
      pending = decode(await take(id), tool, id, pointer.expiresAt) ?? pending;
    } catch { /* Private browsing and missing records keep the reselect state. */ }
  } else if (tool === 'video-translation' && demo) {
    pending = { tool, sample: 'orbital-dawn', autoStart: true, translation: { dubbing: true, ...settings } };
  }
}

export function claimHandoffOnce() {
  return claim ??= claimFromLocation();
}
export function consumeHandoffIntent(tool: HandoffTool) {
  if (pending?.tool !== tool) return;
  const result = pending;
  pending = undefined;
  return result;
}
