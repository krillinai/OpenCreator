import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

it('fetches the catalog lazily and keeps image and video composers interactive while loading', async () => {
  let resolveCatalog!: (value: Response) => void;
  const catalogPromise = new Promise<Response>(resolve => { resolveCatalog = resolve; });
  localStorage.setItem('opencreator.preferences.language', 'en-US');
  const fetchMock = vi.fn((url: string) => {
    if (url === '/api/v1/models/catalog?sizeLabels=1') return catalogPromise;
    if (url === '/api/v1/me') return Promise.resolve(new Response(null, { status: 401 }));
    return Promise.resolve(Response.json({}));
  });
  vi.stubGlobal('fetch', fetchMock);
  adapters = createWebAdapters();
  render(<StrictMode><WebApp adapters={adapters} /></StrictMode>);
  expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/v1/models/catalog?sizeLabels=1');

  fireEvent.click(screen.getByRole('tab', { name: 'Image Generation' }));
  expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/v1/models/catalog?sizeLabels=1');
  const imagePanel = document.querySelector<HTMLElement>('[data-tool="image"]')!;
  expect(imagePanel.querySelector('#image-prompt-input')).toBeVisible();
  expect(within(imagePanel).getByLabelText('Upload an image generation reference')).toBeInTheDocument();
  expect(within(imagePanel).getByRole('combobox', { name: 'Image model' })).toBeVisible();
  expect(within(imagePanel).getByRole('button', { name: 'Image settings' })).toBeVisible();
  expect(within(imagePanel).getByRole('button', { name: 'Generate' })).toBeEnabled();

  fireEvent.click(screen.getByRole('tab', { name: 'Video Generation' }));
  const videoPanel = document.querySelector<HTMLElement>('[data-tool="video"]')!;
  expect(videoPanel.querySelector('#video-prompt-input')).toBeVisible();
  expect(within(videoPanel).getByLabelText('Upload video reference image')).toBeInTheDocument();
  expect(within(videoPanel).getByRole('combobox', { name: 'Model' })).toBeVisible();
  expect(within(videoPanel).getByRole('button', { name: 'Video settings' })).toBeVisible();
  expect(within(videoPanel).getByRole('button', { name: 'Generate' })).toBeEnabled();

  resolveCatalog(Response.json({ models: [] }));
  await vi.waitFor(() => expect(within(videoPanel).getByRole('button', { name: 'Generate' })).toBeEnabled());
});

it.each(['signed_in', 'signed_out'] as const)('renders populated image and video composers when %s', async auth => {
  localStorage.setItem('opencreator.preferences.language', 'en-US');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/me') {
      return auth === 'signed_in'
        ? Response.json({ account: { id: 'u1', email: 'qa@example.invalid' } })
        : new Response(null, { status: 401 });
    }
    if (url === '/api/v1/models/catalog?sizeLabels=1') {
      return Response.json({
        models: [
          { id: 'img-1', name: 'Test Image Model', modality: 'image', capabilities: ['generate', 'edit'], status: 'ready' },
          { id: 'img-2', name: 'Test Image Model 2', modality: 'image', capabilities: ['generate', 'edit'], status: 'ready' },
          { id: 'vid-1', name: 'Test Video Model', modality: 'video', capabilities: ['generate'], status: 'ready',
            sizes: ['720p@16:9'], durations: [5], videoOptions: { maxImages: 1 } },
          { id: 'vid-2', name: 'Test Video Model 2', modality: 'video', capabilities: ['generate'], status: 'ready',
            sizes: ['720p@16:9'], durations: [5], videoOptions: { maxImages: 1 } }
        ]
      });
    }
    return Response.json({});
  }));
  adapters = createWebAdapters();
  render(<StrictMode><WebApp adapters={adapters} /></StrictMode>);

  fireEvent.click(screen.getByRole('tab', { name: 'Image Generation' }));
  const imagePanel = document.querySelector<HTMLElement>('[data-tool="image"]')!;
  await vi.waitFor(() => expect(within(imagePanel).getByRole('combobox', { name: 'Image model' })).toHaveValue('Test Image Model'));
  expect(imagePanel.querySelector('#image-prompt-input')).toBeVisible();
  expect(within(imagePanel).getByRole('button', { name: 'Image settings' })).toBeVisible();
  expect(within(imagePanel).getByRole('button', { name: 'Generate' })).toBeEnabled();
  expect(screen.queryByText(/Local image service|本地生图服务/)).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'Video Generation' }));
  const videoPanel = document.querySelector<HTMLElement>('[data-tool="video"]')!;
  await vi.waitFor(() => expect(within(videoPanel).getByRole('combobox', { name: 'Model' })).toHaveValue('Test Video Model'));
  expect(videoPanel.querySelector('#video-prompt-input')).toBeVisible();
  expect(within(videoPanel).getByRole('button', { name: 'Video settings' })).toBeVisible();
  expect(within(videoPanel).getByRole('button', { name: 'Generate' })).toBeEnabled();
  expect(screen.queryByText(/Local video service|本地视频服务/)).toBeNull();
});

it.each([
  ['Image', 'image', '#image-prompt-input'],
  ['Video', 'video', '#video-prompt-input']
] as const)('loads the %s sample prompt from both quick start and sample card', (type, key, selector) => {
  mount();
  const quick = within(screen.getByRole('region', { name: `Quick start: ${type} Generation` }));
  fireEvent.click(quick.getByRole('button', { name: 'Load prompt' }));
  expect(screen.getByRole('tab', { name: `${type} Generation`, selected: true })).toBeVisible();
  const panel = document.querySelector<HTMLElement>(`[data-tool="${key}"]`)!;
  const field = panel.querySelector<HTMLTextAreaElement>(selector)!;
  const loaded = field.value;
  expect(loaded.length).toBeGreaterThan(20);

  fireEvent.change(field, { target: { value: '' } });
  expect(field).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Load sample prompt' }));
  expect(panel.querySelector<HTMLTextAreaElement>(selector)).toHaveValue(loaded);
});

it('guards WebDashboardHome.css against studio width collapse and grid row mismatch', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/web/styles/WebDashboardHome.css'), 'utf8');
  expect(css).toMatch(/& > :is\(\.image-generation-studio, \.video-generation-studio\)\s*\{[^}]*width:\s*100%;[^}]*margin:\s*0;/s);
  expect(css).toMatch(/:is\(\.image-generation-editor, \.video-generation-editor\):not\(\.wt-upload\)\s*\{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)\s*auto;/s);
  expect(css).toMatch(/\.video-generation-editor:has\(\.official-video-references\)\s*\{[^}]*grid-template-rows:\s*auto\s*minmax\(0,\s*1fr\)\s*auto;/s);
});
