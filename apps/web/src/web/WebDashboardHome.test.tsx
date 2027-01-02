import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from './adapters/web-adapters.js';
import { WebApp } from './WebApp.js';
import { initializeWebTheme, readWebTheme } from './web-theme.js';
import * as handoff from './workspaces/web-handoff-consumer.js';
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
  window.history.replaceState(null, '', '/');
  delete document.documentElement.dataset.surface;
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('pairs each tool with a still and keeps both quick starts available without autoplay', () => {
  const { container } = mount();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('OpenCreator Web Studio');
  expect(screen.getAllByRole('tab').map(n => n.textContent)).toEqual(['Video Translation', 'Image Generation', 'Video Generation']);
  const rail = within(screen.getByRole('complementary', { name: 'Sample' }));
  expect(rail.getByRole('img')).toHaveAttribute('src', expect.stringContaining('orbital-dawn-poster.webp'));
  expect(rail.getByText('From orbit, there are no borders—only one ribbon of golden light.')).toBeVisible();
  expect(rail.getByText('Orbital Dawn')).toBeVisible();
  expect(rail.getByText('10s · 19 languages · Orion voice')).toBeVisible();
  expect(rail.queryByText(/10\.027/)).toBeNull();
  expect(rail.getByText('0 credits · Free')).toBeVisible();
  expect(rail.queryByText('Free, no sign-in')).toBeNull();
  expect(rail.getAllByRole('button')).toHaveLength(1);
  const quick = screen.getAllByRole('button', { name: 'Load prompt' });
  expect(quick).toHaveLength(2);
  expect(within(screen.getByRole('region', { name: 'Quick start: Image Generation' })).getByRole('img'))
    .toHaveAttribute('src', expect.stringContaining('web-card-image-v1.webp'));
  expect(within(screen.getByRole('region', { name: 'Quick start: Video Generation' })).getByRole('img'))
    .toHaveAttribute('src', expect.stringContaining('web-card-video-v1.webp'));
  fireEvent.click(quick[0]!);
  expect(screen.getByRole('tab', { name: 'Image Generation', selected: true })).toBeVisible();
  expect(rail.getByRole('img')).toHaveAttribute('src', expect.stringContaining('web-card-image-v1.webp'));
  fireEvent.click(quick[1]!);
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

function openDemo() {
  window.history.replaceState(null, '', '/app#/workbench?sample=orbital-dawn');
  document.documentElement.dataset.surface = 'web';
  initializeWebTheme();
  vi.spyOn(handoff, 'consumeHandoffIntent').mockReturnValueOnce({
    tool: 'video-translation', autoStart: true, sample: 'orbital-dawn'
  });
  vi.spyOn(TranslationSession.prototype, 'start').mockImplementation(function (this: TranslationSession) {
    this.isSample = true;
    this.render();
    return undefined;
  });
  const { container } = mount();
  return within(container.querySelector<HTMLElement>('.wt-heading')!);
}

it.each([false, true])('cold starts Orbital Dawn in dark mode on a light system (legacy light key: %s)', legacy => {
  localStorage.clear();
  if (legacy) localStorage.setItem('opencreator.preferences.colorMode', 'light');
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-color-scheme: light)', addEventListener: vi.fn(), removeEventListener: vi.fn()
  }));
  const studio = openDemo();
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(studio.getByRole('button', { name: 'Switch to Stone' })).toBeVisible();
  expect(localStorage.getItem('opencreator.web.colorMode')).toBeNull();
});

it('restores an explicit Stone choice on reload into Orbital Dawn and switches back from the studio', () => {
  document.documentElement.dataset.surface = 'web';
  initializeWebTheme();
  const home = mount();
  fireEvent.click(within(home.container.querySelector<HTMLElement>('.opencreator-sidebar-pane')!)
    .getByRole('button', { name: 'Switch to Stone' }));
  home.unmount();
  adapters.dispose();
  document.documentElement.dataset.theme = 'dark';
  const studio = openDemo();
  expect(document.documentElement.dataset.theme).toBe('light');
  fireEvent.click(studio.getByRole('button', { name: 'Switch to Obsidian' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(readWebTheme()).toBe('dark');
  expect(localStorage.getItem('opencreator.preferences.colorMode')).toBeNull();
});

it('switches themes from sidebar and studio without duplicating controls in the dashboard header', () => {
  document.documentElement.dataset.surface = 'web';
  expect(readWebTheme()).toBe('dark');
  expect(localStorage.getItem('opencreator.web.colorMode')).toBeNull();
  document.documentElement.dataset.theme = 'dark';
  const { container } = mount();
  const header = within(container.querySelector<HTMLElement>('.web-home-heading')!);
  expect(header.queryByRole('button', { name: 'Switch to Stone' })).toBeNull();
  const sidebar = within(container.querySelector<HTMLElement>('.opencreator-sidebar-pane')!);
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [new File(['data'], 'clip.srt')] } });
  fireEvent.click(sidebar.getByRole('button', { name: 'Switch to Stone' }));
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(localStorage.getItem('opencreator.web.colorMode')).toBe('light');
  expect(readWebTheme()).toBe('light');
  fireEvent.click(sidebar.getByRole('button', { name: 'Switch to Obsidian' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(localStorage.getItem('opencreator.web.colorMode')).toBe('dark');
  expect(screen.getByText('clip.srt')).toBeVisible();
});

it.each(['Image', 'Video'])('preserves the %s draft until replacing it is confirmed', type => {
  mount();
  const load = () => fireEvent.click(screen.getByRole('button', { name: 'Load sample prompt' }));
  const tab = screen.getByRole('tab', { name: `${type} Generation` });
  const quick = within(screen.getByRole('region', { name: `Quick start: ${type} Generation` }));
  fireEvent.click(quick.getByRole('button', { name: 'Load prompt' }));
  const field = document.querySelector('textarea')!;
  const prompt = field.value;
  expect(prompt).not.toBe('');
  fireEvent.change(field, { target: { value: 'my draft' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Video Translation' }));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(quick.getByRole('button', { name: 'Load prompt' }));
  expect(tab).toHaveAttribute('aria-selected', 'false');
  expect(confirm).toHaveBeenCalledOnce();
  expect(field).toHaveValue('my draft');
  confirm.mockReturnValue(true);
  fireEvent.click(quick.getByRole('button', { name: 'Load prompt' }));
  expect(tab).toHaveAttribute('aria-selected', 'true');
  expect(document.querySelector('textarea')).toHaveValue(prompt);
  load();
  expect(confirm).toHaveBeenCalledTimes(3);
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
