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
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function mockEnglishSample() {
  const sample = new NativeFile(['demo'], 'sample-10s.mp4', { lastModified: 0 }) as unknown as File;
  const load = adapters.loadEngine;
  adapters.loadEngine = async () => ({ ...await load(), sampleVideo: async () => sample });
  transcribe.mockResolvedValueOnce({ ...chunk, language: 'english', text: 'Hello', segments: [{ start: 0, end: 2, text: 'Hello' }] });
}

it.each([['en', 'zh_cn'], ['ja', 'ja']])('translates the built-in English sample with target %s as %s', async (target, expected) => {
  mockEnglishSample();
  session.change({ targetLanguage: target });
  await session.start(undefined, vi.fn());
  expect(session.error).toBeUndefined();
  expect(session.languageConflict).toBe(false);
  expect(session.completed).toBe('translate');
  expect(session.project.cues[0]?.targetText).toBe(expected);
  const saved = await adapters.history.jobStore.loadProject(session.id!);
  expect(saved.project?.targetLanguage).toBe(expected);
});

it.each([false, true])('matches the sample voice to Chinese unless manually selected (manual=%s)', async manual => {
  mockEnglishSample();
  const queue = vi.spyOn(engine.DubbingQueue.prototype, 'run').mockResolvedValue([]);
  adapters.ttsPreview.getTtsVoices = async () => ({ provider: 'openai', model: 'grok-tts', voices: [
    { id: 'eve', name: 'Eve', provider: 'openai', previewLanguages: ['en'] },
    { id: 'iris', name: 'Iris', provider: 'openai', previewLanguages: ['zh'] }
  ] });
  session.change({ targetLanguage: 'en', dubbing: true });
  session.setDefaultVoice('eve');
  if (manual) session.change({ voiceId: 'atlas' });
  await session.start(undefined, vi.fn());
  expect(queue).toHaveBeenCalledOnce();
  expect(session.project).toMatchObject({ targetLanguage: 'zh_cn', voiceId: manual ? 'atlas' : 'iris' });
});

it('waits for same-language confirmation and dubs once after resuming the saved transcript', async () => {
  const queue = vi.spyOn(engine.DubbingQueue.prototype, 'run').mockResolvedValue([]);
  session.change({ dubbing: true, voiceId: 'eve' });
  await session.start(file, vi.fn());
  const id = session.id!;
  session.dispose();
  session = new TranslationSession(adapters, vi.fn(), 'zh_cn');
  await session.restore(id);
  expect(session.languageConflict).toBe(true);
  expect(queue).not.toHaveBeenCalled();
  await session.continueTranslation('zh_cn');
  expect(session.completed).toBe('dubbing');
  await session.continueTranslation('zh_cn');
  await session.resume();
  await session.resume(true);
  expect(queue).toHaveBeenCalledOnce();
  expect(brief).toHaveBeenCalledOnce();
  expect(transcribe).toHaveBeenCalledOnce();
});

it('allows one deliberate preview upgrade without rerunning full transcription or dubbing', async () => {
  const queue = vi.spyOn(engine.DubbingQueue.prototype, 'run').mockResolvedValue([]);
  session.engine = await adapters.loadEngine();
  const media = await session.engine.inspectMediaFile(file);
  vi.spyOn(session.engine, 'inspectMediaFile').mockResolvedValue({ ...media, durationSec: 240 });
  session.change({ dubbing: true, voiceId: 'eve', clipLimitSec: 180 });
  await session.start(file, vi.fn(), { confirmSameLanguage: true });
  expect(session.project.clipLimitSec).toBe(180);
  expect(queue).toHaveBeenCalledOnce();
  await session.resume(true);
  expect(session.project.clipLimitSec).toBeNull();
  expect(session.completed).toBe('dubbing');
  await session.resume(true);
  expect(transcribe).toHaveBeenCalledTimes(2);
  expect(queue).toHaveBeenCalledTimes(2);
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
