import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { createWebAdapters, type WebAdapters } from '../adapters/web-adapters.js';
import { clearCsrfToken, GatewayError } from '../adapters/web-gateway-http.js';
import { fingerprintKey, makeAudioTake, WebJobStore } from '../adapters/web-job-store.js';
import * as engine from '../engine/index.js';
import { installDubbingRuntime } from '../engine/wasm/test-dubbing-runtime.js';
import WebVideoTranslationWorkspace from './WebVideoTranslationWorkspace.js';
import { WebExportDialog } from './WebExportDialog.js';
import { AuthPaywallModals } from './AuthPaywallModals.js';
import { WebProgressBar, WebWorkflowSteps } from './WebProgressBar.js';
import { TranslationResult } from './TranslationResult.js';
import { TranslationSession, type WebStageProgress } from './translation-session.js';
import * as handoff from './web-handoff-consumer.js';

let adapters: WebAdapters;
const created = vi.fn();
const original = new NativeFile(['original'], 'original.mp4', { lastModified: 10 }) as unknown as File;
const inspect = vi.fn(async () => ({
  hasVideo: false, hasAudio: true, firstAudioPtsSec: 0.25, durationSec: 6, estimatedFps: 30,
  target: engine.computeTargetDimensions({}), videoCodec: undefined, decoderCodec: undefined, hdr: false
}));

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  localStorage.clear();
  installDubbingRuntime();
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ models: [] })));
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:local');
    static revokeObjectURL = vi.fn();
  });
  adapters = createWebAdapters();
  const store = new WebJobStore(crypto.randomUUID());
  adapters.history.jobStore = adapters.history.service = store;
  adapters.loadEngine = async () => ({ ...engine, inspectMediaFile: inspect });
  adapters.ttsPreview = {
    getTtsVoices: vi.fn(async () => ({ provider: 'openai' as const, model: 'grok-tts',
      voices: [{ id: 'eve', name: 'Eve', provider: 'openai' as const, previewLanguages: ['en'] }] })),
    previewTtsVoice: vi.fn()
  };
});

afterEach(async () => {
  cleanup();
  // Let the aborted thumbnail decoder release its media before restoring DOM mocks.
  await Promise.resolve();
  vi.useRealTimers();
  adapters.dispose();
  clearCsrfToken();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('shows one live workflow with checked predecessors and just one current stage', () => {
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  session.id = 'live';
  const bar = () => <LanguageProvider initialPreference="en-US">
    <WebWorkflowSteps session={session} /><WebProgressBar session={session} />
  </LanguageProvider>;
  const view = render(bar());
  const steps = [
    ['reading', undefined, 'Prepare'], ['extract', 'encoding_audio', 'Extract audio'],
    ['transcribe', 'transcribing', 'Transcribe'], ['translate', 'aligning', 'Align words'],
    ['terminology', undefined, 'Terminology'], ['translate', 'grouping', 'Group sentences'],
    ['translate', 'translating', 'Translate'], ['finalizing', undefined, 'Ready']
  ] as const;
  for (const [index, [step, sublabel, label]] of steps.entries()) {
    session.stageProgress = { step, sublabel, startedAtMs: Date.now() };
    view.rerender(bar());
    const list = screen.getByRole('list');
    expect(list).toHaveAccessibleName('Workflow stages');
    expect(list.children).toHaveLength(steps.length);
    expect(list.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(list.querySelector('[aria-current="step"]')).toHaveTextContent(label);
    expect(list.querySelectorAll('[data-completed="true"] span svg')).toHaveLength(index);
    expect(screen.queryByText('Resume translation')).toBeNull();
  }
  session.stageProgress = { step: 'dubbing', autoDub: true, startedAtMs: Date.now() };
  view.rerender(bar());
  expect(screen.getByText('AI dubbing')).toHaveAttribute('aria-current', 'step');
  expect(screen.getByText('Translate')).toHaveAttribute('data-completed', 'true');
  expect(screen.getByText('Ready')).not.toHaveAttribute('data-completed');
  session.dispose();
});

it('times cloud processing, reports batch percentages and exposes diagnostics only after failure', () => {
  vi.useFakeTimers();
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  session.id = 'interrupted';
  session.source = original;
  session.stageProgress = { step: 'transcribe', startedAtMs: Date.now(), sublabel: 'transcribing', estimatedSeconds: 8 };
  const bar = () => <LanguageProvider initialPreference="en-US"><WebProgressBar session={session} /></LanguageProvider>;
  const view = render(bar());
  expect(screen.getByText('About 8s')).toBeVisible();
  const track = screen.getByRole('progressbar');
  expect(track).not.toHaveAttribute('data-indeterminate');
  expect(track).toHaveAttribute('aria-valuemin', '0');
  expect(track).toHaveAttribute('aria-valuemax', '100');
  expect(track).toHaveAttribute('aria-valuenow', '17');
  expect(track.firstElementChild).toHaveStyle({ width: '17%' });
  act(() => { vi.advanceTimersByTime(4000); });
  expect(track).toHaveAttribute('aria-valuenow', '25');
  expect(track.firstElementChild).toHaveStyle({ width: '25.4%' });
  act(() => { vi.advanceTimersByTime(26_000); });
  expect(screen.getByText('Elapsed 00:30')).toBeVisible();
  expect(screen.getByText(/Still processing/)).toBeVisible();
  act(() => { vi.advanceTimersByTime(90_000); });
  expect(screen.getByText(/Keep this tab open/)).toBeVisible();
  session.stageProgress = { step: 'translate', startedAtMs: Date.now(), ratio: 0.45, chunkIndex: 3, chunkTotal: 7 };
  view.rerender(bar());
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '73');
  expect(screen.getByText('Batch 3 / 7')).toBeVisible();
  expect(screen.queryByText('Resume translation')).toBeNull();
  session.stageProgress = undefined;
  session.error = new GatewayError('llm_translation_truncated', 200, 'llm_translation_truncated', 'trace-12');
  view.rerender(bar());
  expect(screen.getByText('Resume translation')).toBeEnabled();
  fireEvent.click(screen.getByText('View original diagnostics'));
  expect(screen.getByText(/requestId=trace-12/)).toBeVisible();
  session.error = undefined;
  session.completed = 'translate';
  session.project.cues = [{ id: '1', sourceText: 'Hi', targetText: 'Hola', startSec: 0, endSec: 1 }];
  view.rerender(bar());
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  expect(screen.getByRole('progressbar').firstElementChild).toHaveStyle({ width: '100%', transition: 'none' });
  expect(screen.queryByText('Stop')).toBeNull();
  act(() => { vi.advanceTimersByTime(1500); });
  expect(screen.queryByRole('progressbar')).toBeNull();
  session.dispose();
});

it('stops before translation when sign-in during glossary extraction is canceled', async () => {
  let calls = 0;
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/completions')) {
      calls++;
      return new Response(null, { status: 401 });
    }
    return Response.json({ models: [] });
  }));
  show();
  choose(new File(['1\n00:00:00,100 --> 00:00:01,000\nHello'], 'source.srt'));
  const close = await screen.findByRole('button', { name: 'Close' });
  expect(screen.queryByText('Resume translation')).toBeNull();
  expect(screen.getByText('Analyzing terminology and style')).toBeVisible();
  const stages = screen.getByRole('list', { name: 'Workflow stages' });
  expect(stages.children).toHaveLength(4);
  expect(stages.querySelector('[aria-current]')).toHaveTextContent('Terminology');
  expect(stages).not.toHaveTextContent(/Transcribe|Extract audio|Group sentences|AI dubbing/);
  expect(screen.getByRole('progressbar')).not.toHaveAttribute('value');
  fireEvent.click(close);
  await waitFor(() => expect(screen.getByText('Resume translation')).toBeEnabled());
  expect(calls).toBe(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

function show(jobId?: string, language: 'en-US' | 'zh-CN' = 'en-US') {
  return render(<StrictMode><LanguageProvider initialPreference={language}>
    <WebVideoTranslationWorkspace adapters={adapters} jobId={jobId} onJobCreated={created} onBack={vi.fn()} />
  </LanguageProvider></StrictMode>);
}

function choose(file: File) {
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
  fireEvent.click(screen.getByText('Start translation'));
}

it('starts a dubbed Sintel handoff once without fetching the voice catalog', () => {
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  vi.spyOn(handoff, 'consumeHandoffIntent').mockReturnValueOnce({
    tool: 'video-translation', autoStart: true, sample: 'sintel', translation: { targetLanguage: 'es', dubbing: true }
  });
  show();
  expect(start).toHaveBeenCalledOnce();
  expect(adapters.ttsPreview.getTtsVoices).not.toHaveBeenCalled();
});

it.each(['', 'ja'])('keeps transferred media local until submit with source "%s"', async sourceLanguage => {
  const probe = vi.fn(async () => 'es');
  adapters.loadEngine = async () => ({ ...engine, inspectMediaFile: inspect, languageProbeInput: probe });
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  vi.spyOn(handoff, 'consumeHandoffIntent').mockReturnValueOnce({
    tool: 'video-translation', autoStart: false, file: original,
    translation: { sourceLanguage, targetLanguage: 'fr', bilingual: true, translationPosition: 'bottom', clipLimitSec: 180 }
  });
  show();
  await screen.findByText(/00:06/);
  expect(screen.getByRole('button', { name: 'Translation settings' })).toHaveTextContent('FrenchBilingual, belowSubtitles onlyFirst 180s');
  expect(probe).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Start translation'));
  await waitFor(() => expect(start).toHaveBeenCalledWith(original, expect.any(Function)));
  expect(probe).toHaveBeenCalledTimes(sourceLanguage ? 0 : 1);
});

it('restores safe settings and waits for a new file after a failed transfer', () => {
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  vi.spyOn(handoff, 'consumeHandoffIntent').mockReturnValueOnce({
    tool: 'video-translation', autoStart: false, reselect: true, translation: { targetLanguage: 'es', bilingual: false }
  });
  show();
  expect(screen.getByText(/Please choose it again/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Translation settings' })).toHaveTextContent('SpanishTarget only');
  expect(start).not.toHaveBeenCalled();
});

it.each([
  ['en-US', 'es', 'Free sample, English to Spanish, 0 credits'],
  ['zh-CN', 'zh', '免费示例，英语译为简体中文，0 积分']
] as const)('dubs the %s demo on demand without a persistent banner or voice catalog request', async (locale, stem, title) => {
  vi.useFakeTimers();
  const zh = locale === 'zh-CN';
  const requests: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    requests.push(url);
    return url.endsWith('.wav') ? new Response(readFileSync(`public/dashboard/templates/sample-sintel-dub-${stem}.wav`)) : new Response('video');
  }));
  adapters.loadEngine = async () => ({ ...engine, inspectMediaFile: inspect,
    probeWebCodecsSupport: async () => ({ aac: true, avc: true, opus: true }) });
  const { container } = show(undefined, locale);
  const sample = zh ? '体验 10 秒示例' : 'Try 10-second sample';
  const track = vi.spyOn(adapters.telemetry, 'trackSampleRun').mockImplementation(() => undefined);
  const finish = () => act(async () => {
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(5500);
  });
  fireEvent.click(screen.getByText(sample));
  await finish();
  expect(screen.getByText(title)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: zh ? '设置' : 'Settings' }));
  fireEvent.click(screen.getByRole('tab', { name: zh ? 'AI 配音' : 'AI dubbing' }));
  expect(container.querySelector('.wt-dubbing-note, .wt-redub-notice')).toBeNull();
  expect(screen.getByText(/Blender Foundation/)).toBeVisible();
  expect(screen.getByText('Liora & Orion')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: zh ? '生成全部配音 0/4' : 'Generate all dubbing 0/4' }));
  await finish();
  expect(screen.getByRole('button', { name: zh ? '重新生成全部配音 4/4' : 'Regenerate all dubbing 4/4' })).toBeEnabled();
  expect(container.querySelector('.wt-dubbing-note, .wt-redub-notice')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: zh ? '更换音色' : 'Change voice' }));
  expect(screen.getByText(/34 voices|34 种音色/)).toBeVisible();
  expect(adapters.ttsPreview.getTtsVoices).not.toHaveBeenCalled();
  expect(requests).toEqual([expect.stringMatching(/sample-sintel-10s\.mp4$/), expect.stringContaining(`sample-sintel-dub-${stem}.wav`)]);
  fireEvent.click(screen.getByRole('button', { name: zh ? '上传视频' : 'Upload video' }));
  expect(track.mock.calls).toEqual([['start'], ['dub_complete'], ['convert_real']]);
  expect(screen.getByText(sample)).toBeEnabled();
});

