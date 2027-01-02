import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const id = crypto.randomUUID();
const tool = 'image-generation';
const key = 'oc.handoff.v1';
const createdAt = Date.now();
const intent = { id, tool, version: 1, sourcePage: '/', sourceLocale: 'en', autoStart: false,
  createdAt, expiresAt: createdAt + 600000, generation: { prompt: 'private', aspectRatio: '3:2' } };
let db: IDBDatabase;
let idle: () => void;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('requestIdleCallback', (cb: () => void) => { idle = cb; });
  db = await new Promise<IDBDatabase>(resolve => {
    const req = indexedDB.open('opencreator-web-handoff', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('intents', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
  });
  sessionStorage.setItem(key, JSON.stringify({ id, tool, expiresAt: intent.expiresAt }));
  history.replaceState(null, '', `/app#/workbench?tool=${tool}&handoff=${id}`);
});
afterEach(() => {
  db.close();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});
function read(id: string) {
  return new Promise(resolve => {
    const req = db.transaction('intents').objectStore('intents').get(id);
    req.onsuccess = () => resolve(req.result);
  });
}

it('claims and deletes once before rendering, then sweeps only expired records', async () => {
  const store = db.transaction('intents', 'readwrite').objectStore('intents');
  store.put(intent);
  store.put({ ...intent, id: 'old', expiresAt: 1 });
  store.put({ ...intent, id: 'other' });
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await Promise.all([claimHandoffOnce(), claimHandoffOnce()]);
  expect(await read(id)).toBeUndefined();
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(location.hash).toBe('#/workbench?tool=image-generation');
  expect(consumeHandoffIntent('video-generation')).toBeUndefined();
  expect(consumeHandoffIntent(tool)).toMatchObject({ autoStart: false, generation: intent.generation });
  expect(consumeHandoffIntent(tool)).toBeUndefined();
  idle();
  await vi.waitFor(async () => expect(await read('old')).toBeUndefined());
  expect(await read('other')).toEqual({ ...intent, id: 'other' });
});
it.each(['expired', 'mismatch', 'autoStart', 'oversize', 'missing'])('fails closed on %s even with a sample parameter', async problem => {
  const record = { ...intent, autoStart: problem === 'autoStart' };
  if (problem === 'mismatch') sessionStorage.setItem(key, JSON.stringify({ ...intent, tool: 'video-generation' }));
  if (problem === 'expired') record.expiresAt = 1;
  if (problem === 'oversize') record.generation = { prompt: 'x'.repeat(16001), aspectRatio: '1:1' };
  if (problem !== 'missing') db.transaction('intents', 'readwrite').objectStore('intents').put(record);
  history.replaceState(null, '', `${location.href}&sample=321`);
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(consumeHandoffIntent(tool)).toEqual({ tool, reselect: true, autoStart: false });
  expect(location.hash).not.toMatch(/handoff|sample/);
});
it.each(['orbital-dawn', 'sintel', '321', '1'])('normalizes a tool-free sample link %s once', async alias => {
  history.replaceState(null, '', `/app#/workbench?sample=${alias}`);
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(consumeHandoffIntent('video-translation')).toEqual({
    tool: 'video-translation', sample: 'orbital-dawn', autoStart: true, translation: { dubbing: true }
  });
  expect(consumeHandoffIntent('video-translation')).toBeUndefined();
  expect(location.hash).toBe('#/workbench');
});
it('respects an explicit target and subtitles-only mode', async () => {
  history.replaceState(null, '', '/app#/workbench?sample=orbital-dawn&target=en&dubbing=0');
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(consumeHandoffIntent('video-translation')?.translation).toEqual({ targetLanguage: 'en', dubbing: false });
});
it.each(['sample=orbital-dawn', 'sample=321', 'fallback=reselect', 'handoff=missing&sample=321', 'handoff=missing&sample=orbital-dawn'])('accepts only safe public settings for %s', async params => {
  history.replaceState(null, '', `/app#/workbench?tool=video-translation&${params}&lang=zh&target=ja&bilingual=bottom&dubbing=1`);
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(consumeHandoffIntent('video-translation')).toMatchObject({
    ...(params.startsWith('sample=') ? { autoStart: true, sample: 'orbital-dawn' } : { autoStart: false, reselect: true }),
    translation: { targetLanguage: 'ja', bilingual: true, translationPosition: 'bottom', dubbing: true }
  });
  expect(consumeHandoffIntent('video-translation')).toBeUndefined();
  expect(location.hash).not.toMatch(/handoff|fallback|sample/);
});
it('does not claim over a restored job', async () => {
  history.replaceState(null, '', `${location.href}&jobId=existing`);
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(consumeHandoffIntent(tool)).toBeUndefined();
  expect(location.hash).toContain('jobId=existing');
});
it('skips the auth popup without touching the opener pointer or link', async () => {
  history.replaceState(null, '', `/app?auth_popup=1${location.hash}`);
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(sessionStorage.getItem(key)).toContain(id);
  expect(location.hash).toContain(id);
  expect(consumeHandoffIntent(tool)).toBeUndefined();
});
it('clears malformed pointers without starting a sample or accepting arbitrary settings', async () => {
  sessionStorage.setItem(key, '{');
  history.replaceState(null, '', `/app#/workbench?tool=video-translation&handoff=${id}&sample=321&target=unknown&bilingual=x&dubbing=true`);
  const { claimHandoffOnce, consumeHandoffIntent } = await import('./web-handoff-consumer.js');
  await claimHandoffOnce();
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(consumeHandoffIntent('video-translation')).toEqual({
    tool: 'video-translation', translation: {}, reselect: true, autoStart: false
  });
});
