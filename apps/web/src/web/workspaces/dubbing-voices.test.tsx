import { Blob as NativeBlob } from 'node:buffer';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { createWebAdapters } from '../adapters/web-adapters.js';
import * as gateway from '../adapters/web-gateway-http.js';
import { makeAudioTake, WebJobStore } from '../adapters/web-job-store.js';
import * as engine from '../engine/index.js';
import { installDubbingRuntime } from '../engine/wasm/test-dubbing-runtime.js';
import { TranslationSession } from './translation-session.js';
import { DubbingControls } from './WebVideoPreviewPane.js';

const wav = (seconds: number) => engine.encodeMonoWav(new Float32Array(24000 * seconds).fill(.2), 24000);
const refresh = vi.fn();
let session: TranslationSession;
let store: WebJobStore;
const requests: { model: string; voice: string; key: string }[] = [];

beforeEach(async () => {
  installDubbingRuntime();
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'test' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (path.endsWith('/audio/speech')) {
      const { model, voice } = JSON.parse(String(init.body));
      requests.push({ model, voice, key: new Headers(init.headers).get('Idempotency-Key')! });
      return new Response(wav(voice === 'atlas' ? 2 : 2.1));
    }
    return Response.json({ models: [] });
  }));
  vi.spyOn(gateway, 'chatJson').mockResolvedValue({ items: [] });
  const adapters = createWebAdapters();
  adapters.ttsPreview.getTtsVoices = async () => ({ provider: 'openai', model: 'grok-tts',
    voices: ['Atlas', 'Castor'].map(name => ({ id: name.toLowerCase(), name, provider: 'openai' as const })) });
  adapters.history.jobStore = adapters.history.service = store = new WebJobStore(crypto.randomUUID());
  adapters.loadEngine = async () => engine;
  session = new TranslationSession(adapters, refresh, 'en');
  const project = { ...engine.createProject('voices.srt:2:1', 'en'), voiceId: 'atlas',
    cues: [0, 1].map(i => ({ id: `cue-${i + 1}`, startSec: i, endSec: i + 1, sentenceId: 1,
      sourceText: 'text', targetText: 'Please close the book. '.repeat(6) })) };
  const take = await engine.fitDubbingSegment({ cue: { ...project.cues[0]!, endSec: 2 }, text: 'Read.', wav: wav(2) });
  await store.saveProject(project, [await makeAudioTake(project, { ...take, unitId: 'S1_0', cueIds: ['cue-1', 'cue-2'] })], { jobId: 'job' });
  await session.restore('job');
  expect(session.error).toBeUndefined();
});

afterEach(async () => {
  refresh.mockReset();
  cleanup();
  await session.flush();
  session.dispose();
  session.adapters.dispose();
  requests.length = 0;
  gateway.clearCsrfToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function show(locale: 'en-US' | 'zh-CN' = 'en-US') {
  const content = () => <LanguageProvider initialPreference={locale}><DubbingControls session={session} /></LanguageProvider>;
  const view = render(content());
  refresh.mockImplementation(() => view.rerender(content()));
  await screen.findByText('Atlas');
}

function choose(name: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Voice ·/ }));
  fireEvent.click(within(screen.getByRole('list')).getByText(name));
}

it.each(['en-US', 'zh-CN'] as const)('requires explicit confirmation and scopes each full rerun to fresh request keys in %s', async locale => {
  await show(locale);
  const zh = locale === 'zh-CN';
  const original = session.segments;
  const regenerate = () => screen.getByRole('button', { name: zh ? '重新生成全部配音' : 'Regenerate all dubbing' });
  expect(regenerate()).toBeEnabled();
  expect(screen.getByText(zh ? '预计 2 积分' : 'About 2 credits')).toBeVisible();
  fireEvent.click(regenerate());
  expect(screen.getByText(zh ? '重新生成全部 2 句？约 2 积分' : 'Regenerate all 2 lines? About 2 credits')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: zh ? '取消' : 'Cancel' }));
  expect(session.segments).toBe(original);
  expect(requests).toHaveLength(0);
  expect(gateway.chatJson).not.toHaveBeenCalled();
  const generate = vi.spyOn(session, 'generateSelected');
  for (let i = 0; i < 2; i++) {
    fireEvent.click(regenerate());
    fireEvent.click(screen.getByRole('button', { name: zh ? '确认重新生成' : 'Confirm regenerate' }));
    await act(async () => { await generate.mock.results.at(-1)!.value; });
    expect(session.error).toBeUndefined();
    expect(session.fullyDubbed).toBe(true);
  }
  expect(requests.map(r => r.voice)).toEqual(['atlas', 'atlas']);
  expect(new Set(requests.map(r => r.key)).size).toBe(2);
  expect(session.segments.get('cue-1')).not.toBe(original.get('cue-1'));
});

