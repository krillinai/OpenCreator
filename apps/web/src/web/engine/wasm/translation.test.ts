import { afterEach, expect, it, vi } from 'vitest';
import { clearCsrfToken } from '../../adapters/web-gateway-http.js';
import { createProject } from '../types.js';
import { checkpointChat, subtitleEngine, subtitleInput } from './translation.js';

afterEach(() => {
  vi.unstubAllGlobals();
  clearCsrfToken();
  localStorage.removeItem('oc_web_subtitle_engine');
  history.replaceState(null, '', '/');
});

it('defaults to WebAssembly and allows an explicit override of the emergency switch', () => {
  expect(subtitleEngine()).toBe('wasm');
  localStorage.setItem('oc_web_subtitle_engine', 'legacy');
  expect(subtitleEngine()).toBe('legacy');
  history.replaceState(null, '', '/app?subtitle_engine=wasm#/dashboard');
  expect(subtitleEngine()).toBe('wasm');
  localStorage.removeItem('oc_web_subtitle_engine');
  history.replaceState(null, '', '/app?subtitle_engine=legacy');
  expect(subtitleEngine()).toBe('legacy');
});

it('uses full text, absolute word anchors, independent aspect limits and explicit script preferences', () => {
  const chunks = [{ chunkStartSec: 1, language: 'chinese', text: '試著', words: [
    { word: '試', start: 0, end: 1 }, { word: '著', start: 1, end: 1 }
  ] }, { chunkStartSec: 2, text: '走', segments: [{ text: '走', start: 1, end: 2 }] }];
  expect(subtitleInput({ chunks, portrait: true }, 4, 'en')).toEqual({
    transcript: { text: '試著走', words: [{ text: '試', start: 1, end: 2 }, { text: '走', start: 3, end: 4 }] },
    duration: 4, origin: 'zh_cn', target: 'en', maxOutputTokens: 4096,
    parallelism: 3, maxSourceCharacters: 16, hardSourceCharacters: 18, maxTargetCharacters: 42, hardTargetCharacters: 48
  });
  expect(subtitleInput({ chunks, portrait: false }, 4, 'en', 'zh_tw')).toMatchObject({
    origin: 'zh_tw', maxSourceCharacters: 22, hardSourceCharacters: 25, maxTargetCharacters: 48, hardTargetCharacters: 54
  });
  expect(subtitleInput({ chunks, portrait: true }, 4, 'zh_cn', 'en')).toMatchObject({
    maxSourceCharacters: 42, hardSourceCharacters: 48, maxTargetCharacters: 16, hardTargetCharacters: 18
  });
  expect(subtitleInput({ chunks, portrait: true }, 4, 'ko', 'ja')).toMatchObject({
    maxSourceCharacters: 16, hardSourceCharacters: 18, maxTargetCharacters: 16, hardTargetCharacters: 18
  });
});

it('returns a cached reply to the worker without waiting for disk', async () => {
  const project = createProject('abc', 'en');
  const chat = checkpointChat(project, 'owner', () => new Promise<void>(() => {}), async () => ({ terms: [] }));
  const result = chat('translate', 'system', 'prompt', 4096, new AbortController().signal);
  expect(await Promise.race([result, new Promise(resolve => setTimeout(resolve, 500))])).toBe('{"terms":[]}');
  expect(Object.values(project.chatCache!)).toEqual(['{"terms":[]}']);
});

it('replays successful calls locally and keeps the same logical key on failed-call recovery', async () => {
  const keys: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ stream: true, reasoning_effort: 'none', max_tokens: 4096, temperature: 0.2 });
    expect(body).not.toHaveProperty('stream_options');
    expect(body.messages[1].content).toBe('original prompt');
    keys.push(new Headers(init.headers).get('Idempotency-Key')!);
    if (keys.length === 2) return Response.json({ error: { code: 'credits_insufficient' } }, { status: 402 });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"terms":[]}' } }] });
  });
  const project = createProject('abc', 'en');
  const save = vi.fn(async () => undefined);
  const run = (data: typeof project) => {
    const chat = checkpointChat(data, 'owner', save, work => work('owner'));
    return () => chat('group', 'system', 'original prompt', 8192, new AbortController().signal);
  };
  const first = run(project);
  await first();
  await expect(first()).rejects.toMatchObject({ status: 402 });
  const restored = run(structuredClone(project));
  expect(await restored()).toBe('{"terms":[]}');
  await restored();
  expect(save).toHaveBeenCalledTimes(2);
  expect(keys).toHaveLength(3);
  expect(keys[0]).not.toBe(keys[1]);
  expect(keys[2]).toBe(keys[1]);
});
