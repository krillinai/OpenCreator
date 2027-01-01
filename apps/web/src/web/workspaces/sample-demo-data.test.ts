import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from '../adapters/web-adapters.js';
import * as engine from '../engine/index.js';
import { sampleCues, sampleTrack, sampleWavs } from './sample-demo-data.js';
import { TranslationSession } from './translation-session.js';

const stem = (language: string) => new Uint8Array(readFileSync(`public/dashboard/templates/sample-sintel-dub-${language}.wav`));
const requests: string[] = [];
let adapters: ReturnType<typeof createWebAdapters>;
let session: TranslationSession;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:demo';
    static revokeObjectURL = vi.fn();
  });
  requests.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    requests.push(url);
    if (url.endsWith('sample-sintel-10s.mp4')) return new Response('video');
    const language = url.match(/sample-sintel-dub-(zh|es|ja)\.wav$/)?.[1];
    if (language) return new Response(stem(language));
    throw new Error(`Unexpected network request: ${url}`);
  }));
  adapters = createWebAdapters();
  adapters.loadEngine = async () => ({
    ...engine, inspectMediaFile: async () => ({ hasAudio: true, hasVideo: true, firstAudioPtsSec: -.02133,
      durationSec: 10.6, estimatedFps: 24, target: engine.computeTargetDimensions({}),
      videoCodec: undefined, decoderCodec: undefined, hdr: false }),
    probeWebCodecsSupport: async () => ({ aac: true, avc: true, opus: true })
  });
  vi.spyOn(adapters.account, 'getState');
  vi.spyOn(adapters.history.jobStore, 'saveProject');
  vi.spyOn(adapters.history.jobStore, 'saveWaveform');
  vi.spyOn(adapters.telemetry, 'trackEvent');
  vi.spyOn(adapters.telemetry, 'trackSampleRun').mockImplementation(() => undefined);
  session = new TranslationSession(adapters, vi.fn());
});