it('keeps Atlas active until Castor generates and switches both paid groups back instantly after reload', async () => {
  await show();
  const atlas = session.segments;
  choose('Castor');
  expect(screen.getByRole('status')).toHaveTextContent('Active dubbing is Atlas (2/2)');
  expect(screen.getByText('About 2 credits')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Generate with Castor' })).toBeEnabled();
  expect(session.previewDubbed).toBe(true);
  expect(session.segments).toBe(atlas);
  expect(session.project.voiceId).toBe('atlas');
  await act(async () => { await session.flush(); });
  expect((await store.loadProject('job')).project?.voiceId).toBe('atlas');
  choose('Atlas');
  expect(session.segments).toBe(atlas);
  expect(requests).toHaveLength(0);
  choose('Castor');
  const generate = vi.spyOn(session, 'generateSelected');
  fireEvent.click(screen.getByRole('button', { name: 'Generate with Castor' }));
  await act(async () => { await generate.mock.results[0]!.value; });
  expect(session.error).toBeUndefined();
  expect(session.project.voiceId).toBe('castor');
  const castor = session.segments;
  expect(castor.get('cue-2')?.speedFactor).toBeCloseTo(1.05);
  choose('Atlas');
  expect(session.segments).toBe(atlas);
  choose('Castor');
  expect(session.segments).toBe(castor);
  await act(async () => { await session.flush(); await session.restore('job'); });
  expect(session.project.voiceId).toBe('castor');
  expect(session.segments.get('cue-1')?.speedFactor).toBeCloseTo(1.05);
  choose('Atlas');
  expect(session.segments.size).toBe(2);
  expect(session.segments.get('cue-1')).toBe(session.segments.get('cue-2'));
  expect(session.segments.get('cue-1')?.speedFactor).toBe(1);
  expect(requests.map(r => r.voice)).toEqual(['castor']);
  expect(gateway.chatJson).not.toHaveBeenCalled();
});

it('routes single-line edits to the active voice and isolates matching voice IDs across models', async () => {
  session.change({ voiceModel: 'tts-1', voiceId: 'atlas' });
  expect(session.project.voiceModel).toBe('grok-tts');
  expect(Math.ceil(session.estimate)).toBe(5);
  await session.generate(session.project.cues[0]);
  const original = session.segments;
  await session.generateSelected();
  expect(session.project.voiceModel).toBe('tts-1');
  expect(session.segments).not.toBe(original);
  session.change({ voiceModel: 'grok-tts', voiceId: '' });
  expect(session.segments).toBe(original);
  expect(requests.map(r => r.model)).toEqual(['grok-tts', 'tts-1']);
  expect((await store.loadProject('job')).audioTakes.map(t => t.voiceModel).sort()).toEqual(['grok-tts', 'tts-1']);
});

it('keeps the original export track when the new voice fails before returning any audio', async () => {
  const original = session.segments;
  session.change({ voiceId: 'castor' });
  vi.spyOn(gateway, 'idempotentCall').mockRejectedValue(new gateway.GatewayError('invalid', 422, 'invalid'));
  await session.generateSelected();
  expect(session.error).toMatchObject({ status: 422 });
  expect(session.project.voiceId).toBe('atlas');
  expect(session.segments).toBe(original);
  expect(session.failedDubbingLines).toBe(0);
  const mix = vi.fn<typeof engine.mixDubbedAudioTrack>().mockRejectedValue(new DOMException('Stop at mixer', 'AbortError'));
  session.engine = { ...engine, mixDubbedAudioTrack: mix };
  await session.export('audio');
  expect(mix.mock.calls[0]![0].segments[0]).toBe(original.get('cue-1'));
  expect((await store.loadProject('job')).project?.voiceId).toBe('atlas');
});

it('recovers an old draft saved while the selected voice had no recordings', async () => {
  await store.saveProject({ ...session.project, voiceId: 'castor' }, [], { jobId: 'job' });
  await session.restore('job');
  expect(session.selectedVoice.voiceId).toBe('castor');
  expect(session.project.voiceId).toBe('atlas');
  expect(session.segments.size).toBe(2);
  expect((await store.loadProject('job')).project?.voiceId).toBe('atlas');
  expect(requests).toHaveLength(0);
});
