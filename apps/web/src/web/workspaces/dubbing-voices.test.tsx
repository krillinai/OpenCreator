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
import { TranslationResult } from './TranslationResult.js';
import { projectTimeline, serializeSrtVariant, toRenderCue } from '../engine/subtitle/srt.js';
import { mapTimeline } from './WebSubtitleTimeline.js';
import { distributeDialogue } from '../engine/subtitle/dubbing-captions.js';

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
  const take = await engine.fitDubbingSegment({ cue: { ...project.cues[0]!, endSec: 2 },
    text: project.cues.map(c => c.targetText.trim()).join(' '), wav: wav(2) });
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
  expect(castor.get('cue-2')?.speedFactor).toBeCloseTo(2.1 / 1.96);
  choose('Atlas');
  expect(session.segments).toBe(atlas);
  choose('Castor');
  expect(session.segments).toBe(castor);
  await act(async () => { await session.flush(); await session.restore('job'); });
  expect(session.project.voiceId).toBe('castor');
  expect(session.segments.get('cue-1')?.speedFactor).toBeCloseTo(2.1 / 1.96);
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

it('syncs a shortened four-line take to captions, isolates voices and undoes both text and audio offline after reload', async () => {
  const original = ['Lin Xiaoyu used four highlighters', 'to turn a 142-page textbook cyberpunk,',
    'pulled three all-nighters,', 'and got 38 on his report card.'];
  const short = 'Lin Xiaoyu used four highlighters to make a 142-page textbook cyberpunk, pulled three all-nighters, and got 38.';
  const cues = original.map((targetText, i) => ({ id: `cue-${i+1}`, sourceText: '原文', targetText,
    sentenceId: 1, startSec: i * 1.62, endSec: (i+1) * 1.62 }));
  const project = { ...session.project, cues, durationSec: 6.48 };
  const old = await engine.fitDubbingSegment({ cue: { ...cues[0]!, endSec: 6.48 }, text: original.join(' '), wav: wav(8.49) });
  const other = await engine.fitDubbingSegment({ cue: { ...cues[0]!, endSec: 6.48 }, text: original.join(' '), wav: wav(6.48) });
  const take = { ...old, cueIds: cues.map(c => c.id), unitId: 'S1_0' };
  await store.saveProject(project, [await makeAudioTake(project, take),
    await makeAudioTake({ ...project, voiceId: 'castor' }, { ...take, ...other })], { jobId: 'lesson' });
  await session.restore('lesson');
  vi.mocked(gateway.chatJson).mockResolvedValue({ items: [{ unit_id: 'S1_0', target_text: short }] });
  const synth = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(wav(7.515));
  await session.generate(session.project.cues[0], true);
  expect(session.error).toBeUndefined();
  expect(session.segments.get('cue-1')?.spokenText).toBe(short);
  const texts = () => session.project.cues.map(c => c.targetText);
  expect(texts().join(' ')).toBe(short);
  expect(texts().every(Boolean)).toBe(true);
  expect(texts()[1]).toMatch(/cyberpunk,$/);
  expect(texts()[2]).toMatch(/all-nighters,$/);
  const synced = texts();
  expect(projectTimeline(session.project).map(c => toRenderCue(c).primary)).toEqual(synced);
  const file = await store.openArtifact('lesson', 'lesson:subtitle');
  const srt = await file.text();
  for (const line of synced) expect(srt).toContain(`\n${line}\n`);
  expect(srt).not.toContain('report card');
  expect(synth).toHaveBeenCalledTimes(1);
  synth.mockClear();
  await session.restore('lesson');
  expect(session.fullyDubbed).toBe(true);
  expect(session.segments.get('cue-4')?.spokenText).toBe(short);
  session.change({ voiceId: 'castor' });
  expect(session.project.voiceId).toBe('castor');
  expect(texts()).toEqual(original);
  expect(session.segments.get('cue-4')?.speedFactor).toBe(1);
  await session.flush();
  await session.restore('lesson');
  session.change({ voiceId: 'atlas' });
  expect(texts()).toEqual(synced);
  const content = () => <LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>;
  const view = render(content());
  refresh.mockImplementation(() => view.rerender(content()));
  synced.forEach((line, i) => expect(screen.getByLabelText(`Translation ${i+1}`)).toHaveValue(line));
  const undo = vi.spyOn(session, 'undoRewrite');
  fireEvent.click(screen.getByLabelText('Undo script edit'));
  await act(async () => { await undo.mock.results[0]!.value; });
  expect(texts()).toEqual(original);
  await act(async () => { await session.restore('lesson'); });
  expect(texts()).toEqual(original);
  expect(session.fullyDubbed).toBe(true);
  expect(await session.segments.get('cue-4')!.wav.arrayBuffer()).toEqual(await old.wav.arrayBuffer());
  expect(session.segments.get('cue-1')?.speedFactor).toBe(old.speedFactor);
  expect(synth).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
});