it('opens the same local picker from the empty primary action and prompt without API calls', () => {
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  const { container } = show();
  const input = screen.getByLabelText('Choose local file');
  const picker = vi.spyOn(input, 'click');
  const submit = screen.getByRole('button', { name: 'Choose file' });
  expect(submit).toBeEnabled();
  expect(container.querySelector('.wt-formats')).toHaveTextContent('MP4, MOV, WebM, MP3, M4A, WAV or SRT');
  vi.mocked(fetch).mockClear();
  fireEvent.click(submit);
  expect(picker).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText(/Drop a video, audio or subtitle file here/));
  expect(picker).toHaveBeenCalledTimes(2);
  expect(start).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([[1024, true], [512, false]] as const)('blocks files over %s MiB before login, even for clips', async (mb, picker) => {
  vi.stubGlobal('showSaveFilePicker', picker ? vi.fn() : undefined);
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  show();
  const file = new File(['large'], 'large.mp4');
  Object.defineProperty(file, 'size', { value: mb * 1024 * 1024 + 1 });
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
  expect(screen.getByRole('alert')).toHaveTextContent(mb === 512 ? '512 MiB' : '1 GiB');
  const link = within(screen.getByRole('alert')).getByRole('link');
  expect(link).toHaveAttribute('href', '/#download');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'First 180 seconds' }));
  expect(screen.getByText('Start translation')).toBeDisabled();
  expect(start).not.toHaveBeenCalled();
  expect(inspect).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([true, false])('only unlocks a long file for a decodable 180-second clip (decodable %s)', async canDecode => {
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  adapters.loadEngine = async () => ({ ...engine, languageProbeInput: async () => undefined,
    inspectMediaFile: async () => ({ ...await inspect(), durationSec: 1801, canDecode }) });
  show();
  const file = new File(['audio'], 'long.wav');
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
  expect(await screen.findByRole('alert')).toHaveTextContent('30 minutes');
  expect(screen.getByText('Start translation')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'First 180 seconds' }));
  expect(screen.getByText('Start translation')).toHaveProperty('disabled', !canDecode);
  await act(async () => { fireEvent.click(screen.getByText('Start translation')); });
  expect(start).toHaveBeenCalledTimes(canDecode ? 1 : 0);
});

it.each(['zh-CN', 'en-US'] as const)('requires fresh MP4 export consent before submitting video in %s', async language => {
  const zh = language === 'zh-CN';
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  const caps = vi.fn(async () => ({ avc: true, aac: false, opus: true }));
  const media = { ...await inspect(), hasVideo: true, durationSec: 1800 };
  adapters.loadEngine = async () => ({ ...engine, languageProbeInput: async () => undefined,
    inspectMediaFile: async () => media, probeWebCodecsSupport: caps });
  const { container } = show(undefined, language);
  const file = new File(['video'], 'clip.mp4');
  Object.defineProperty(file, 'size', { value: 512 * 1024 * 1024 });
  const input = container.querySelector('input[type=file]')!;
  fireEvent.change(input, { target: { files: [file] } });
  const submit = screen.getByText(zh ? '开始翻译' : 'Start translation');
  expect(submit).toBeDisabled();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(zh ? '带字幕的 MP4' : 'subtitled MP4');
  expect(within(alert).getByRole('link')).toHaveAttribute('href', zh ? '/zh/#download' : '/#download');
  expect(caps).toHaveBeenCalledWith(media.target.width, media.target.height);
  fireEvent.submit(submit.closest('form')!);
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(within(alert).getByRole('checkbox'));
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  fireEvent.change(input, { target: { files: [new File(['second'], 'other.mp4')] } });
  expect(submit).toBeDisabled();
  expect(within(await screen.findByRole('alert')).getByRole('checkbox')).not.toBeChecked();
});

it('supports dropping, replacing and removing a local file in the compact composer', async () => {
  const { container } = show();
  const drop = container.querySelector('.wt-upload')!;
  const start = screen.getByRole('button', { name: 'Choose file' });
  expect(start).toBeEnabled();
  expect(screen.getByLabelText('Choose local file')).toHaveAttribute('accept', '.mp4,.mov,.webm,.mp3,.m4a,.wav,.srt');
  fireEvent.dragOver(drop);
  expect(drop).toHaveAttribute('data-drag', 'true');
  fireEvent.drop(drop, { dataTransfer: { files: [new File(['audio'], 'local.wav')] } });
  expect(screen.getByText('local.wav')).toBeVisible();
  expect(screen.getByText('WAV')).toBeVisible();
  expect(await screen.findByText(/00:06/)).toBeVisible();
  expect(container.querySelector('.image-generation-reference-remove')).toBeEnabled();
  expect(screen.getByLabelText('Clear file')).toBeEnabled();
  expect(start).toBeEnabled();
  const input = screen.getByLabelText('Replace file');
  const clicked = vi.spyOn(input, 'click');
  fireEvent.click(screen.getByText('local.wav'));
  expect(clicked).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { files: [new File(['text'], 'captions.srt')] } });
  expect(screen.getByText('captions.srt')).toBeVisible();
  const settings = screen.getByRole('button', { name: 'Translation settings' });
  expect(settings).not.toHaveTextContent('Full length');
  fireEvent.click(settings);
  expect(screen.queryByLabelText('Translation range')).toBeNull();
  fireEvent.click(screen.getByLabelText('Remove file'));
  expect(start).toBeEnabled();
  expect(screen.getByLabelText('Translation range')).toBeVisible();
  fireEvent.change(input, { target: { files: [new File(['text'], 'captions.srt')] } });
  fireEvent.click(screen.getByLabelText('Clear file'));
  expect(screen.getByLabelText('Choose local file')).toBeInTheDocument();
  expect(screen.getByText('Try 10-second sample')).toBeEnabled();
  expect(container.querySelector('select')).toBeNull();
});

it('keeps the settings portal open while searching languages and closes one layer per Escape', () => {
  show();
  const settings = screen.getByRole('button', { name: 'Translation settings' });
  fireEvent.click(settings);
  const source = screen.getByRole('combobox', { name: 'Source language' });
  fireEvent.click(source);
  const search = screen.getByRole('searchbox');
  fireEvent.pointerDown(search);
  fireEvent.change(search, { target: { value: 'English' } });
  const english = screen.getByRole('option', { name: 'English' });
  fireEvent.pointerDown(english);
  fireEvent.click(english);
  expect(settings).toHaveTextContent('English to English');
  fireEvent.click(source);
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
  expect(source).toHaveFocus();
  expect(settings).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(source, { key: 'Escape' });
  expect(settings).toHaveFocus();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps translation position through caption toggles and saves it to the studio project', async () => {
  show();
  const settings = screen.getByRole('button', { name: 'Translation settings' });
  fireEvent.click(settings);
  fireEvent.click(screen.getByRole('button', { name: 'Below' }));
  expect(settings).toHaveTextContent('Bilingual, below');
  const toggle = screen.getByRole('switch', { name: 'Bilingual subtitles' });
  fireEvent.click(toggle);
  expect(settings).toHaveTextContent('Target only');
  expect(screen.queryByRole('button', { name: 'Above' })).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByRole('button', { name: 'Below' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(settings);
  choose(new File(['1\n00:00:00,000 --> 00:00:01,000\nHello\nHola'], 'bilingual.srt'));
  await waitFor(() => expect(created).toHaveBeenCalledOnce());
  const saved = await adapters.history.jobStore.loadProject(created.mock.calls[0]![0]);
  expect(saved.project?.style).toMatchObject({ displayMode: 'bilingual', translationPosition: 'bottom', bilingual: true });
});

it('shows the bilingual modes and the compact voice dropdown in Chinese', async () => {
  show(undefined, 'zh-CN');
  expect(screen.getByText('选择文件')).toBeVisible();
  expect(screen.getByText('体验 10 秒示例')).toBeEnabled();
  expect(screen.getByText('免费，无需登录')).toBeVisible();
  const settings = screen.getByRole('button', { name: '翻译设置' });
  expect(settings).toHaveTextContent('自动检测译为英语双语，译文在上仅字幕全片');
  fireEvent.click(settings);
  fireEvent.click(screen.getByRole('button', { name: '体验前 180 秒' }));
  expect(settings).toHaveTextContent('前 180 秒');
  expect(screen.queryByText('配音设置')).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'AI 配音' }));
  expect(screen.getByText('配音设置')).toBeVisible();
  expect(screen.getByText('免费试听')).toBeVisible();
  const heading = screen.getByText('配音设置').parentElement!;
  expect(heading).toContainElement(screen.getByLabelText('语音模型'));
  expect(heading).toContainElement(screen.getByText('免费试听'));
  expect(heading.nextElementSibling).toHaveClass('wt-voice-dropdown');
  expect(screen.queryByLabelText('翻译完成后自动配音（不暂停）')).toBeNull();
  expect(screen.queryByLabelText('试听语言')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: '音色 · Eve' }));
  expect(screen.getByRole('searchbox', { name: '搜索音色' })).toHaveFocus();
  expect(screen.getByLabelText('试听语言')).toBeVisible();
  expect(screen.getByRole('dialog', { name: '翻译设置' })).toBeVisible();
  expect(settings).toHaveTextContent('AI 配音 (Eve)');
  expect(adapters.ttsPreview.getTtsVoices).toHaveBeenCalledWith('openai', 'grok-tts');
});

