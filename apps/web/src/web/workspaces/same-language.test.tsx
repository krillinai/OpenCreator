import { File as NativeFile } from 'node:buffer';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { createWebAdapters } from '../adapters/web-adapters.js';
import * as engine from '../engine/index.js';
import WebVideoTranslationWorkspace from './WebVideoTranslationWorkspace.js';
import { TranslationSession } from './translation-session.js';

let adapters: ReturnType<typeof createWebAdapters>;
const probe = vi.fn<typeof engine.languageProbeInput>();
const file = new File(['video'], 'clip.mp4');
const choose = () => fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
const start = () => fireEvent.click(screen.getByText('Start translation'));
const select = (label: string, name: string) => {
  if (!screen.queryByRole('dialog')) fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name }));
  fireEvent.pointerDown(document.body);
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  adapters = createWebAdapters();
  probe.mockReset();
  adapters.loadEngine = async () => ({ ...engine, languageProbeInput: probe,
    inspectMediaFile: async () => ({ hasAudio: true, hasVideo: true, firstAudioPtsSec: 0, durationSec: 6,
      target: engine.computeTargetDimensions({}), videoCodec: undefined, decoderCodec: undefined, hdr: false, estimatedFps: 30 }),
    probeWebCodecsSupport: async () => ({ avc: true, aac: true, opus: true }) });
  vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  render(<LanguageProvider initialPreference="en-US">
    <WebVideoTranslationWorkspace adapters={adapters} onJobCreated={vi.fn()} onBack={vi.fn()} />
  </LanguageProvider>);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  adapters.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['Simplified Chinese', 'Traditional Chinese', 'English', 'Japanese'])(
  'requires confirmation before submitting %s to itself', async language => {
    select('Target language', language);
    select('Source language', language);
    const settings = screen.getByRole('button', { name: 'Translation settings' });
    expect(settings).toHaveTextContent('Single language');
    fireEvent.click(settings);
    const bilingual = screen.getByRole('switch', { name: 'Bilingual subtitles' });
    expect(bilingual).toBeDisabled();
    expect(bilingual).not.toBeChecked();
    fireEvent.pointerDown(document.body);
    await act(async () => { choose(); });
    expect(screen.queryByRole('alert')).toBeNull();
    start();
    expect(screen.getByRole('alert')).toHaveTextContent('Source and target languages are the same');
    expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Continue anyway'));
    expect(TranslationSession.prototype.start).toHaveBeenCalledWith(file, expect.any(Function), { confirmSameLanguage: true });
  });

it('opens the target picker and allows explicit Chinese script conversions in either direction', () => {
  select('Target language', 'Simplified Chinese');
  select('Source language', 'Simplified Chinese');
  fireEvent.click(screen.getByText('Try a 10-second sample'));
  expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Change target language'));
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Target language' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('searchbox')).toHaveFocus();
  fireEvent.click(screen.getByRole('option', { name: 'Traditional Chinese' }));
  expect(screen.queryByRole('alert')).toBeNull();
  select('Source language', 'Traditional Chinese');
  select('Target language', 'Simplified Chinese');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByText('Try a 10-second sample'));
  expect(TranslationSession.prototype.start).toHaveBeenCalledTimes(1);
});

it('checks recognizable monolingual SRT text locally before starting', async () => {
  select('Target language', 'Simplified Chinese');
  const file = new NativeFile(['1\n00:00:00,000 --> 00:00:01,000\n你好世界'], 'clip.srt');
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
  expect(screen.queryByRole('alert')).toBeNull();
  start();
  expect(await screen.findByText('Continue anyway')).toBeVisible();
  expect(probe).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('uses a completed probe synchronously, only on submit, and reuses it when the target changes', async () => {
  select('Target language', 'Simplified Chinese');
  probe.mockResolvedValue('zh');
  await act(async () => { choose(); });
  expect(screen.queryByRole('alert')).toBeNull();
  start();
  expect(screen.getByRole('alert')).toHaveTextContent('Detected Chinese');
  expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
  select('Target language', 'Traditional Chinese');
  expect(screen.queryByRole('alert')).toBeNull();
  start();
  expect(screen.getByRole('alert')).toHaveTextContent('Detected Chinese');
  select('Target language', 'English');
  expect(screen.queryByRole('alert')).toBeNull();
  start();
  expect(TranslationSession.prototype.start).toHaveBeenCalledWith(file, expect.any(Function));
  expect(probe).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it('starts the English sample without a same-language warning even with an explicit English source', () => {
  select('Source language', 'English');
  fireEvent.click(screen.getByText('Try a 10-second sample'));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(TranslationSession.prototype.start).toHaveBeenCalledWith(undefined, expect.any(Function));
});

it('keeps English and requires confirmation for a dropped English video with the sample filename', async () => {
  probe.mockResolvedValue('en');
  const local = new File(['local'], 'sample-10s.mp4');
  await act(async () => {
    fireEvent.drop(screen.getByLabelText('Choose local file'), { dataTransfer: { files: [local] } });
  });
  start();
  expect(screen.getByRole('alert')).toHaveTextContent('Detected English');
  expect(screen.getByRole('button', { name: 'Translation settings' })).toHaveTextContent('Auto-detect → English');
  expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
});

it('waits for a pending English match and passes explicit approval to the session', async () => {
  let resolve!: (language: string) => void;
  probe.mockReturnValue(new Promise<string>(done => { resolve = done; }));
  await act(async () => { choose(); });
  start();
  expect(screen.getByText('Checking...')).toBeDisabled();
  await act(async () => { resolve('en'); });
  fireEvent.click(await screen.findByText('Continue anyway'));
  expect(TranslationSession.prototype.start).toHaveBeenCalledWith(file, expect.any(Function), { confirmSameLanguage: true });
});

it('aborts after 1500 ms and ignores late replies', async () => {
  vi.useFakeTimers();
  let resolve!: (language: string) => void;
  probe.mockReturnValue(new Promise<string>(done => { resolve = done; }));
  await act(async () => { choose(); });
  start();
  act(() => { vi.advanceTimersByTime(1499); });
  expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1); });
  expect(probe.mock.calls[0]?.[1].aborted).toBe(true);
  expect(TranslationSession.prototype.start).toHaveBeenCalledWith(file, expect.any(Function));
  await act(async () => { resolve('en'); });
  expect(TranslationSession.prototype.start).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each(['remove', 'source', 'leave'])('cancels a pending click on %s', async reason => {
  let resolve!: (language: string) => void;
  probe.mockReturnValue(new Promise<string>(done => { resolve = done; }));
  await act(async () => { choose(); });
  start();
  if (reason === 'remove') fireEvent.click(screen.getByLabelText('Remove file'));
  if (reason === 'source') select('Source language', 'English');
  if (reason === 'leave') cleanup();
  expect(probe.mock.calls[0]?.[1].aborted).toBe(true);
  await act(async () => { resolve('en'); });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
});

it.each([401, 429, 500, 200])('falls through without approval on an unavailable probe (%s)', async status => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ csrfToken: 'test' }))
    .mockResolvedValueOnce(Response.json({ language: '' }, { status }));
  probe.mockResolvedValue(new Blob(['audio']));
  await act(async () => { choose(); });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
  start();
  expect(TranslationSession.prototype.start).toHaveBeenCalledWith(file, expect.any(Function));
});