it('keeps mixed CJK and English words intact and clears unspoken trailing rows', () => {
  const rows = session.project.cues.map((c, i) => ({ ...c, targetText: i ? '旧稿' : '', startSec: i, endSec: i ? 4 : 1 }));
  expect(distributeDialogue('甲乙丙丁戊己庚辛', rows)).toEqual(['甲乙', '丙丁戊己庚辛']);
  expect(distributeDialogue('甲乙，WebCodecs 也可以。', rows)).toEqual(['甲乙，', 'WebCodecs 也可以。']);
  expect(distributeDialogue('can’t', rows)).toEqual(['can’t', '']);
  expect(distributeDialogue('142-page', rows)).toEqual(['142-page', '']);
  expect(distributeDialogue('Well done!', [...rows, ...rows])).toEqual(['Well', 'done!', '', '']);
  expect(distributeDialogue('好。', [...rows, ...rows])).toEqual(['好。', '', '', '']);
});

it('keeps synced captions and their recording when undoing an earlier unrelated edit', async () => {
  const original = session.project.cues;
  session.change({ cues: [...original, { ...original[1]!, id: 'cue-3', sentenceId: 2, startSec: 2, endSec: 3 }] });
  await session.redubDialogue(original[0]!, 'One, two.');
  session.undo();
  expect(session.project.cues.map(c => c.targetText)).toEqual(['One,', 'two.']);
  expect(session.fullyDubbed).toBe(true);
});

it('syncs a manually edited script and undoes subtitles and recording together after reload', async () => {
  const original = session.project.cues;
  const old = session.segments.get('cue-1')!;
  const content = () => <LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>;
  const view = render(content());
  refresh.mockImplementation(() => view.rerender(content()));
  fireEvent.click(screen.getByText('Script'));
  const redub = vi.spyOn(session, 'redubDialogue');
  fireEvent.change(screen.getByLabelText('Dubbing script 01–02'), { target: { value: 'Close this book, then read.' } });
  fireEvent.click(screen.getByText('Redub'));
  await act(async () => { await redub.mock.results[0]!.value; });
  expect(session.project.cues.map(c => c.targetText)).toEqual(['Close this book,', 'then read.']);
  expect(session.segments.get('cue-1')?.previousTake?.wav).toBe(old.wav);
  await act(async () => {
    await session.restore('job');
    await session.undoRewrite(session.project.cues[0]!);
    await session.restore('job');
  });
  expect(session.project.cues).toEqual(original);
  expect(session.segments.get('cue-1')?.spokenText).toBe(old.spokenText);
  expect(await session.segments.get('cue-1')!.wav.arrayBuffer()).toEqual(await old.wav.arrayBuffer());
  expect(requests).toHaveLength(1);
});