function voiceCatalog() {
  adapters.ttsPreview.getTtsVoices = vi.fn(async () => ({ provider: 'openai' as const, model: 'grok-tts', voices: [
    { id: 'altair', name: 'Altair', provider: 'openai' as const, gender: 'male', previewLanguages: ['en', 'zh'] },
    { id: 'eve', name: 'Eve', provider: 'openai' as const, gender: 'female', traits: { en: ['Warm'] }, previewLanguages: ['ja'] },
    { id: 'iris', name: 'Iris', provider: 'openai' as const, gender: 'female', previewLanguages: ['en', 'zh'] }
  ] }));
  const play = vi.fn(async () => undefined);
  const pause = vi.fn();
  vi.stubGlobal('Audio', class {
    play = play;
    pause = pause;
    removeAttribute = vi.fn();
  });
  const preview = vi.mocked(adapters.ttsPreview.previewTtsVoice).mockImplementation(async () => new Response('sample'));
  return { play, pause, preview };
}

async function startVoice() {
  const view = show();
  fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
  fireEvent.click(screen.getByRole('switch', { name: 'AI dubbing' }));
  const trigger = await screen.findByRole('button', { name: 'Voice · Altair' });
  return { trigger, ...view };
}

it('searches, filters and selects voices, returning focus without opening the desktop library', async () => {
  voiceCatalog();
  const { trigger } = await startVoice();
  fireEvent.click(trigger);
  const menu = screen.getByRole('group', { name: 'Choose a voice' });
  expect(document.querySelectorAll('select')).toHaveLength(0);
  const language = within(menu).getByRole('combobox', { name: 'Preview language' });
  fireEvent.click(language);
  fireEvent.keyDown(language, { key: 'Escape' });
  expect(menu).toBeVisible();
  const gender = within(menu).getByRole('group', { name: 'Gender' });
  const female = within(gender).getByRole('button', { name: 'Female' });
  fireEvent.click(female);
  expect(female).toHaveAttribute('aria-pressed', 'true');
  expect(within(menu).queryByText('Altair')).toBeNull();
  const search = within(menu).getByRole('searchbox');
  fireEvent.pointerDown(search);
  fireEvent.change(search, { target: { value: 'warm' } });
  expect(within(menu).getAllByRole('listitem')).toHaveLength(1);
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  expect(within(menu).getByRole('button', { name: /Eve Female/ })).toHaveFocus();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(trigger).toHaveTextContent('Eve');
  expect(screen.getByRole('button', { name: 'Translation settings' })).toHaveTextContent('AI dubbing (Eve)');
  expect(trigger).toHaveFocus();
  expect(menu).not.toBeInTheDocument();
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('previews independently of selection, switches audio and stops on selection and unmount', async () => {
  const { preview, pause, play } = voiceCatalog();
  const { trigger, unmount } = await startVoice();
  fireEvent.click(screen.getByLabelText(/Preview Altair for free/));
  await waitFor(() => expect(play).toHaveBeenCalledOnce());
  expect(preview.mock.calls[0]?.[0]).toMatchObject({ voiceId: 'altair', language: 'en' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  const menu = within(screen.getByRole('group', { name: 'Choose a voice' }));
  fireEvent.pointerDown(menu.getByLabelText(/Preview Eve for free/));
  fireEvent.click(menu.getByLabelText(/Preview Eve for free/));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  expect(preview.mock.calls[1]?.[0]).toMatchObject({ voiceId: 'eve', language: 'ja' });
  expect(pause).toHaveBeenCalledOnce();
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(within(menu.getByRole('list')).getByRole('button', { pressed: true })).toHaveTextContent('Altair');
  fireEvent.click(menu.getByRole('combobox', { name: 'Preview language' }));
  fireEvent.pointerDown(screen.getByRole('option', { name: 'Chinese' }));
  fireEvent.click(screen.getByRole('option', { name: 'Chinese' }));
  expect(pause).toHaveBeenCalledTimes(2);
  fireEvent.click(menu.getByLabelText(/Preview Iris for free/));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(3));
  expect(preview.mock.calls[2]?.[0]).toMatchObject({ voiceId: 'iris', language: 'zh' });
  fireEvent.click(menu.getByText('Iris'));
  expect(pause).toHaveBeenCalledTimes(3);
  expect(trigger).toHaveTextContent('Iris');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByLabelText(/Preview Iris for free/));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(4));
  unmount();
  expect(pause).toHaveBeenCalledTimes(4);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(4);
});

it('reports preview failure and discards an outstanding sample after changing models', async () => {
  const { preview, play } = voiceCatalog();
  const { trigger } = await startVoice();
  preview.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(trigger);
  fireEvent.click(screen.getByLabelText(/Preview Eve for free/));
  expect(await screen.findByRole('alert')).toHaveTextContent('Preview failed');
  let resolve!: (response: Response) => void;
  preview.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  fireEvent.click(screen.getByLabelText(/Preview Eve for free/));
  expect(screen.getByLabelText('Stop preview of Eve')).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(screen.getByRole('combobox', { name: 'Speech model' }));
  fireEvent.click(screen.getByRole('option', { name: 'TTS-1' }));
  expect(preview.mock.calls[1]?.[1]?.aborted).toBe(true);
  await act(async () => resolve(new Response('late')));
  expect(play).not.toHaveBeenCalled();
  expect(screen.queryByRole('searchbox')).toBeNull();
});

it('keeps the settings drawer open on first Escape and cleans up playback on collapse', async () => {
  await seed();
  const { play, pause } = voiceCatalog();
  show('local');
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  fireEvent.click(screen.getByRole('tab', { name: 'AI dubbing' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Voice · Altair' }));
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
  fireEvent.click(screen.getByLabelText(/Preview Altair for free/));
  await waitFor(() => expect(play).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByLabelText('Collapse settings'));
  expect(pause).toHaveBeenCalledOnce();
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
});
it.each([['text-only', /Only subtitles are available locally/], ['unavailable', /Local storage unavailable/]] as const)(
  'warns about %s storage without blocking SRT export', async (result, warning) => {
    vi.spyOn(adapters.history.jobStore, 'saveProject').mockResolvedValue(result);
    show();
    choose(new File(['1\n00:00:00,000 --> 00:00:01,000\nOne\nUno'], 'lines.srt'));
    expect(await screen.findByRole('alert')).toHaveTextContent(warning);
    expect(screen.getByText('Download subtitles')).toBeVisible();
  });

async function seed() {
  const project = engine.createProject(fingerprintKey(original), 'en');
  project.firstAudioPtsSec = 0.25;
  project.cues = [{ id: '1', startSec: 0, endSec: 2, sourceText: 'Hola', targetText: 'Hello' }];
  await adapters.history.jobStore.saveProject(project, [], { jobId: 'local' });
}

it('hosts output actions in the Studio heading and dismisses downloads on Escape and outside press', async () => {
  await seed();
  const { container } = show('local');
  await screen.findByDisplayValue('Hello');
  const heading = within(container.querySelector<HTMLElement>('.wt-heading')!);
  await waitFor(() => expect(heading.getByText('Export video')).toBeEnabled());
  const toggle = heading.getByRole('button', { name: 'Download subtitles' });
  fireEvent.click(toggle);
  expect(heading.getByText('Translation only (.srt)')).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(toggle).toHaveFocus();
  fireEvent.click(toggle);
  fireEvent.pointerDown(document.body);
  expect(heading.queryByText('Translation only (.srt)')).toBeNull();
});

it('backfills an old cached video with a bounded first frame and releases the temporary URL', async () => {
  await seed();
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockResolvedValue(original);
  inspect.mockResolvedValueOnce({ ...await inspect(), hasVideo: true });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementationOnce(callback => callback(new Blob([new Uint8Array(16000)], { type: 'image/jpeg' })))
    .mockImplementation(callback => callback(new Blob(['jpeg'], { type: 'image/jpeg' })));
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  const create = vi.spyOn(document, 'createElement');
  await session.restore('local');
  const thumbnail = create.mock.results.find(r => r.value instanceof HTMLVideoElement)?.value;
  expect(thumbnail).toBeInstanceOf(HTMLVideoElement);
  Object.defineProperties(thumbnail, { videoWidth: { value: 1280 }, videoHeight: { value: 720 } });
  fireEvent.loadedData(thumbnail);
  expect(thumbnail.currentTime).toBe(0.001);
  expect(drawImage).not.toHaveBeenCalled();
  fireEvent.seeked(thumbnail);
  await waitFor(async () => expect((await adapters.history.jobStore.loadProject('local')).project?.thumbnail?.size).toBe(4));
  expect(encode).toHaveBeenCalledTimes(2);
  expect(drawImage).toHaveBeenCalledWith(thumbnail, 0, 0, 320, 180);
  expect(vi.mocked(HTMLMediaElement.prototype.load)).toHaveBeenCalledBefore(vi.mocked(URL.revokeObjectURL));
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
  session.dispose();
});

it.each(['error', 'dispose'])('releases the first frame decoder on %s without a stale cover', async reason => {
  await seed();
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockResolvedValue(original);
  inspect.mockResolvedValueOnce({ ...await inspect(), hasVideo: true });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  const create = vi.spyOn(document, 'createElement');
  await session.restore('local');
  const video = create.mock.results.find(r => r.value instanceof HTMLVideoElement)?.value;
  expect(video).toBeInstanceOf(HTMLVideoElement);
  if (reason === 'error') fireEvent.error(video);
  session.dispose();
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2));
  expect(video).not.toHaveAttribute('src');
  expect((await adapters.history.jobStore.loadProject('local')).project?.thumbnail).toBeUndefined();
});

it('skips first frame decoding when an attached file has no video track', async () => {
  await seed();
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockResolvedValue(original);
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  const create = vi.spyOn(document, 'createElement');
  await session.restore('local');
  expect(create).not.toHaveBeenCalledWith('video');
  expect(session.project.thumbnail).toBeUndefined();
  session.dispose();
});

it('drives the preview through a separate transport and tracks video dimensions', async () => {
  await seed();
  vi.spyOn(engine.LiveAudioPlayer.prototype, 'unlock').mockImplementation(() => {});
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockResolvedValue(original);
  const { container } = show('local');
  await waitFor(() => expect(container.querySelector('video')).toBeTruthy());
  const video = container.querySelector('video')!;
  expect(video.controls).toBe(false);
  const bar = within(container.querySelector<HTMLElement>('.wt-transport')!);
  expect(video.closest('.wt-video')).not.toContainElement(container.querySelector('.wt-transport'));
  Object.defineProperties(video, { videoWidth: { value: 720 }, videoHeight: { value: 1280 },
    duration: { value: 6 }, paused: { value: true, writable: true } });
  fireEvent.loadedMetadata(video);
  expect(video.closest('.wt-studio')).toHaveAttribute('data-aspect', 'portrait');
  const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
  const pause = vi.spyOn(video, 'pause').mockImplementation(() => {});
  fireEvent.click(bar.getByLabelText('Play video'));
  expect(play).toHaveBeenCalledOnce();
  Object.assign(video, { paused: false });
  fireEvent.play(video);
  fireEvent.click(video);
  expect(pause).toHaveBeenCalledOnce();
  fireEvent.change(bar.getByLabelText('Seek'), { target: { value: '2.5' } });
  expect(video.currentTime).toBe(2.5);
  fireEvent.click(bar.getByLabelText('Mute'));
  expect(video.muted).toBe(true);
  fireEvent.change(bar.getByLabelText('Volume'), { target: { value: '0.4' } });
  expect(video.volume).toBe(.4);
  expect(video.muted).toBe(false);
  fireEvent.click(bar.getByLabelText('Playback speed'));
  fireEvent.click(bar.getByText('1.5×'));
  expect(video.playbackRate).toBe(1.5);
  act(() => { video.playbackRate = 2; });
  fireEvent.rateChange(video);
  expect(bar.getByLabelText('Playback speed')).toHaveTextContent('2×');
});

it('offers six subtitle swatches, custom color and numeric slider feedback', async () => {
  await seed();
  const { container } = show('local');
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  expect(container.querySelector('.wt-studio')).toHaveAttribute('data-aspect', 'landscape');
  const colors = within(screen.getByRole('group', { name: 'Translation color' }));
  expect(colors.getAllByRole('button', { name: /^#/ })).toHaveLength(6);
  fireEvent.click(colors.getByLabelText('#67e8f9'));
  expect(colors.getByLabelText('#67e8f9')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(colors.getByLabelText('Custom color'));
  expect(colors.getByLabelText('Choose color')).toHaveValue('#67e8f9');
  fireEvent.change(screen.getByLabelText('Font size'), { target: { value: '1.25' } });
  expect(screen.getByText('125%')).toBeVisible();
  const drawer = screen.getByRole('complementary');
  drawer.style.position = 'relative';
  fireEvent.click(container.querySelector('.subtitle-review-player-fit')!);
  expect(drawer).toBeVisible();
  drawer.style.position = 'absolute';
  fireEvent.click(container.querySelector('.subtitle-review-player-fit')!);
  expect(screen.queryByRole('tablist')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('tablist')).toBeNull();
});

it('keeps transport controls inside fullscreen and distinguishes denied requests from video errors', async () => {
  await seed();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockResolvedValue(original);
  inspect.mockResolvedValueOnce({ ...await inspect(), hasVideo: true });
  const doc = Object.getOwnPropertyDescriptors(document);
  let fullscreen: Element | null = null;
  const exit = vi.fn(async () => {
    fullscreen = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  });
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, value: true },
    fullscreenElement: { configurable: true, get: () => fullscreen },
    exitFullscreen: { configurable: true, value: exit }
  });
  try {
    const { container } = show('local', 'zh-CN');
    const enter = await screen.findByTitle('全屏预览');
    const player = container.querySelector<HTMLElement>('.wt-player')!;
    player.requestFullscreen = vi.fn(async () => {
      fullscreen = player;
      document.dispatchEvent(new Event('fullscreenchange'));
    }).mockRejectedValueOnce(new Error('not granted'));
    fireEvent.click(enter);
    fireEvent.click(await screen.findByLabelText('关闭全屏提示'));
    expect(screen.queryByText('当前浏览器无法播放此素材。')).toBeNull();
    fireEvent.click(enter);
    expect(document.fullscreenElement).toContainElement(screen.getByLabelText('播放控制'));
    fireEvent.click(screen.getByLabelText('播放倍速'));
    fireEvent.click(screen.getByText('1.25×'));
    expect(player.querySelector('video')!.playbackRate).toBe(1.25);
    fireEvent.click(screen.getByTitle('退出全屏'));
    expect(exit).toHaveBeenCalledOnce();
    expect(screen.queryByTitle('退出全屏')).toBeNull();
  } finally {
    for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'] as const) {
      if (doc[key]) Object.defineProperty(document, key, doc[key]);
      else Reflect.deleteProperty(document, key);
    }
  }
});

it('edits and manages localized subtitle presets without overwriting the current position', async () => {
  vi.stubGlobal('innerWidth', 1440);
  await seed();
  show('local', 'zh-CN');
  const button = (name: string) => screen.getByRole('button', { name });
  const margin = await screen.findByLabelText('底边距');
  fireEvent.change(margin, { target: { value: '31' } });
  fireEvent.click(button('醒目黄字'));
  expect(margin).toHaveValue('31');
  expect(screen.getByLabelText('字号')).toHaveValue('1.18');
  expect(screen.getByRole('group', { name: '原文颜色' })).toBeVisible();
  fireEvent.click(button('译文在下'));
  fireEvent.click(button('另存为模版'));
  const name = screen.getByLabelText('模版名称');
  fireEvent.change(name, { target: { value: '自定义样式' } });
  fireEvent.keyDown(name, { key: 'Enter' });
  expect(button('自定义样式')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByTitle('重命名'));
  fireEvent.change(screen.getByLabelText('模版名称'), { target: { value: '新名称' } });
  fireEvent.keyDown(screen.getByLabelText('模版名称'), { key: 'Enter' });
  expect(button('新名称')).toBeVisible();
  fireEvent.click(screen.getByTitle('删除'));
  expect(screen.getByText('暂无已保存的样式')).toBeVisible();
});

it('reveals the first paused caption once and when returning to the style tab', async () => {
  vi.stubGlobal('innerWidth', 1440);
  await seed();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockResolvedValue(original);
  inspect.mockResolvedValueOnce({ ...await inspect(), hasVideo: true });
  const { container } = show('local');
  const style = await screen.findByRole('tab', { name: 'Subtitle style' });
  const video = container.querySelector('video')!;
  await waitFor(() => expect(video.currentTime).toBeCloseTo(.4));
  video.currentTime = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Classic' }));
  expect(video.currentTime).toBe(0);
  fireEvent.click(screen.getByRole('tab', { name: 'AI dubbing' }));
  fireEvent.click(style);
  expect(video.currentTime).toBeCloseTo(.4);
  expect(video.paused).toBe(true);
});

it('docks style settings by default and only closes the narrow overlay on Escape', async () => {
  vi.stubGlobal('innerWidth', 1120);
  await seed();
  const view = show('local');
  const toggle = await screen.findByRole('button', { name: 'Settings' });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('tab', { name: 'Subtitle style' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'AI dubbing' }));
  expect(localStorage.getItem('opencreator.web.studio.settingsTab')).toBe('voice');
  fireEvent.click(toggle);
  expect(localStorage.getItem('opencreator.web.studio.settingsOpen')).toBe('0');
  fireEvent.click(toggle);
  expect(screen.getByRole('tab', { name: 'AI dubbing' })).toHaveAttribute('aria-selected', 'true');
  view.unmount();
  vi.stubGlobal('innerWidth', 1119);
  show('local');
  const narrow = await screen.findByRole('button', { name: 'Settings' });
  expect(narrow).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(narrow);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(narrow).toHaveAttribute('aria-expanded', 'false');
});

it('clamps keyboard resizing when the Studio viewport changes', async () => {
  vi.stubGlobal('innerWidth', 1440);
  await seed();
  show('local');
  const handle = await screen.findByRole('separator');
  expect(handle).toHaveAttribute('aria-valuenow', '430');
  for (let i = 0; i < 10; i++) fireEvent.keyDown(handle, { key: 'ArrowRight' });
  expect(handle).toHaveAttribute('aria-valuenow', '540');
  vi.stubGlobal('innerWidth', 2560);
  fireEvent.resize(window);
  for (let i = 0; i < 10; i++) fireEvent.keyDown(handle, { key: 'ArrowRight' });
  expect(handle).toHaveAttribute('aria-valuenow', '640');
});

async function reviewSession() {
  await seed();
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('local');
  session.project.voiceId = 'eve';
  session.project.cues = ['Hi', 'there', 'Bye'].map((targetText, i) => ({
    id: String(i + 1), targetText, sourceText: 'Hola', startSec: i, endSec: i + 1, sentenceId: i < 2 ? 1 : 2
  }));
  const [one, , three] = session.project.cues;
  const take = { ...await engine.fitDubbingSegment({ cue: { ...one!, endSec: 2 }, text: 'Hello',
    wav: engine.encodeMonoWav(new Float32Array(60000).fill(.2), 24000) }),
    cueIds: ['1', '2'], unitId: 'S1_0', previousSpokenText: 'Hi there' };
  session.segments.set('1', take);
  session.segments.set('2', take);
  session.segments.set('3', await engine.fitDubbingSegment({ cue: three!, text: 'Bye',
    wav: engine.encodeMonoWav(new Float32Array(24000).fill(.1), 24000) }));
  return session;
}

function mockSpeech() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/speech')) {
      const { input } = JSON.parse(String(init.body));
      calls.push(input);
      return new Response(engine.encodeMonoWav(new Float32Array(input === 'Bye' ? 24000 : 48000).fill(.1), 24000));
    }
    return Response.json({ models: [] });
  }));
  return calls;
}