afterEach(() => {
  session.dispose();
  expect(adapters.account.getState).not.toHaveBeenCalled();
  expect(adapters.history.jobStore.saveProject).not.toHaveBeenCalled();
  expect(adapters.history.jobStore.saveWaveform).not.toHaveBeenCalled();
  expect(adapters.telemetry.trackEvent).not.toHaveBeenCalled();
  expect(adapters.paywall.getSnapshot()).toBeFalsy();
  expect(requests.filter(url => /\/v1\/|language-probe/.test(url))).toEqual([]);
  adapters.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function finish(work: Promise<void> | void) {
  await vi.dynamicImportSettled();
  await vi.runAllTimersAsync();
  await work;
  expect(session.error).toBeUndefined();
}

it('has four timed lines for every language in the Web picker', () => {
  expect(engine.languages).toHaveLength(19);
  for (const target of engine.languages) {
    const cues = sampleCues(target);
    expect(cues).toHaveLength(4);
    expect(cues.every(c => c.targetText.trim() && (target === 'en' || c.targetText !== c.sourceText))).toBe(true);
    expect(cues.map(c => [c.startSec, c.endSec])).toEqual([[.3, 2.42], [2.86, 4.64], [5.08, 7.16], [8.56, 10.36]]);
  }
});

it('keeps obsolete recording notices out of web copy', () => {
  const obsolete = /pre-?recorded|[预預]\u5f55|預\u9304/i;
  const files = readdirSync('src/web', { recursive: true, encoding: 'utf8' }).filter(f => /\.(tsx?|css)$/.test(f));
  expect(files.filter(f => obsolete.test(readFileSync(`src/web/${f}`, 'utf8')))).toEqual([]);
});

it.each([
  ['zh', [0, 27840, 68040, 92760, 112920]],
  ['es', [0, 38280, 63000, 89640, 113160]],
  ['ja', [0, 35760, 72840, 116400, 135360]]
] as const)('splits %s into valid 24 kHz PCM WAVs without losing any samples', async (language, offsets) => {
  const wav = stem(language);
  const track = sampleTrack(language === 'zh' ? 'zh_cn' : language)!;
  expect(track.offsets).toEqual(offsets);
  expect(track.offsets[track.offsets.length - 1]! * 2 + 44).toBe(wav.byteLength);
  const clips = sampleWavs(wav.buffer, track);
  expect(clips).toHaveLength(4);
  const pcm: Buffer[] = [];
  for (const clip of clips) {
    const data = await clip.arrayBuffer();
    const view = new DataView(data);
    expect(view.getUint32(4, true)).toBe(data.byteLength - 8);
    expect(view.getUint32(40, true)).toBe(data.byteLength - 44);
    expect(engine.decodeWavMonoFloat32(data).sampleRate).toBe(24000);
    pcm.push(Buffer.from(data, 44));
  }
  expect(Buffer.concat(pcm).equals(wav.subarray(44))).toBe(true);
});

it.each([
  ['en-US', 'en', 'es', true], ['en-US', 'en', 'es', false], ['zh-CN', 'en', 'zh_cn', true],
  ['zh-TW', 'en', 'zh_cn', true], ['zh', 'en', 'zh_cn', false], ['zh-CN', 'ja', 'ja', true],
  ['en-US', 'zh_tw', 'zh_tw', false], ['zh-CN', 'es', 'es', true]
] as const)('streams %s / %s as %s with four local clips (automatic=%s)', async (sampleLocale, targetLanguage, target, automatic) => {
  session.change({ dubbing: automatic, targetLanguage });
  const created = vi.fn();
  const started = session.start(undefined, created, { sampleLocale });
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(automatic ? 1200 : 1500);
  expect(session.project.cues).toHaveLength(2);
  expect(session.pending).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(automatic ? 1300 : 2100);
  expect(session.project.cues).toHaveLength(4);
  expect(session.pending).toHaveLength(2);
  await finish(started);
  expect(session.isSample).toBe(true);
  expect(session.id).toBeUndefined();
  expect(created).not.toHaveBeenCalled();
  expect(session.project.firstAudioPtsSec).toBe(0);
  expect(session.project.targetLanguage).toBe(target);
  expect(session.project.cues).toEqual(sampleCues(target));
  if (!automatic) {
    expect(session.segments.size).toBe(0);
    expect(requests).toHaveLength(1);
    await finish(session.generateSelected());
  }
  expect(session.sampleNotice).toBe(false);
  const language = target.split('_')[0]!;
  expect(requests[1]).toMatch(`sample-sintel-dub-${language}.wav`);
  expect(session.project).toMatchObject({ voiceModel: 'grok-tts', durationSec: 10.6 });
  expect(session.sampleCast).toEqual(['liora', 'orion', 'orion', 'liora']);
  expect(session.completed).toBe('dubbing');
  expect(vi.mocked(adapters.telemetry.trackSampleRun).mock.calls).toEqual([['start'], ['dub_complete']]);
  expect(session.segments.size).toBe(4);
  expect([...session.segments.values()].every(t => t.speedFactor === 1 && t.samples.length > 0)).toBe(true);
  const cue = session.project.cues[0]!;
  for (const custom of [() => session.generate(cue), () => session.generate(cue, true),
    () => session.redubDialogue(cue, 'Custom'), () => session.change({ voiceId: 'other' }), () => session.generateSelected(true)]) {
    session.sampleNotice = false;
    await custom();
    expect(session.sampleNotice).toBe(true);
  }
  session.change({ cues: session.project.cues.map(c => c === cue ? { ...c, targetText: 'Edit' } : c) });
  await session.flush();
  expect(session.segments.size).toBe(3);
  session.undo();
  expect(session.segments.size).toBe(4);
  expect(requests).toHaveLength(2);
});

it('keeps unsupported dubbing silent until explicitly requested', async () => {
  session.change({ targetLanguage: 'fr', dubbing: true });
  await finish(session.start(undefined, vi.fn()));
  expect(session.completed).toBe('translate');
  expect(session.project.cues[0]?.targetText).toBe('Je cherche quelqu’un.');
  expect(session.sampleNotice).toBe(false);
  await session.generateSelected();
  expect(session.sampleNotice).toBe(true);
  expect(session.segments.size).toBe(0);
  expect(requests).toHaveLength(1);
});

it('aborts the streaming timer on leaving the studio', async () => {
  const work = session.start(undefined, vi.fn());
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(1200);
  session.dispose();
  await work;
  expect(vi.getTimerCount()).toBe(0);
  expect(session.completed).toBeUndefined();
  expect(session.project.cues.length).toBeGreaterThan(0);
  expect(session.project.cues.length).toBeLessThan(4);
});