it('publishes batch rewrites to the editor, timeline, preview, SRT and burn-in captions with local undo', async () => {
  const original = ['Lin Xiaoyu used four highlighters', 'to turn a 142-page textbook cyberpunk,',
    'pulled three all-nighters,', 'and his report card came back: 38.', 'Step one: close the book.'];
  const scripts = ['Lin Xiaoyu used four highlighters to turn a 142-page textbook cyberpunk, pulled three all-nighters, and scored 38.',
    'First, close the book.'];
  const cues = original.map((targetText, i) => ({ id: i === 4 ? '18' : String(i + 1), targetText,
    sourceText: '原文', sentenceId: i === 4 ? 18 : 1, startSec: i, endSec: i + 1 }));
  await store.saveProject({ ...session.project, cues }, [], { jobId: 'batch' });
  await session.restore('batch');
  vi.mocked(gateway.chatJson).mockImplementation(async (_, __, prompt) => {
    const { items } = JSON.parse(String(prompt).split('Input JSON:\n').at(-1)!);
    return { items: items.map(({ unit_id }: { unit_id: string }) => ({
      unit_id, target_text: scripts[unit_id === 'S1_0' ? 0 : 1]
    })) };
  });
  const synth = vi.spyOn(gateway, 'idempotentCall').mockImplementation(async opts => {
    const { input } = JSON.parse(opts.canonicalPayload);
    return wav(input.includes('38') ? scripts.includes(input) ? 4 : 5.6 : scripts.includes(input) ? 1 : 1.5);
  });
  await session.generateSelected();
  expect(session.error).toBeUndefined();
  const texts = session.project.cues.map(c => c.targetText);
  expect(texts.slice(0, 4).join(' ')).toBe(scripts[0]);
  expect(texts[4]).toBe(scripts[1]);
  const timeline = projectTimeline(session.project);
  expect(mapTimeline(timeline, new Map()).cues.map(c => c.text)).toEqual(texts);
  expect(timeline.map(toRenderCue).map(c => c.primary)).toEqual(texts);
  const srt = await (await store.openArtifact('batch', 'batch:subtitle')).text();
  for (const line of texts) expect(srt).toContain(`\n${line}\n`);
  const view = render(<LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>);
  texts.forEach((line, i) => expect(screen.getByLabelText(`Translation ${i + 1}`)).toHaveValue(line));
  view.unmount();
  synth.mockClear();
  await session.restore('batch');
  expect(session.fullyDubbed).toBe(true);
  for (const index of [0, 4]) await session.undoRewrite(session.project.cues[index]!);
  await session.restore('batch');
  expect(session.project.cues.map(c => c.targetText)).toEqual(original);
  expect(session.segments.get('18')?.naturalDurationMs).toBe(1500);
  expect(session.segments.get('4')?.naturalDurationMs).toBe(5600);
  expect(synth).not.toHaveBeenCalled();
});

it('repairs only matching legacy takes per voice and never overwrites a later direct edit', async () => {
  const cue = { id: '18', startSec: 0, endSec: 1, sourceText: '第一步，合上书', targetText: 'Step one: close the book.' };
  const project = { ...session.project, cues: [cue] };
  const saved = async (voiceId: string, text: string) => makeAudioTake({ ...project, voiceId }, {
    ...await engine.fitDubbingSegment({ cue, text, wav: wav(1) }), cueIds: ['18']
  });
  await store.saveProject(project, [await saved('atlas', 'First, close the book.'), await saved('castor', 'First, shut the book.')],
    { jobId: 'legacy' });
  await session.restore('legacy');
  expect(session.project.cues[0]?.targetText).toBe('First, close the book.');
  await session.restore('legacy');
  session.change({ voiceId: 'castor' });
  expect(session.project.cues[0]?.targetText).toBe('First, shut the book.');
  session.change({ voiceId: 'atlas' });
  expect(session.project.cues[0]?.targetText).toBe('First, close the book.');
  session.change({ cues: [{ ...cue, targetText: 'My own text.' }] });
  await session.flush();
  await session.restore('legacy');
  expect(session.project.cues[0]?.targetText).toBe('My own text.');
  expect(session.segments.size).toBe(0);
  session.change({ cues: [cue] });
  await session.flush();
  await session.restore('legacy');
  expect(session.project.cues[0]?.targetText).toBe(cue.targetText);
  expect(session.segments.size).toBe(0);
  expect(requests).toHaveLength(0);
  expect(gateway.chatJson).not.toHaveBeenCalled();
});

it('keeps intentionally blank caption rows out of target subtitles and translation retries', async () => {
  await session.redubDialogue(session.project.cues[0]!, 'Read.');
  await session.restore('job');
  expect(session.project.cues.map(c => c.targetText)).toEqual(['Read.', '']);
  expect(session.pending).toEqual([]);
  expect(session.fullyDubbed).toBe(true);
  const timeline = projectTimeline(session.project);
  expect(timeline.map(toRenderCue).map(c => c.primary)).toEqual(['Read.', '']);
  expect(serializeSrtVariant(timeline, 'target')).toBe('1\n00:00:00,000 --> 00:00:01,000\nRead.');
  expect(serializeSrtVariant(timeline, 'source')).toContain('text');
  const synth = vi.spyOn(gateway, 'idempotentCall').mockResolvedValue(wav(2));
  await session.generateSelected(true);
  expect(session.error).toBeUndefined();
  expect(synth).toHaveBeenCalledOnce();
  expect(JSON.parse(synth.mock.calls[0]![0].buildRequest().body as string).input).toBe('Read.');
  expect(session.fullyDubbed).toBe(true);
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