it('refits a paid take locally, persists timing and restores exact PCM on undo and redo', async () => {
  const session = await reviewSession();
  const original = session.segments.get('3')!;
  const calls = mockSpeech();
  session.change({ cues: session.project.cues.map(c => c.id === '3' ? { ...c, endSec: 2.95 } : c) });
  await session.flush();
  const adjusted = session.segments.get('3');
  expect(adjusted?.wav).toBe(original.wav);
  expect(adjusted!.speedFactor).toBeGreaterThan(1);
  expect(adjusted!.actualEndSec).toBeLessThanOrEqual(2.95);
  const reload = new TranslationSession(adapters, vi.fn(), 'en');
  await reload.restore('local');
  expect(reload.segments.get('3')?.speedFactor).toBe(adjusted!.speedFactor);
  session.undo();
  expect(session.segments.get('3')).toBe(original);
  session.redo();
  expect(session.segments.get('3')).toBe(adjusted);
  expect(calls).toEqual([]);
  session.dispose();
  reload.dispose();
});

it('preserves a grouped take across inner edits, split, merge, undo and a stale async fit', async () => {
  const session = await reviewSession();
  const original = session.segments.get('1')!;
  const [a, b, c] = session.project.cues;
  const inner = [{ ...a!, endSec: .9 }, { ...b!, startSec: .9 }, c!];
  session.change({ cues: inner });
  expect(session.segments.get('2')).toBe(original);
  await session.flush();
  session.change({ cues: [a!, { ...b!, endSec: 2.4 }, c!] });
  session.undo();
  await session.flush();
  expect(session.segments.get('1')).toBe(original);
  for (const cues of [[{ ...a!, id: 'x' }, { ...a!, id: 'y' }, b!, c!], [{ ...a!, id: 'merged' }, c!]]) {
    session.change({ cues });
    expect(session.segments.has('1')).toBe(false);
    session.undo();
    expect(session.segments.get('2')).toBe(original);
    session.redo();
    expect(session.segments.has('2')).toBe(false);
    session.undo();
  }
  expect(fetch).not.toHaveBeenCalled();
  session.dispose();
});

