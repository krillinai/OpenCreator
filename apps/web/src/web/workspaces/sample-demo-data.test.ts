import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from '../adapters/web-adapters.js';
import * as engine from '../engine/index.js';
import { sampleCues, sampleWavs } from './sample-demo-data.js';
import { TranslationSession } from './translation-session.js';

const wav = new Uint8Array(readFileSync('public/dashboard/templates/sample-321-dub-zh.wav'));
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
    if (url.endsWith('sample-321-10s.mp4')) return new Response('video');
    if (url.endsWith('sample-321-dub-zh.wav')) return new Response(wav);
    throw new Error(`Unexpected network request: ${url}`);
  }));
  adapters = createWebAdapters();
  adapters.loadEngine = async () => ({
    ...engine, inspectMediaFile: async () => ({ hasAudio: true, hasVideo: true, firstAudioPtsSec: -.02133,
      durationSec: 10.75, estimatedFps: 24, target: engine.computeTargetDimensions({}),
      videoCodec: undefined, decoderCodec: undefined, hdr: false }),
    probeWebCodecsSupport: async () => ({ aac: true, avc: true, opus: true })
  });
  vi.spyOn(adapters.account, 'getState');
  vi.spyOn(adapters.history.jobStore, 'saveProject');
  vi.spyOn(adapters.telemetry, 'trackEvent');
  session = new TranslationSession(adapters, vi.fn());
});

afterEach(() => {
  session.dispose();
  expect(adapters.account.getState).not.toHaveBeenCalled();
  expect(adapters.history.jobStore.saveProject).not.toHaveBeenCalled();
  expect(adapters.telemetry.trackEvent).not.toHaveBeenCalled();
  expect(adapters.paywall.getSnapshot()).toBeFalsy();
  expect(requests.filter(url => url.includes('/v1/'))).toEqual([]);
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

it('has six timed lines for every language in the Web picker', () => {
  for (const target of engine.languages) {
    const cues = sampleCues(target);
    expect(cues).toHaveLength(6);
    expect(cues.every(c => c.targetText.trim() && (target === 'en' || c.targetText !== c.sourceText))).toBe(true);
    expect(cues.map(c => c.startSec)).toEqual([0, 1.75, 3.83, 6.09, 7.71, 9.54]);
  }
});

it('splits the real stem into valid 24 kHz PCM WAVs without losing any samples', async () => {
  const clips = sampleWavs(wav.buffer);
  expect(clips).toHaveLength(6);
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

it.each([true, false])('streams the six captions and uses only the local stem for Chinese (automatic=%s)', async automatic => {
  session.change({ dubbing: automatic, targetLanguage: automatic ? 'en' : 'zh_tw' });
  const created = vi.fn();
  const started = session.start(undefined, created);
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(automatic ? 1200 : 1500);
  expect(session.project.cues).toHaveLength(3);
  expect(session.pending).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(automatic ? 1300 : 2100);
  expect(session.project.cues).toHaveLength(6);
  expect(session.pending).toHaveLength(3);
  await finish(started);
  expect(session.isSample).toBe(true);
  expect(session.id).toBeUndefined();
  expect(created).not.toHaveBeenCalled();
  expect(session.project.firstAudioPtsSec).toBe(0);
  expect(session.project.targetLanguage).toBe(automatic ? 'zh_cn' : 'zh_tw');
  if (!automatic) {
    expect(session.segments.size).toBe(0);
    await finish(session.generateSelected());
  }
  expect(session.completed).toBe('dubbing');
  expect(session.segments.size).toBe(6);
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
  expect(session.segments.size).toBe(5);
  session.undo();
  expect(session.segments.size).toBe(6);
  expect(requests).toHaveLength(2);
});

it('shows Japanese subtitles without fetching or attaching the Chinese recording', async () => {
  session.change({ targetLanguage: 'ja', dubbing: true });
  await finish(session.start(undefined, vi.fn()));
  expect(session.completed).toBe('translate');
  expect(session.project.cues[0]?.targetText).toBe('君は3時間勉強した。');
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
  expect(session.project.cues.length).toBeLessThan(6);
});
