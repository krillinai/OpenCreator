import { File as NativeFile } from 'node:buffer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { createWebAdapters } from '../adapters/web-adapters.js';
import WebVideoTranslationWorkspace from './WebVideoTranslationWorkspace.js';
import { TranslationSession } from './translation-session.js';

let adapters: ReturnType<typeof createWebAdapters>;
const select = (label: string, name: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name }));
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  adapters = createWebAdapters();
  vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  render(<LanguageProvider initialPreference="en-US">
    <WebVideoTranslationWorkspace adapters={adapters} onJobCreated={vi.fn()} onBack={vi.fn()} />
  </LanguageProvider>);
});

afterEach(() => {
  cleanup();
  adapters.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['Simplified Chinese', 'Traditional Chinese', 'English', 'Japanese'])(
  'requires confirmation before submitting %s to itself', language => {
    select('Target language', language);
    select('Source language', language);
    expect(screen.getByRole('alert')).toHaveTextContent('Source and target languages are the same');
    const file = new File(['video'], 'clip.mp4');
    fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
    fireEvent.click(screen.getByText('Start translation'));
    expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Continue anyway'));
    expect(TranslationSession.prototype.start).toHaveBeenCalledWith(file, expect.any(Function));
  });

it('opens the target picker and allows explicit Chinese script conversions in either direction', () => {
  select('Source language', 'Simplified Chinese');
  fireEvent.click(screen.getByText('Try a 10-second sample'));
  expect(TranslationSession.prototype.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Change target language'));
  fireEvent.click(screen.getByRole('option', { name: 'Traditional Chinese' }));
  expect(screen.queryByRole('alert')).toBeNull();
  select('Source language', 'Traditional Chinese');
  select('Target language', 'Simplified Chinese');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByText('Try a 10-second sample'));
  expect(TranslationSession.prototype.start).toHaveBeenCalledTimes(1);
});

it('checks recognizable monolingual SRT text locally before starting', async () => {
  const file = new NativeFile(['1\n00:00:00,000 --> 00:00:01,000\n你好世界'], 'clip.srt');
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [file] } });
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByText('Start translation'));
  expect(screen.getByText('Continue anyway')).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});