it('resumes an interrupted local fit when undoing a split before WSOLA finishes', async () => {
  const session = await reviewSession();
  const take = session.segments.get('3')!;
  const [first, second, last] = session.project.cues;
  session.change({ cues: [first!, second!, { ...last!, endSec: 2.95 }] });
  session.change({ cues: [first!, second!, { ...last!, id: 'split1' }, { ...last!, id: 'split2' }] });
  session.undo();
  await session.flush();
  expect(session.segments.get('3')?.wav).toBe(take.wav);
  expect(session.segments.get('3')!.speedFactor).toBeGreaterThan(1);
  expect(session.needsRedub).toBe(false);
  session.dispose();
});

it('places one review after all four lines, selects the card and keeps undubbed rows compact', async () => {
  const session = await reviewSession();
  const take = session.segments.get('1')!;
  session.project.cues.push({ id: '4', targetText: 'Later', sourceText: 'Mas', startSec: 3, endSec: 4 });
  take.cueIds = session.project.cues.map(c => c.id);
  session.segments = new Map(take.cueIds.map(id => [id, take]));
  const content = () => <LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>;
  const view = render(content());
  const card = document.querySelector('.wt-take-group')!;
  expect([...card.children].map(n => n.className)).toEqual([...Array(4).fill('video-subtitle-cue'), 'wt-review']);
  expect(screen.getByText('Combined 01–04')).toBeVisible();
  expect(screen.getByText('1.25× fast')).toHaveAttribute('title', expect.stringContaining('no cutoff'));
  expect(screen.queryByText(/Needs .*×/)).toBeNull();
  fireEvent.click(screen.getByTitle('Next issue'));
  expect(card.children[0]).toHaveAttribute('data-focused', 'true');
  fireEvent.click(screen.getByLabelText('Translation 3'));
  expect(card).toHaveAttribute('data-current', 'true');
  expect(card.children[2]).toHaveAttribute('data-focused', 'true');
  fireEvent.click(screen.getByText('Script edited'));
  expect(screen.getByLabelText('Dubbing script 01–04').closest('.wt-script')?.previousElementSibling).toHaveClass('wt-retake');
  expect(screen.getByText('Redubbing updates on-screen and exported subtitles for this voice. Use Undo to restore both.')).toBeVisible();
  session.segments = new Map();
  session.project.dubbing = true;
  view.rerender(content());
  expect(document.querySelectorAll('.video-subtitle-cue')).toHaveLength(4);
  expect(document.querySelector('.wt-review, .wt-take-group')).toBeNull();
  session.dispose();
});

it.each(['zh-CN', 'en-US'] as const)('distinguishes full playback and the 1.25× cap in %s', async locale => {
  const session = await reviewSession();
  const zh = locale === 'zh-CN';
  const take = session.segments.get('1')!;
  take.spokenText = 'Hello everyone';
  const content = () => <LanguageProvider initialPreference={locale}><TranslationResult session={session} /></LanguageProvider>;
  take.naturalDurationMs = 2320;
  const view = render(content());
  expect(screen.getByText(zh ? '偏快 1.16×' : '1.16× fast')).toHaveAttribute('title', expect.stringContaining(
    zh ? '已按 1.16× 加速完整播放（无截断）' : 'Playing complete audio at 1.16× speed (no cutoff)'));
  take.naturalDurationMs = 2620;
  view.rerender(content());
  expect(screen.getByText(zh ? '偏快 1.31×' : '1.31× fast')).toHaveAttribute('title', expect.stringContaining(
    zh ? '超出 1.25× 最高加速上限（需 1.31×）' : 'Exceeds the 1.25× speed cap (needs 1.31×)'));
  fireEvent.click(screen.getByText(zh ? '已改配音稿' : 'Script edited'));
  expect(screen.getByText(zh ? '同步到字幕' : 'Sync to subtitles')).toBeEnabled();
  session.dispose();
});

it('keeps the caret on the edited line when its recording is retired and the group splits', async () => {
  const session = await reviewSession();
  const content = () => <LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>;
  const view = render(content());
  const field = screen.getByLabelText('Translation 2');
  act(() => field.focus());
  fireEvent.change(field, { target: { value: 'there!', selectionStart: 3, selectionEnd: 3 } });
  view.rerender(content());
  expect(screen.getByLabelText('Translation 2')).toHaveFocus();
  expect(screen.getByLabelText('Translation 2')).toHaveProperty('selectionStart', 3);
  expect(screen.queryByText('Combined 01–02')).toBeNull();
  session.dispose();
});

it('shows controls once per unit, plays normalized samples exclusively and releases the context', async () => {
  const session = await reviewSession();
  const created = vi.fn(), close = vi.fn(), stop = vi.fn(), start = vi.fn(), buffers: Float32Array[] = [];
  vi.stubGlobal('AudioContext', class {
    constructor() { created(); }
    resume = async () => {};
    close = close;
    createBufferSource = () => ({ start, stop, connect: vi.fn(), disconnect: vi.fn() });
    createBuffer = (_channels: number, length: number) => {
      const buffer = new Float32Array(length);
      buffers.push(buffer);
      return { getChannelData: () => buffer };
    };
  });
  const view = render(<LanguageProvider initialPreference="zh-CN"><TranslationResult session={session} /></LanguageProvider>);
  expect(screen.getByText('合句配音 01–02')).toBeVisible();
  expect(document.querySelectorAll('.wt-take-info > .wt-listen')).toHaveLength(2);
  expect(screen.getByText('偏快 1.25×').closest('.wt-review')).toHaveAttribute('data-disclosure', 'always');
  expect(document.querySelector('.wt-review[data-disclosure=auto] .subtitle-dubbing-ratio')).toHaveAttribute('data-tone', 'normal');
  expect(document.querySelector('.wt-script-dot')).toBeNull();
  expect(document.querySelector('.wt-retake [data-urgent=true]')).toHaveTextContent('缩短并重配');
  fireEvent.click(screen.getByText('已改配音稿'));
  expect(screen.getByText('重配后将同步更新当前音色的画面与导出字幕，可撤销还原。')).toBeVisible();
  expect(screen.getByLabelText('撤销配音稿修改')).toBeEnabled();
  expect(screen.getByText('1 段超出 1.10×').closest('header')).toBeVisible();
  fireEvent.click(screen.getAllByText('试听本段')[0]!);
  expect(buffers[0]).toEqual(session.segments.get('1')!.samples);
  fireEvent.click(screen.getByText('试听本段'));
  expect(stop).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('停止'));
  expect(stop).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getAllByText('试听本段')[0]!);
  view.unmount();
  expect(start).toHaveBeenCalledTimes(3);
  expect(stop).toHaveBeenCalledTimes(3);
  expect(created).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  session.dispose();
});

it('syncs grouped dialogue, clears unused caption rows and keeps the other take', async () => {
  const session = await reviewSession();
  const previous = session.segments.get('3');
  const calls = mockSpeech();
  render(<LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>);
  fireEvent.click(screen.getByText('Script edited'));
  fireEvent.change(screen.getByLabelText('Dubbing script 01–02'), { target: { value: 'Welcome!' } });
  fireEvent.click(screen.getAllByText('Redub')[0]!);
  await waitFor(() => expect(session.completed).toBe('dubbing'));
  expect(calls).toEqual(['Welcome!']);
  expect(session.segments.get('2')?.spokenText).toBe('Welcome!');
  expect(session.segments.get('1')).toBe(session.segments.get('2'));
  expect(session.segments.get('3')).toBe(previous);
  expect(session.project.cues.map(c => c.targetText)).toEqual(['Welcome!', '', 'Bye']);
  session.dispose();
});

it.each([true, false])('undo restores the original script with a cached recording available = %s', async cached => {
  const session = await reviewSession();
  const store = adapters.history.jobStore;
  const segment = session.segments.get('1')!;
  const wav = engine.encodeMonoWav(new Float32Array(48000).fill(.35), 24000);
  if (cached) await store.saveProject(session.project, [await makeAudioTake(session.project,
    { ...segment, wav, spokenText: 'Hi there', previousSpokenText: undefined })], { jobId: 'local' });
  await store.saveProject(session.project, [await makeAudioTake(session.project, segment)], { jobId: 'local' });
  session.dispose();
  const restored = new TranslationSession(adapters, vi.fn(), 'en');
  await restored.restore('local');
  const calls = mockSpeech();
  restored.change({ cues: restored.project.cues.map(c => c.id === '2' ? { ...c, endSec: 1.98 } : c) });
  await restored.flush();
  await restored.undoRewrite(restored.project.cues[0]!);
  expect(calls).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  if (cached) {
    expect(restored.error).toBeUndefined();
    expect(restored.segments.get('1')?.spokenText).toBe('Hi there');
    expect(restored.segments.get('1')?.previousSpokenText).toBeUndefined();
    expect(await restored.segments.get('1')!.wav.arrayBuffer()).toEqual(await wav.arrayBuffer());
  } else {
    expect(restored.error).toMatchObject({ message: 'missing_original_recording' });
    expect(restored.segments.get('1')?.spokenText).toBe('Hello');
  }
  restored.dispose();
});

