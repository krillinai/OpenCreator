import { Blob as NativeBlob } from 'node:buffer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { createWebAdapters } from '../adapters/web-adapters.js';
import * as gateway from '../adapters/web-gateway-http.js';
import { makeAudioTake, WebJobStore } from '../adapters/web-job-store.js';
import * as engine from '../engine/index.js';
import { installDubbingRuntime } from '../engine/wasm/test-dubbing-runtime.js';
import { TranslationSession } from './translation-session.js';
import { WebExportDialog } from './WebExportDialog.js';
import { WebProgressBar } from './WebProgressBar.js';

let session: TranslationSession;
let store: WebJobStore;
const wav = (ms: number) => engine.encodeMonoWav(new Float32Array(ms * 24).fill(.25), 24000);

beforeEach(() => {
  installDubbingRuntime();
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'test' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    return Response.json({ models: [] });
  }));
  const adapters = createWebAdapters();
  adapters.history.jobStore = adapters.history.service = store = new WebJobStore(crypto.randomUUID());
  adapters.loadEngine = async () => engine;
  session = new TranslationSession(adapters, vi.fn(), 'en');
  session.project = { ...engine.createProject('source.srt:1:1', 'en'), voiceId: 'castor',
    cues: [0, 1, 2].map(i => ({ id: `cue-${i + 1}`, startSec: i, endSec: i + 1,
      sourceText: 'Close the book.', targetText: 'Please close the book immediately.' })) };
});

afterEach(() => {
  cleanup();
  session.dispose();
  session.adapters.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function restoreDraft() {
  const project = session.project;
  const takes = await Promise.all(project.cues.map(async (cue, i) => {
    const take = await engine.fitDubbingSegment({ cue, text: cue.targetText, pending: true, wav: wav([1020, 1040, 1350][i]!) });
    return makeAudioTake(project, { ...take, cueIds: [cue.id], status: i ? 'needs_shorten' : 'pending_fit' });
  }));
  expect(takes[0]?.borrowedWindowMs).toBeUndefined();
  await store.saveProject(project, takes, { jobId: 'dub' });
  await session.restore('dub');
  expect(session.error).toBeUndefined();
}

it('repairs pending and stale red takes in IndexedDB and only redubs the actual overrun', async () => {
  const tts = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(wav(1000));
  const chat = vi.spyOn(gateway, 'chatJson').mockResolvedValue({ items: [{ unit_id: 'C3_0', target_text: 'Close the book.' }] });
  await restoreDraft();
  expect(session.overruns.map(c => c.id)).toEqual(['cue-3']);
  const stored = (await store.loadProject('dub')).audioTakes.sort((a, b) => a.cueId.localeCompare(b.cueId));
  expect(stored.map(t => [t.status, t.speedFactor])).toEqual([['ok', 1.02], ['ok', 1.04], ['needs_shorten', 1.25]]);
  expect(tts).not.toHaveBeenCalled();
  expect(chat).not.toHaveBeenCalled();
  await session.shortenOverruns();
  expect(session.error).toBeUndefined();
  expect(chat).toHaveBeenCalledOnce();
  expect(tts).toHaveBeenCalledOnce();
  expect(JSON.parse(tts.mock.calls[0]![0].canonicalPayload).input).toBe('Close the book.');
  expect(session.overruns).toHaveLength(0);
});

it('finishes paid pending audio locally after cancellation during rewriting', async () => {
  session.id = 'dub';
  session.project.cues = session.project.cues.slice(0, 1);
  const tts = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(wav(1300));
  vi.spyOn(gateway, 'chatJson').mockImplementation(async () => {
    session.cancel();
    throw new DOMException('Cancelled', 'AbortError');
  });
  await session.generate();
  expect(session.error).toBeUndefined();
  expect(tts).toHaveBeenCalledOnce();
  expect(session.segments.get('cue-1')).toMatchObject({ status: 'needs_shorten', speedFactor: 1.25 });
  expect((await store.loadProject('dub')).audioTakes[0]?.status).toBe('needs_shorten');
});

it.each(['en-US', 'zh-CN'] as const)('reports the current round and actual export risk in %s', async locale => {
  await restoreDraft();
  const zh = locale === 'zh-CN';
  session.stageProgress = { step: 'dubbing', startedAtMs: Date.now(), ratio: .79, round: 4, sublabel: 'adapting',
    completedItems: 1, totalItems: 3, chunkIndex: 1, chunkTotal: 2 };
  const bar = render(<LanguageProvider initialPreference={locale}><WebProgressBar session={session} /></LanguageProvider>);
  expect(screen.getByRole('status').textContent).toContain(zh ? '第 4 轮 · 1 / 3 段' : 'Round 4 · 1 / 3 segments');
  expect(screen.getByRole('status').textContent).toContain(zh ? '第 1 / 2 批' : 'Batch 1 / 2');
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('79');
  bar.unmount();
  session.stageProgress = undefined;
  const shorten = vi.spyOn(session, 'shortenOverruns').mockImplementation(() => undefined);
  render(<LanguageProvider initialPreference={locale}>
    <WebExportDialog session={session} close={vi.fn()} review={vi.fn()} />
  </LanguageProvider>);
  expect(screen.getByRole('alert').textContent).toContain(zh ? '有 1 段配音超出 1.10×' : '1 segment exceeds 1.10×');
  expect(screen.getByRole('alert').textContent).toContain('1.25×');
  screen.getByRole('button', { name: zh ? '仍要导出' : 'Export anyway' });
  fireEvent.click(screen.getByRole('button', { name: zh ? '自动缩字重配' : 'Auto-shorten and redub' }));
  expect(shorten).toHaveBeenCalledOnce();
});
