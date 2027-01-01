import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from './adapters/web-adapters.js';
import { WebApp } from './WebApp.js';
import { initialWebTheme } from './web-theme.js';
import { TranslationSession } from './workspaces/translation-session.js';

let adapters: ReturnType<typeof createWebAdapters>;
function mount() {
  localStorage.setItem('opencreator.preferences.language', 'en-US');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ models: [] })));
  adapters = createWebAdapters();
  return render(<StrictMode><WebApp adapters={adapters} /></StrictMode>);
}
afterEach(() => {
  cleanup();
  adapters.dispose();
  localStorage.clear();
  delete document.documentElement.dataset.surface;
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('pairs each tool with one still and two alternate tools without autoplay', () => {
  const { container } = mount();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('OpenCreator Web Studio');
  expect(screen.getAllByRole('tab').map(n => n.textContent)).toEqual(['Video Translation', 'Image Generation', 'Video Generation']);
  const rail = within(screen.getByRole('complementary', { name: 'Sample' }));
  expect(rail.getByRole('img')).toHaveAttribute('src', expect.stringContaining('web-card-translation-v1.webp'));
  expect(rail.getByText('You study for three hours.')).toBeVisible();
  expect(rail.getByText('Free, no sign-in')).toBeVisible();
  expect(rail.getAllByRole('button')).toHaveLength(3);
  fireEvent.click(rail.getByRole('button', { name: /^Image Generation/ }));
  expect(screen.getByRole('tab', { name: 'Image Generation', selected: true })).toBeVisible();
  expect(rail.getByRole('img')).toHaveAttribute('src', expect.stringContaining('web-card-image-v1.webp'));
  fireEvent.click(rail.getByRole('button', { name: /^Video Generation/ }));
  expect(rail.getByRole('img')).toHaveAttribute('src', expect.stringContaining('web-card-video-v1.webp'));
  expect(container.querySelector('video')).toBeNull();
  const download = screen.getByRole('link', { name: 'Download desktop app' });
  expect(download).toHaveAttribute('href', '/#download');
  download.addEventListener('click', e => e.preventDefault());
  fireEvent.click(download);
  expect(fetch).toHaveBeenCalledWith('/api/v1/site-events', expect.objectContaining({
    body: JSON.stringify({ event: 'cta_click', page: '/app', target: 'download' })
  }));
});

it('moves focus and the sample together when navigating the tools with a keyboard', () => {
  mount();
  for (const [key, name] of [['ArrowLeft', 'Video Generation'], ['Home', 'Video Translation'],
    ['ArrowRight', 'Image Generation'], ['End', 'Video Generation'], ['ArrowRight', 'Video Translation']] as const) {
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key });
    expect(screen.getByRole('tab', { selected: true, name })).toHaveFocus();
    const action = name === 'Video Translation' ? 'Try 10-second sample' : 'Load sample prompt';
    expect(screen.getByRole('button', { name: action })).toBeVisible();
  }
});

it('switches themes from either location, persists the choice and keeps the current draft', () => {
  document.documentElement.dataset.surface = 'web';
  expect(initialWebTheme()).toBe('light');
  expect(localStorage.getItem('opencreator.preferences.colorMode')).toBeNull();
  document.documentElement.dataset.theme = 'light';
  const { container } = mount();
  const header = within(container.querySelector<HTMLElement>('.web-home-heading')!);
  const sidebar = within(container.querySelector<HTMLElement>('.opencreator-sidebar-pane')!);
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [new File(['data'], 'clip.srt')] } });
  fireEvent.click(header.getByRole('button', { name: 'Switch to dark mode' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(localStorage.getItem('opencreator.preferences.colorMode')).toBe('dark');
  expect(initialWebTheme()).toBe('dark');
  fireEvent.click(sidebar.getByRole('button', { name: 'Switch to light mode' }));
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(localStorage.getItem('opencreator.preferences.colorMode')).toBe('light');
  expect(screen.getByText('clip.srt')).toBeVisible();
});

it.each(['Image', 'Video'])('preserves the %s draft until replacing it is confirmed', type => {
  mount();
  const load = () => fireEvent.click(screen.getByRole('button', { name: 'Load sample prompt' }));
  const tab = screen.getByRole('tab', { name: `${type} Generation` });
  fireEvent.click(tab);
  load();
  const field = document.querySelector('textarea')!;
  const prompt = field.value;
  expect(prompt).not.toBe('');
  fireEvent.change(field, { target: { value: 'my draft' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Video Translation' }));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(tab);
  load();
  expect(confirm).toHaveBeenCalledOnce();
  expect(field).toHaveValue('my draft');
  confirm.mockReturnValue(true);
  load();
  expect(document.querySelector('textarea')).toHaveValue(prompt);
});

it('does not start a sample over a local file', () => {
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  mount();
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [new File(['data'], 'local.srt')] } });
  const sample = screen.getByRole('button', { name: 'Try 10-second sample' });
  expect(sample).toBeDisabled();
  fireEvent.click(sample);
  expect(start).not.toHaveBeenCalled();
  expect(screen.getByText('local.srt')).toBeVisible();
});