it('filters grouped issues and retries just failed lines, leaving unattempted rows alone', async () => {
  const session = await reviewSession();
  const keep = session.segments.get('1');
  session.project.cues.push({ id: '4', targetText: 'Later', sourceText: 'Mas', startSec: 3, endSec: 4 });
  session.segments.delete('3');
  session.failedDubbingCueIds = ['3'];
  const calls = mockSpeech();
  render(<LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>);
  expect(screen.getByText('1 line failed')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Issues only'));
  expect(screen.getByLabelText('Translation 4')).not.toBeVisible();
  expect(screen.getByLabelText('Translation 2')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Show all'));
  expect(screen.getByLabelText('Translation 4')).toBeVisible();
  fireEvent.click(screen.getByTitle('Retry failed lines'));
  await waitFor(() => expect(session.completed).toBe('dubbing'));
  expect(calls).toEqual(['Bye']);
  expect(session.failedDubbingLines).toBe(0);
  expect(session.segments.get('1')).toBe(keep);
  session.dispose();
});

it('keeps pending edits while filtering and does not charge when reading the original fails', async () => {
  const session = await reviewSession();
  const calls = mockSpeech();
  render(<LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>);
  fireEvent.click(screen.getByText('Script'));
  fireEvent.change(screen.getByLabelText('Dubbing script 03'), { target: { value: 'Later!' } });
  fireEvent.click(screen.getByLabelText('Issues only'));
  expect(screen.getByLabelText('Dubbing script 03')).not.toBeVisible();
  fireEvent.click(screen.getByLabelText('Show all'));
  expect(screen.getByLabelText('Dubbing script 03')).toHaveValue('Later!');
  vi.spyOn(adapters.history.jobStore, 'originalRecording').mockRejectedValue(new Error('storage_disabled'));
  await session.undoRewrite(session.project.cues[0]!);
  expect(session.error).toMatchObject({ message: 'storage_disabled' });
  expect(calls).toEqual([]);
  session.dispose();
});

it('warns once per overrun, locates the first affected row and allows export anyway', async () => {
  const session = await reviewSession();
  const save = vi.spyOn(session, 'export').mockImplementation(() => undefined);
  render(<LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>);
  fireEvent.click(screen.getByText('Export video'));
  expect(screen.getByRole('alert')).toHaveTextContent('1 segment exceeds 1.10×');
  fireEvent.click(screen.getByText('Review and shorten'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText('Translation 1').closest('[role=listitem]')).toHaveAttribute('data-selected', 'true');
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Export video'));
  fireEvent.click(screen.getByText('Export anyway'));
  expect(save).toHaveBeenCalledWith('audio');
  session.dispose();
});

it('keeps search and settings collapsed and edits the right column with undo and redo', async () => {
  await seed();
  const { container } = show('local');
  const target = await screen.findByDisplayValue('Hello');
  await waitFor(() => expect(container.querySelectorAll('.subtitle-workflow-steps li')).toHaveLength(5));
  expect(container.querySelector('.creator-task-progress-bar')).toBeNull();
  expect(screen.queryByRole('search')).toBeNull();
  expect(screen.queryByRole('button', { name: /Redub|Shorten/i })).toBeNull();
  expect(screen.queryByRole('tablist')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  fireEvent.change(screen.getByLabelText('Find'), { target: { value: 'Hello' } });
  fireEvent.change(screen.getByLabelText('Replace with'), { target: { value: 'Hi' } });
  fireEvent.click(screen.getByText('Replace all'));
  expect(target).toHaveValue('Hi');
  expect(screen.getByLabelText('Source 1')).toHaveValue('Hola');
  fireEvent.keyDown(target, { ctrlKey: true, key: 'z' });
  expect(target).toHaveValue('Hello');
  fireEvent.keyDown(target, { metaKey: true, shiftKey: true, key: 'Z' });
  expect(target).toHaveValue('Hi');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  fireEvent.keyDown(target, { ctrlKey: true, key: 'y' });
  expect(target).toHaveValue('Hi');
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.getByRole('tab', { name: 'Subtitle style' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'AI dubbing' }));
  expect(await screen.findByText(/Generate all dubbing/)).toBeVisible();
  expect(screen.queryByLabelText('Audio mix')).toBeNull();
  expect(screen.queryByText(/Audio mix|15% original/)).toBeNull();
});

it('switches preview tracks without changing the saved dubbing level', async () => {
  const project = engine.createProject(fingerprintKey(original), 'en');
  const cue = { id: '1', startSec: 0, endSec: 2, sourceText: 'Hola', targetText: 'Hello' };
  project.cues = [cue];
  const take = await engine.fitDubbingSegment({ cue, text: cue.targetText,
    wav: engine.encodeMonoWav(new Float32Array(48000), 24000) });
  const store = adapters.history.jobStore;
  await store.saveProject(project, [await makeAudioTake(project, take)], { jobId: 'local' });
  vi.spyOn(store.media, 'loadProjectMedia').mockResolvedValue(original);
  const save = vi.spyOn(store, 'saveProject');
  show('local');
  const audio = within(await screen.findByRole('group', { name: 'Audio' }));
  const originalButton = audio.getByRole('button', { name: 'Original' });
  const dubbingButton = audio.getByRole('button', { name: 'Dubbing' });
  await waitFor(() => expect(dubbingButton).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(originalButton);
  expect(originalButton).toHaveAttribute('aria-pressed', 'true');
  expect(dubbingButton).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(dubbingButton);
  expect(dubbingButton).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Saving')).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it.each(['en-US', 'zh-CN'] as const)('reuses the completed MP4 and releases it on close in %s', async locale => {
  const zh = locale === 'zh-CN';
  await seed();
  const downloads: string[][] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) {
    downloads.push([this.href, this.download]);
  });
  const encode = vi.fn().mockResolvedValue(new Blob(['encoded']));
  adapters.loadEngine = async () => ({ ...engine, pickOutput: () => undefined, chooseContainer: () => 'mp4',
    exportVideo: encode, mixDubbedAudioTrack: async () => ({
      channels: [new Float32Array(1), new Float32Array(1)], sampleRate: 48000, numberOfFrames: 1
    }) });
  const refresh = vi.fn();
  const session = new TranslationSession(adapters, refresh, 'en');
  await session.restore('local');
  session.source = original;
  session.media = { ...await inspect(), hasVideo: true };
  const content = () => <LanguageProvider initialPreference={locale}><TranslationResult session={session} /></LanguageProvider>;
  const view = render(content());
  refresh.mockImplementation(() => view.rerender(content()));
  fireEvent.click(screen.getByText(zh ? '导出视频' : 'Export video'));
  fireEvent.click(screen.getByText(zh ? '开始导出' : 'Start export'));
  await screen.findByText(zh ? '导出完成' : 'Export complete');
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByText(zh ? '下载 MP4' : 'Download MP4'));
  expect(encode).toHaveBeenCalledOnce();
  expect(downloads).toEqual([['blob:local', expect.stringMatching(/\.mp4$/)], downloads[0]]);
  expect(URL.createObjectURL).toHaveBeenCalledOnce();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByText(zh ? '关闭' : 'Close'));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local');
  session.dispose();
});

it('only passes original audio to subtitle exports without any dubbing', async () => {
  await seed();
  const mix = vi.fn<typeof engine.mixDubbedAudioTrack>().mockResolvedValue({
    channels: [new Float32Array(1), new Float32Array(1)], sampleRate: 48000, numberOfFrames: 1
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  adapters.loadEngine = async () => ({ ...engine, mixDubbedAudioTrack: mix, pickOutput: () => undefined,
    chooseContainer: () => 'mp4', exportVideo: vi.fn() });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('local');
  session.source = original;
  session.media = { ...await inspect(), hasVideo: true };
  await session.export('burn-in-dub');
  expect(mix.mock.calls[0]?.[0].file).toBe(original);
  const cue = session.project.cues[0]!;
  session.segments.set(cue.id, await engine.fitDubbingSegment({ cue, text: cue.targetText,
    wav: engine.encodeMonoWav(new Float32Array(48000), 24000) }));
  for (const mode of ['burn-in-dub', 'stream-copy-dub', 'audio'] as const) {
    await session.export(mode);
    expect(session.error).toBeUndefined();
    const input = mix.mock.calls.at(-1)![0];
    expect(input.file).toBeUndefined();
    expect(input.segments).toHaveLength(1);
  }
  session.dispose();
});

it.each(['zh-CN', 'en-US'] as const)('enables WebM stream copy and labels its container in %s', async language => {
  await seed();
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('local');
  session.media = { ...await inspect(), hasVideo: true };
  for (const cue of session.project.cues) session.segments.set(cue.id, await engine.fitDubbingSegment({
    cue, text: cue.targetText, wav: engine.encodeMonoWav(new Float32Array(48000), 24000)
  }));
  vi.spyOn(session, 'container').mockReturnValue('webm');
  render(<LanguageProvider initialPreference={language}><WebExportDialog session={session} close={vi.fn()} review={vi.fn()} /></LanguageProvider>);
  expect(screen.getByRole('radio', { name: language === 'zh-CN' ? /纯配音无字幕视频（WebM）/ : /Dubbed video without subtitles \(WebM\)/ })).toBeEnabled();
  expect(screen.getByRole('radio', { name: /MP4/ })).toBeDisabled();
  session.dispose();
});

it.each([['zh-CN', 3.96, '当前可用 3.9 积分'], ['en-US', 0.09, 'Available <0.1.']] as const)(
  'does not overstate the paywall balance in %s', (language, credits, text) => {
    render(<LanguageProvider initialPreference={language}><AuthPaywallModals dialog={{
      kind: 'payment', stage: 'preflight', estimate: 4, credits, status: 'ready', plans: [],
      checkout: vi.fn(), reload: vi.fn(), cancel: vi.fn(), clip: vi.fn()
    }} /></LanguageProvider>);
    expect(screen.getByRole('dialog')).toHaveTextContent(text);
  });

it('shows three export choices and explains unavailable audio without a dub', async () => {
  await seed();
  show('local');
  const button = await screen.findByRole('button', { name: 'Export video' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getAllByRole('radio')).toHaveLength(3);
  expect(dialog.getByRole('radio', { name: /Dubbed video/ })).toBeDisabled();
  expect(dialog.getByRole('radio', { name: /WAV/ })).toBeDisabled();
  expect(dialog.getAllByText(/Generate AI dubbing first/).length).toBeGreaterThan(0);
  expect(dialog.getByText('Start export')).toBeDisabled();
});

it('exposes progress snapshots and keeps 30 undoable subtitle edits independent of display mode', async () => {
  await seed();
  const render = vi.fn();
  const session = new TranslationSession(adapters, render, 'en');
  const loading = session.restore('local');
  expect(session.stageProgress).toMatchObject({ step: 'restore', startedAtMs: expect.any(Number) });
  await loading;
  expect(session.stageProgress).toBeUndefined();
  expect(session.captionDisplay).toBe('bilingual');
  session.change({ style: { ...session.project.style, bilingual: false } });
  expect(session.captionDisplay).toBe('target');
  for (let i = 1; i <= 31; i++) session.change({ cues: session.project.cues.map(c => ({ ...c, targetText: String(i) })) });
  session.captionDisplay = 'source';
  for (let i = 0; i < 31; i++) session.undo();
  expect(session.canUndo).toBe(false);
  expect(session.project.cues[0]?.targetText).toBe('1');
  session.redo();
  expect(session.project.cues[0]?.targetText).toBe('2');
  expect(session.project.style.displayMode).toBe('source');
  session.change({ cues: session.project.cues.map(c => ({ ...c, targetText: 'new' })) });
  expect(session.canRedo).toBe(false);
  session.captionDisplay = 'off';
  await session.flush();
  expect((await adapters.history.jobStore.loadProject('local')).project?.style.displayMode).toBe('off');
  session.dispose();
});

it('offers both Chinese scripts and preserves raw recognition checkpoints in older drafts', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
  const source = screen.getByLabelText(/Source language/);
  const target = screen.getByLabelText(/Target language/);
  expect(source).toHaveValue('');
  expect(target).toHaveValue('en');
  fireEvent.keyDown(source, { key: 'ArrowDown' });
  const search = screen.getByRole('searchbox', { name: 'Search options' });
  fireEvent.change(search, { target: { value: 'traditional' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(source).toHaveFocus();
  expect(source).toHaveValue('zh_tw');
  fireEvent.click(target);
  fireEvent.click(screen.getByRole('option', { name: 'Simplified Chinese' }));
  expect(target).toHaveValue('zh_cn');
  const project = engine.createProject('old', 'zh');
  project.sourceLanguage = 'zh_tw';
  project.transcript = { portrait: true, chunks: [{ chunkStartSec: 0, language: 'chinese',
    text: '試著', words: [{ word: '著', start: 0, end: 0 }], segments: [{ text: '試著', start: 0, end: 1 }] }] };
  project.chatCache = { key: '{"terms":[]}' };
  await adapters.history.jobStore.saveProject(project);
  const restored = await adapters.history.jobStore.loadProject('old');
  expect(restored.project).toMatchObject({ targetLanguage: 'zh_cn', sourceLanguage: 'zh_tw',
    transcript: project.transcript, chatCache: project.chatCache });
});

it('reuses completed audio chunks after a failed upload and a draft reload', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (path.endsWith('/completions')) return Response.json({ choices: [{ finish_reason: 'stop',
      message: { content: JSON.stringify({ items: [{ id: 'cue-1', target: 'one' }, { id: 'cue-2', target: 'two' }] }) } }] });
    return Response.json({ models: [] });
  }));
  const uploads: number[] = [];
  adapters.loadEngine = async () => ({
    ...engine, inspectMediaFile: inspect,
    extractAudio: async () => ({ firstAudioPtsSec: 0, chunks: [0, 1].map(index => ({
      index, blob: new Blob(), startSec: 3 * index, durationSec: 3, filename: `${index}.wav`, format: 'wav', skippedSilent: false
    })) }),
    transcribeChunk: async chunk => {
      uploads.push(chunk.index);
      if (uploads.length === 2) throw new TypeError('offline');
      return { chunkStartSec: chunk.startSec, segments: [{ start: 0, end: 1, text: `line ${chunk.index}` }] };
    }
  });
  const first = new TranslationSession(adapters, vi.fn(), 'en');
  await first.start(original, created);
  expect(first.error).toBeInstanceOf(TypeError);
  first.dispose();
  const next = new TranslationSession(adapters, vi.fn(), 'en');
  await next.restore(first.id!);
  expect(next.project.partialAsr?.chunks).toHaveLength(1);
  expect(next.source && fingerprintKey(next.source)).toBe(fingerprintKey(original));
  await next.resume();
  expect(next.error).toBeUndefined();
  expect(uploads).toEqual([0, 1, 1]);
  expect(next.project.partialAsr).toBeUndefined();
  expect(next.project.transcript?.chunks).toHaveLength(2);
  next.dispose();
});

it('reports a single upload, cloud wait, glossary, completed lines and finalization', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
    if (path.endsWith('/completions')) return Response.json({ choices: [{ finish_reason: 'stop',
      message: { content: JSON.stringify({ items: [{ id: 'cue-1', target: 'translated' }] }) } }] });
    return Response.json({ models: [] });
  }));
  adapters.loadEngine = async () => ({
    ...engine, inspectMediaFile: inspect,
    extractAudio: async ({ onProgress }) => {
      onProgress?.(0.45, 'decoding_audio');
      return { firstAudioPtsSec: 0, chunks: [{ index: 0, blob: new Blob(), startSec: 0,
        durationSec: 378, filename: 'test.wav', format: 'wav', skippedSilent: false }] };
    },
    transcribeChunk: async (_, options) => {
      options.onStageChange?.('uploading');
      options.onUploadProgress?.(0.37);
      options.onStageChange?.('transcribing');
      return { chunkStartSec: 0, segments: [{ start: 0, end: 1, text: 'hello' }] };
    }
  });
  const stages: WebStageProgress[] = [];
  const session = new TranslationSession(adapters, () => {
    if (session.stageProgress) stages.push(session.stageProgress);
  }, 'en');
  await session.start(original, created);
  expect(session.error).toBeUndefined();
  expect(stages).toContainEqual(expect.objectContaining({ step: 'extract', ratio: 0.45, sublabel: 'decoding_audio' }));
  const upload = stages.find(stage => stage.ratio === 0.37);
  expect(upload).toMatchObject({ step: 'transcribe', sublabel: 'uploading', chunkIndex: 1, chunkTotal: 1 });
  expect(stages.find(stage => stage.sublabel === 'transcribing')).toMatchObject({
    startedAtMs: upload?.startedAtMs, ratio: undefined, estimatedSeconds: 25
  });
  expect(stages.find(stage => stage.step === 'terminology')).toBeDefined();
  expect(stages).toContainEqual(expect.objectContaining({ step: 'translate', ratio: 1, completedItems: 1, totalItems: 1, chunkTotal: 1 }));
  expect(stages.at(-1)).toMatchObject({ step: 'finalizing', minimum: 98 });
  session.dispose();
});

