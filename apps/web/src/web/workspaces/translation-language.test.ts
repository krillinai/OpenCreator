import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from '../adapters/web-adapters.js';
import { WebJobStore } from '../adapters/web-job-store.js';
import * as engine from '../engine/index.js';
import { TranslationSession } from './translation-session.js';

const file = new NativeFile(['audio'], 'sample.wav') as unknown as File;
const text = '這是沒有標點的中文';
const chunk = { chunkStartSec: 0, language: 'chinese', text, segments: [{ start: 0, end: 2, text }] };
const transcribe = vi.fn(async () => chunk);
const brief = vi.fn(async () => ({ terms: [] }));
let adapters: ReturnType<typeof createWebAdapters>;
let session: TranslationSession;

beforeEach(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:audio';
    static revokeObjectURL = vi.fn();
  });
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'test' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    return Response.json({ models: [] });
  }));
  adapters = createWebAdapters();
  adapters.history.jobStore = adapters.history.service = new WebJobStore(crypto.randomUUID());
  adapters.loadEngine = async () => ({
    ...engine, subtitleEngine: () => 'legacy',
    inspectMediaFile: async () => ({ hasVideo: false, hasAudio: true, firstAudioPtsSec: 0, durationSec: 2,
      estimatedFps: 30, target: engine.computeTargetDimensions({}), videoCodec: undefined, decoderCodec: undefined, hdr: false }),
    extractAudio: async () => ({ firstAudioPtsSec: 0, chunks: [{ index: 0, blob: new Blob(), startSec: 0,
      durationSec: 2, filename: 'sample.wav', format: 'wav', skippedSilent: false }] }),
    transcribeChunk: transcribe, extractTranslationBrief: brief,
    translateCueBatches: async (cues, options) => {
      const translated = cues.map(c => ({ ...c, targetText: options.targetLanguage }));
      await options.onBatch?.(translated);
      return translated;
    }
  });
  session = new TranslationSession(adapters, vi.fn(), 'zh_cn');
});

afterEach(() => {
  session.dispose();
  adapters.dispose();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('skips the ASR reminder only after confirming the matching target in the composer', async () => {
  await session.start(file, vi.fn(), { confirmSameLanguage: true });
  expect(session.completed).toBe('translate');
  expect(brief).toHaveBeenCalledOnce();
  expect(transcribe).toHaveBeenCalledOnce();
});

it('persists raw ASR before any translation and resumes from the checkpoint after reload', async () => {
  await session.start(file, vi.fn());
  expect(session.error).toBeUndefined();
  expect(brief).not.toHaveBeenCalled();
  const id = session.id!;
  session.dispose();
  session = new TranslationSession(adapters, vi.fn(), 'zh_cn');
  await session.restore(id);
  expect(session.project.transcript?.chunks).toEqual([chunk]);
  expect(session.languageConflict).toBeTruthy();
  await session.resume();
  expect(brief).not.toHaveBeenCalled();
  await session.continueTranslation('en');
  expect(session.project.cues[0]?.targetText).toBe('en');
  expect((await adapters.history.jobStore.loadProject(id)).project?.targetLanguage).toBe('en');
  expect(transcribe).toHaveBeenCalledTimes(1);
});

it.each([['zh', 'zh_cn'], ['zh-Hant', 'zh_cn'], ['Mandarin', 'zh_tw'], ['chinese', 'zh_tw'],
  ['English', 'en'], ['en-US', 'en'], ['ja', 'ja']])('pauses %s to %s until explicitly approved', async (language, targetLanguage) => {
  transcribe.mockResolvedValueOnce({ ...chunk, language });
  session.change({ targetLanguage });
  await session.start(file, vi.fn());
  expect(brief).not.toHaveBeenCalled();
  expect(session.languageConflict).toBeTruthy();
  await session.continueTranslation(targetLanguage);
  expect(session.completed).toBe('translate');
  expect(session.project.cues[0]?.targetText).toBe(targetLanguage);
  expect(transcribe).toHaveBeenCalledTimes(1);
});

it.each([['zh_tw', 'zh_cn'], ['zh_cn', 'zh_cn'], [undefined, 'en']])(
  'does not prompt again for an explicit choice or a different target', async (sourceLanguage, targetLanguage) => {
    session.change({ sourceLanguage, targetLanguage });
    await session.start(file, vi.fn());
    expect(session.completed).toBe('translate');
    expect(brief).toHaveBeenCalledOnce();
  });