it.each([401, 402])('persists sibling replies while a batch is paused on %s', async status => {
  const project = engine.createProject('clip.mp4:1:1', 'en');
  project.transcript = { portrait: true, chunks: [{ chunkStartSec: 0, text: 'line',
    words: [{ word: 'line', start: 0, end: 1 }] }] };
  const store = adapters.history.jobStore;
  await store.saveProject(project, [], { jobId: 'clip' });
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/completions')) {
      if (JSON.parse(String(init.body)).messages[1].content === 'pause') return new Response(null, { status });
      return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
    }
    return Response.json({ models: [], plans: [] });
  });
  let persisted: Record<string, string> | undefined;
  adapters.loadEngine = async () => ({
    ...engine, extractTranslationBrief: async () => ({ terms: [] }),
    runSubtitlePipeline: async (_, options) => {
      const signal = new AbortController().signal;
      const paused = options.chat!('pause', 4096, signal);
      await vi.waitFor(() => expect(adapters.paywall.getSnapshot()).toBeDefined());
      await options.chat!('sibling', 4096, signal);
      persisted = (await store.loadProject('clip')).project?.chatCache;
      adapters.paywall.getSnapshot()?.cancel();
      await paused;
      return [];
    }
  });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('clip');
  await session.resume();
  session.dispose();
  expect(session.error).toBeUndefined();
  expect(Object.values(persisted ?? {})).toEqual(['{"ok":true}']);
});

it('restores confirmed sentence progress after a worker interruption without replaying audio', async () => {
  const project = engine.createProject('clip.mp4:1:1', 'en');
  project.transcript = { portrait: true, chunks: [{ chunkStartSec: 0, text: 'line',
    words: [{ word: 'line', start: 0, end: 1 }] }] };
  await adapters.history.jobStore.saveProject(project, [], { jobId: 'clip' });
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    return Response.json({ models: [] });
  }));
  const transcribeChunk = vi.fn();
  adapters.loadEngine = async () => ({
    ...engine, transcribeChunk, extractTranslationBrief: async () => ({ terms: [] }),
    runSubtitlePipeline: async (_, options) => {
      options.onProgress?.('translate', 3, 10);
      throw new Error('interrupted');
    }
  });
  const first = new TranslationSession(adapters, vi.fn(), 'en');
  await first.restore('clip');
  await first.resume();
  expect(first.error).toMatchObject({ message: 'interrupted' });
  first.dispose();
  const next = new TranslationSession(adapters, vi.fn(), 'en');
  await next.restore('clip');
  const task = next.resume();
  expect(next.stageProgress?.minimum).toBeCloseTo(74.9);
  const view = render(<LanguageProvider initialPreference="zh-CN"><WebProgressBar session={next} /></LanguageProvider>);
  const list = screen.getByRole('list', { name: '执行阶段' });
  expect(list.querySelector('[aria-current]')).toHaveTextContent('翻译');
  expect(list.querySelectorAll('[data-completed="true"]')).toHaveLength(6);
  view.unmount();
  await task;
  expect(transcribeChunk).not.toHaveBeenCalled();
  next.dispose();
});

it.each([
  ['bilingual', ['Hello', 'Hola']], ['source', ['Hola']], ['target', ['Hello']], ['off', []]
] as const)('draws the selected caption tracks in %s mode and clears the previous preview', (displayMode, lines) => {
  const context = { clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), strokeText: vi.fn(), fillText: vi.fn(),
    measureText: () => ({ width: 24 }) };
  engine.drawSubtitleCue(context as unknown as CanvasRenderingContext2D,
    { id: '1', startSec: 0, endSec: 1, primary: 'Hello', secondary: 'Hola' }, 1280, 720,
    { ...engine.DEFAULT_SUBTITLE_STYLE, displayMode, backdropMode: 'stroke' }, { clearCanvas: true });
  expect(context.clearRect).toHaveBeenCalledOnce();
  expect(context.fillText.mock.calls.map(([text]) => text)).toEqual(lines);
});

it('keeps the reselect prompt hidden while restoring cached media in StrictMode', async () => {
  await seed();
  let finish!: (file: File) => void;
  vi.spyOn(adapters.history.jobStore.media, 'loadProjectMedia').mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const { container } = show('local');
  expect(await screen.findByText('Restoring local video…')).toBeVisible();
  expect(screen.queryByLabelText('Reselect original file')).toBeNull();
  await act(async () => finish(original));
  await waitFor(() => expect(container.querySelector('video')).toHaveAttribute('src', 'blob:local'));
  expect(screen.queryByLabelText('Reselect original file')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it('reconstructs built-in samples from the template without charging for transcription again', async () => {
  await adapters.history.jobStore.saveProject(engine.createProject('sample-10s.mp4:3:0', 'en'), [], { jobId: 'demo' });
  const sampleVideo = vi.fn(async () => new File(['abc'], 'sample-10s.mp4', { lastModified: 0 }));
  adapters.loadEngine = async () => ({ ...engine, sampleVideo, inspectMediaFile: inspect });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('demo');
  expect(session.source?.name).toBe('sample-10s.mp4');
  expect(session.project.targetLanguage).toBe('en');
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('video-translation-demo.mp4'), expect.anything());
  session.dispose();
});

it('starts extraction without waiting for the background video copy', async () => {
  let finish!: (result: boolean) => void;
  const cache = vi.spyOn(adapters.history.jobStore.media, 'cacheProjectMedia')
    .mockReturnValue(new Promise(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    return Response.json({ models: [] });
  }));
  const extractAudio = vi.fn().mockRejectedValue(new Error('stop after extraction starts'));
  adapters.loadEngine = async () => ({ ...engine, inspectMediaFile: inspect, extractAudio });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.start(original, created);
  expect(cache).toHaveBeenCalledWith(session.id, original);
  expect(extractAudio).toHaveBeenCalledOnce();
  finish(false);
  session.dispose();
});

it('restores text in StrictMode, rejects mismatches until confirmed and reattaches without a gateway call', async () => {
  await seed();
  const { container } = show('local');
  expect(await screen.findByDisplayValue('Hello')).toBeVisible();
  fireEvent.click(screen.getByText('Download subtitles'));
  expect(screen.getByText('Bilingual subtitles (.srt)')).toBeEnabled();
  const input = await screen.findByLabelText('Reselect original file');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const mismatch = new File(['different'], 'other.mp4');
  fireEvent.change(input, { target: { files: [mismatch] } });
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('File fingerprint mismatch'));
  expect(inspect).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { files: [mismatch] } });
  await waitFor(() => expect(container.querySelector('video')).toHaveAttribute('src', 'blob:local'));
  expect(inspect).toHaveBeenCalledOnce();
  expect((await adapters.history.jobStore.media.loadProjectMedia('local'))?.name).toBe('other.mp4');
  expect(created).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('accepts matching drag and drop and serializes the latest edit with the media timestamp in history', async () => {
  await seed();
  const { container } = show('local');
  const confirm = vi.spyOn(window, 'confirm');
  fireEvent.drop(await screen.findByText(/Reselect the original media/), { dataTransfer: { files: [original] } });
  await waitFor(() => expect(container.querySelector('video')).toBeInTheDocument());
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Translation 1'), { target: { value: 'New text' } });
  fireEvent.change(screen.getByLabelText('Translation 1'), { target: { value: 'Final line' } });
  await screen.findByText('Saved locally');
  const { jobs } = await adapters.history.service.listJobs('web');
  expect(jobs).toHaveLength(1);
  const response = await adapters.history.service.openArtifact('local', 'local:subtitle');
  expect(await response.text()).toContain('00:00:00,250 --> 00:00:02,250\nFinal line\nHola');
});

it.each([401, 402])('opens a popup synchronously for %s and resumes only the rejected translation batch', async status => {
  const keys: string[] = [];
  const open = vi.spyOn(window, 'open').mockReturnValue({
    close: vi.fn(), location: { replace: vi.fn() }
  } as unknown as Window);
  let briefCalls = 0;
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/plans')) return Response.json({ plans: [{ id: 'starter', currency: 'usd', amountUnits: 500, creditUnits: 200_000_000 }] });
    if (path.endsWith('/checkout')) return Response.json({ orderId: 'order1', url: 'https://checkout.stripe.com/pay' });
    if (path.endsWith('/orders/order1')) return Response.json({ order: { id: 'order1', status: 'completed' } });
    if (!path.endsWith('/completions')) return Response.json({ models: [] });
    const input = JSON.parse(JSON.parse(String(init.body)).messages[1].content);
    if (input.items) {
      keys.push(new Headers(init.headers).get('Idempotency-Key') ?? '');
      if (keys.length === 2) return new Response(null, { status });
    } else briefCalls++;
    const value = input.items ? { items: input.items.map(({ id }: { id: string }) => ({ id, target: 'Line ' + id })) } : { terms: [] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  }));
  show();
  const lines = Array.from({ length: 25 }, (_, i) =>
    `${i + 1}\n${engine.formatSrtTimestamp(i)} --> ${engine.formatSrtTimestamp(i + 1)}\nSource ${i}`).join('\n\n');
  choose(new File([lines], 'source.srt'));
  const dialog = await screen.findByRole('dialog', {}, { timeout: 3500 });
  expect(screen.queryByText('Resume translation')).toBeNull();
  const action = await within(dialog).findByRole('button', { name: status === 401 ? /Sign in again/ : /Buy Starter/ });
  fireEvent.click(action);
  expect(open).toHaveBeenCalledWith(status === 401 ? '/auth?returnTo=%2Fapp%3Fauth_popup%3D1' : 'about:blank', '_blank');
  if (status === 402) await screen.findByText(/Waiting for payment/);
  const channel = new BroadcastChannel(status === 401 ? 'opencreator-auth' : 'opencreator-billing');
  channel.postMessage(status === 401 ? { type: 'auth-complete' } : { type: 'order_completed', orderId: 'order1' });
  channel.close();
  await screen.findByText('Bilingual subtitles ready');
  expect(keys).toHaveLength(3);
  expect(keys[0]).not.toEqual(keys[1]);
  expect(keys[2]).toEqual(keys[1]);
  expect(briefCalls).toBe(1);
  expect(created).toHaveBeenCalledOnce();
  const restored = await adapters.history.jobStore.loadProject(created.mock.calls[0]?.[0]);
  expect(restored.project?.cues[24]?.targetText).toBe('Line cue-25');
});

it('persists shortened dialogue together with the displayed caption and a local undo', async () => {
  await seed();
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/speech')) return new Response(engine.encodeMonoWav(new Float32Array(48000), 24000));
    return Response.json({ models: [] });
  });
  vi.spyOn(await import('../adapters/web-gateway-http.js'), 'chatJson')
    .mockResolvedValue({ items: [{ unit_id: 'C1_0', target_text: 'Hi' }] });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('local');
  const cue = session.project.cues[0]!;
  session.segments.set(cue.id, await engine.fitDubbingSegment({ cue, text: cue.targetText,
    wav: engine.encodeMonoWav(new Float32Array(60000), 24000) }));
  await session.generate(cue, true);
  expect(session.project.cues[0]?.targetText).toBe('Hi');
  session.dispose();
  const reopened = new TranslationSession(adapters, vi.fn(), 'en');
  await reopened.restore('local');
  expect(reopened.project.cues[0]?.targetText).toBe('Hi');
  expect(reopened.segments.get(cue.id)).toMatchObject({ spokenText: 'Hi', previousSpokenText: 'Hello' });
  reopened.dispose();
});

it('keeps the existing text and take when shorter replacement audio is truncated', async () => {
  await seed();
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (path.endsWith('/speech')) return new Response(engine.encodeMonoWav(new Float32Array(24000), 24000)
      .slice(0, -2, 'audio/wav'));
    return Response.json({ models: [] });
  }));
  vi.spyOn(await import('../adapters/web-gateway-http.js'), 'chatJson')
    .mockResolvedValue({ items: [{ unit_id: 'C1_0', target_text: 'Hi' }] });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('local');
  const cue = session.project.cues[0]!;
  const take = await engine.fitDubbingSegment({ cue, text: cue.targetText,
    wav: engine.encodeMonoWav(new Float32Array(48000), 24000) });
  session.segments.set(cue.id, take);
  await session.generate(cue, true);
  expect(session.error).toMatchObject({ cueIndex: 1, message: 'truncated_wav' });
  expect(session.segments.get(cue.id)).toBe(take);
  expect(session.project.cues[0]?.targetText).toBe('Hello');
  session.dispose();
});

it('reports partial dubbing in both languages and retries only the missing line', async () => {
  await seed();
  const calls: string[] = [];
  const wav = engine.encodeMonoWav(new Float32Array(24000), 24000);
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (!path.endsWith('/speech')) return Response.json({ models: [] });
    const { input } = JSON.parse(String(init.body));
    calls.push(input);
    if (input === 'Line 2' && calls.filter(text => text === input).length <= 2) return new Response(null, { status: 500 });
    return new Response(wav);
  });
  const session = new TranslationSession(adapters, vi.fn(), 'en');
  await session.restore('local');
  session.project.cues = Array.from({ length: 10 }, (_, i) => ({
    id: `${i + 1}`, startSec: i, endSec: i + 1, sourceText: 'Hola', targetText: `Line ${i + 1}`
  }));
  await session.generate();
  expect(session.error).toMatchObject({ status: 500, cueIndex: 2 });
  const bar = (language: 'en-US' | 'zh-CN') => <LanguageProvider key={language} initialPreference={language}>
    <WebProgressBar session={session} />
  </LanguageProvider>;
  const view = render(bar('zh-CN'));
  expect(screen.getByRole('alert')).toHaveTextContent('已完成 9/10，1 行失败');
  expect(screen.getByRole('button', { name: '继续补配' })).toBeEnabled();
  view.rerender(bar('en-US'));
  expect(screen.getByRole('alert')).toHaveTextContent('9/10 complete, 1 line failed');
  expect((await adapters.history.jobStore.loadProject('local')).audioTakes).toHaveLength(9);
  fireEvent.click(screen.getByRole('button', { name: 'Resume dubbing' }));
  await waitFor(() => expect(session.completed).toBe('dubbing'));
  expect(calls.slice(11)).toEqual(['Line 2']);
  expect((await adapters.history.jobStore.loadProject('local')).audioTakes).toHaveLength(10);
  session.dispose();
});

it('leaves subtitles ready until the user requests dubbing in the studio when AI dubbing is off', async () => {
  const calls = mockSpeech();
  show();
  choose(new File(['1\n00:00:00,000 --> 00:00:02,000\nHello\nHola'], 'lines.srt'));
  await screen.findByText('Bilingual subtitles ready');
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.click(screen.getByRole('tab', { name: 'AI dubbing' }));
  const generate = await screen.findByRole('button', { name: /Generate all dubbing/ });
  expect(calls).toEqual([]);
  fireEvent.click(generate);
  await screen.findByText('Dubbing ready');
  expect(calls).toEqual(['Hello']);
});

it('automatically dubs, retries only interrupted speech and never replays restored takes', async () => {
  const calls: string[] = [];
  const wav = engine.encodeMonoWav(new Float32Array(24000), 24000);
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ account: { id: 'account' } });
    if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'csrf' });
    if (path.endsWith('/summary')) return Response.json({ balance: { availableUnits: 500_000_000 } });
    if (!path.endsWith('/speech')) return Response.json({ models: [] });
    const { input } = JSON.parse(String(init.body));
    calls.push(input);
    if (input === 'Two' && calls.filter(text => text === input).length === 1) return new Response(null, { status: 401 });
    return new Response(wav);
  }));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
  fireEvent.click(screen.getByRole('switch', { name: 'AI dubbing' }));
  expect(screen.queryByLabelText('Dub automatically after translation')).toBeNull();
  choose(new File(['1\n00:00:00,000 --> 00:00:01,000\nOne\nUno\n\n2\n00:00:01,000 --> 00:00:02,000\nTwo\nDos'], 'lines.srt'));
  const verify = await screen.findByRole('button', { name: 'Verify sign-in' });
  await screen.findByText('Generating initial dubbing · 1 / 2 lines');
  fireEvent.click(verify);
  await screen.findByText('Dubbing ready');
  expect(calls.sort()).toEqual(['One', 'Two', 'Two']);
  const id = created.mock.calls[0]![0];
  const saved = await adapters.history.jobStore.loadProject(id);
  expect(saved.audioTakes).toHaveLength(2);
  const restored = new TranslationSession(adapters, vi.fn(), 'en');
  await restored.restore(id);
  expect(restored.fullyDubbed).toBe(true);
  await restored.resume();
  await restored.resume(true);
  await restored.generateSelected();
  expect(calls).toHaveLength(3);
  restored.dispose();
});
