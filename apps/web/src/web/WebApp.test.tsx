import { StrictMode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppCapabilitiesContext } from '../app/app-capabilities.js';
import CreatorToolShell from '../features/dashboard/CreatorToolShell.js';
import { languagePreferenceStorageKey } from '../i18n/language.js';
import { createWebAdapters, finishAuthPopup, type WebAdapters } from './adapters/web-adapters.js';
import { webCapabilities } from './capabilities.js';
import { WebApp } from './WebApp.js';
import { TranslationSession } from './workspaces/translation-session.js';

let adapters: WebAdapters | undefined;
function renderApp() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/api/v1/me'
    ? new Response(null, { status: 401 }) : Response.json({ models: [] })));
  adapters = createWebAdapters();
  render(<StrictMode><WebApp adapters={adapters} /></StrictMode>);
  return adapters;
}
afterEach(() => {
  adapters?.dispose();
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('switches display language from the dashboard and account without stale link overrides', async () => {
  const previous = document.documentElement.dataset.surface;
  document.documentElement.dataset.surface = 'web';
  try {
    window.history.replaceState(null, '', '/app?lang=zh&ref=home#/workbench?tool=video-translation&lang=zh');
    renderApp();
    const header = within(document.querySelector<HTMLElement>('.web-home-heading')!);
    expect(header.queryByRole('button', { name: '简体中文' })).toBeNull();
    expect(header.queryByRole('button', { name: 'English' })).toBeNull();
    expect(header.queryByRole('button', { name: /Stone|暖陶石/ })).toBeNull();
    const sidebar = within(document.querySelector<HTMLElement>('.opencreator-sidebar-pane')!);
    expect(sidebar.getByRole('button', { name: '简体中文', pressed: true })).toBeVisible();
    expect(screen.getByRole('tab', { name: '视频翻译' })).toBeVisible();
    fireEvent.click(sidebar.getByRole('button', { name: 'English', pressed: false }));
    expect(sidebar.getByRole('button', { name: 'English', pressed: true })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Video Translation' })).toBeVisible();
    expect(localStorage.getItem(languagePreferenceStorageKey)).toBe('en-US');
    expect(document.cookie).toContain('opencreator_language=en');
    expect(location.search).toBe('?ref=home');
    expect(location.hash).toBe('#/workbench?tool=video-translation');

    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(await screen.findByRole('heading', { name: 'Account' })).toBeVisible();
    fireEvent.click(sidebar.getByRole('button', { name: '简体中文', pressed: false }));
    expect(screen.getByRole('heading', { name: '个人中心' })).toBeVisible();
    expect(sidebar.getByRole('button', { name: '简体中文', pressed: true })).toBeVisible();
    expect(localStorage.getItem(languagePreferenceStorageKey)).toBe('zh-CN');
    expect(document.cookie).toContain('opencreator_language=zh');
    expect(location.hash).toBe('#/account');
  } finally {
    document.cookie = 'opencreator_language=; Max-Age=0; Path=/';
    if (previous === undefined) delete document.documentElement.dataset.surface;
    else document.documentElement.dataset.surface = previous;
  }
});

it('notifies the opener and closes the redirected login popup before mounting', async () => {
  window.history.replaceState(null, '', '/app?auth_popup=1#/workbench?tool=video-translation');
  const postMessage = vi.fn();
  const close = vi.fn();
  const channel = vi.fn(() => ({ postMessage, close }));
  vi.stubGlobal('BroadcastChannel', channel);
  const closeWindow = vi.spyOn(window, 'close').mockImplementation(vi.fn());
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await import('./main.js');
  expect(channel).toHaveBeenCalledWith('opencreator-auth');
  expect(postMessage).toHaveBeenCalledWith({ type: 'auth-complete' });
  expect(close).toHaveBeenCalledOnce();
  expect(closeWindow).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '/app#/account?auth_popup=1');
  expect(finishAuthPopup()).toBe(false);
});

it('keeps disabled tools out of stored modes, deep links, tabs and navigation', async () => {
  window.history.replaceState(null, '', '/app#/workbench?tool=video-download');
  sessionStorage.setItem('opencreator.dashboard-generation-mode', 'download');
  renderApp();
  expect(screen.getByText('选择文件')).toBeVisible();
  expect(screen.queryByText('视频下载')).toBeNull();
  expect(screen.queryByText('视频切片')).toBeNull();
  expect(screen.queryByText('定时任务')).toBeNull();
  fireEvent.mouseEnter(screen.getByRole('button', { name: '视频' }));
  const menu = within(await screen.findByRole('menu', { name: '视频' }));
  expect(menu.queryByText('处理')).toBeNull();
  expect(menu.queryByText('视频下载')).toBeNull();
  fireEvent.click(menu.getByRole('menuitem', { name: '视频翻译' }));
  expect(await screen.findByText('选择文件')).toBeVisible();
  expect(location.hash).toBe('#/workbench?tool=video-translation');
  expect(screen.queryByRole('tab', { name: /视频切片|视频转录|视频下载/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '生成记录' }));
  expect(await screen.findByText('生成历史')).toBeVisible();
});

it.each([
  ['en-US', 'Generation history', 'Generation type', ['All', 'Image', 'Video', 'Text', 'Audio']],
  ['zh-CN', '生成记录', '生成类型', ['全部', '图像', '视频', '文案', '音频']]
] as const)('localizes generation history filters at the browser shortcut in %s', (language, title, group, labels) => {
  window.history.replaceState(null, '', '/app#/history');
  localStorage.setItem(languagePreferenceStorageKey, language);
  renderApp();
  expect(screen.getByRole('tab', { name: title, selected: true })).toBeVisible();
  const filters = within(screen.getByRole('group', { name: group })).getAllByRole('button');
  expect(filters.map(button => button.textContent)).toEqual(labels);
  fireEvent.click(filters[2]!);
  expect(filters[2]).toHaveAttribute('aria-pressed', 'true');
});

it('starts the free sample once from the specimen rail', async () => {
  window.history.replaceState(null, '', '/app');
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  renderApp();
  expect(screen.getByRole('tab', { name: '视频翻译' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('button', { name: '体验 10 秒示例' }));
  expect(start).toHaveBeenCalledOnce();
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).not.toContain('/api/v1/models/catalog?sizeLabels=1');
  expect(start).toHaveBeenCalledWith(undefined, expect.any(Function), { sampleLocale: 'zh-CN', sampleDubbing: true });
  expect(screen.getByText('选择文件')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '工作台' }));
  await vi.waitFor(() => expect(location.hash).toBe('#/dashboard'));
  expect(screen.getByRole('tab', { name: '图像生成' })).toBeVisible();
  expect(screen.getByRole('tab', { name: '视频翻译' })).toHaveAttribute('aria-selected', 'true');
});

it.each([
  ['zh-CN', '视频翻译', '选择文件', '图像生成', '视频生成'],
  ['en-US', 'Video Translation', 'Choose file', 'Image Generation', 'Video Generation']
] as const)('defaults to translation and opens the %s generation forms', async (language, translation, choose, image, video) => {
  window.history.replaceState(null, '', '/app#/dashboard');
  localStorage.setItem(languagePreferenceStorageKey, language);
  renderApp();
  expect(screen.getByRole('tab', { name: translation })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText(choose)).toBeVisible();
  expect(document.querySelectorAll('select')).toHaveLength(0);
  expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
  expect(location.hash).toBe('#/dashboard');
  fireEvent.click(screen.getByRole('tab', { name: image }));
  await vi.waitFor(() => expect(document.querySelector('.image-generation-composer textarea')).toBeVisible());
  expect(screen.queryByText(/Local image service|本地生图服务/)).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: video }));
  await vi.waitFor(() => expect(document.querySelector('.video-generation-composer textarea')).toBeVisible());
  expect(screen.queryByText(/Local video service|本地视频服务/)).toBeNull();
  expect(document.querySelector('select, a[href^="#/settings"]')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: translation }));
  expect(screen.getByText(choose)).toBeVisible();
});

it('keeps image links in the browser workspace', async () => {
  window.history.replaceState(null, '', '/app#/workbench?tool=image-generation');
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  renderApp();
  await vi.waitFor(() => expect(document.querySelector('.image-generation-composer textarea')).toBeVisible());
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/v1/site-events')).toEqual([
    ['/api/v1/site-events', expect.objectContaining({ credentials: 'omit',
      body: JSON.stringify({ event: 'web_workspace_open', page: '/app', target: 'image' }) })]
  ]);
});

it.each(['/app', '/app#/dashboard'])('tracks each real workspace switch once at %s', async path => {
  window.history.replaceState(null, '', path);
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  renderApp();
  for (const name of ['Image Generation', 'Image Generation', 'Video Generation', 'Video Translation']) {
    fireEvent.click(screen.getByRole('tab', { name }));
  }
  const opens = vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/v1/site-events');
  expect(opens.map(([, init]) => JSON.parse(String(init?.body)).target)).toEqual(['translation', 'image', 'video', 'translation']);
});

it('does not report the last video tab while returning from history to the default composer', async () => {
  window.history.replaceState(null, '', '/app');
  localStorage.setItem(languagePreferenceStorageKey, 'zh-CN');
  renderApp();
  fireEvent.click(screen.getByRole('tab', { name: '视频生成' }));
  fireEvent.click(screen.getByRole('button', { name: '生成记录' }));
  await screen.findByRole('tab', { name: '生成记录' });
  fireEvent.click(screen.getByRole('button', { name: '工作台' }));
  await screen.findByRole('tab', { name: '视频翻译', selected: true });
  const opens = vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/v1/site-events');
  expect(opens.map(([, init]) => JSON.parse(String(init?.body)).target)).toEqual(['translation', 'video', 'translation']);
});

it.each([
  ['vendor/VEO-3.1-FAST', 'Veo'],
  ['grok-imagine-video', 'Grok'],
  ['gemini-omni-flash-1.1', 'Omni'],
  ['cheapest', 'Lowest price'],
  ['text', 'Gateway default']
] as const)('defaults Web video to the ready reference model or catalog default %s', async (id, name) => {
  window.history.replaceState(null, '', '/app#/workbench?tool=video-generation');
  const model = (id: string, name: string, rate: number, reference = true) => ({
    id, name, modality: 'video', capabilities: ['generate'], sizes: ['720p@16:9'], durations: [5],
    videoOptions: { maxImages: reference ? 1 : 0 }, price: { videoUnitsPerSecond: { '720p': rate } }
  });
  const options = [model('vendor/VEO-3.1-FAST', 'Veo', 10), model('grok-imagine-video', 'Grok', 7),
    model('gemini-omni-flash-1.1', 'Omni', 6), model('cheapest', 'Lowest price', 3)];
  const models = [model('doubao-seedance-2.5', 'Seedance 2.5', 20, id !== 'text'),
    model('text', 'Gateway default', 1, false), ...options.map((option, index) => ({
      ...option, status: id === 'text' || index < options.findIndex(item => item.id === id) ? 'temporarily_unavailable' : 'ready'
    }))];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/api/v1/me'
    ? new Response(null, { status: 401 }) : Response.json({ models, defaults: { video: 'text' } })));
  adapters = createWebAdapters();
  render(<WebApp adapters={adapters} />);
  await vi.waitFor(() => expect(document.querySelector('.official-model-control input')).toHaveValue(name));
  if (id !== 'text') expect(document.querySelector('.video-generation-reference input')).toBeEnabled();
});

it.each([['Video', 'Image to Video', 'Image to video'], ['Image', 'Image to Image', 'Image to image']] as const)(
  'requires a reference only for the Web %s image-based shortcut', async (menu, item, heading) => {
    window.history.replaceState(null, '', '/app');
    localStorage.setItem(languagePreferenceStorageKey, 'en-US');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/api/v1/me'
      ? new Response(null, { status: 401 }) : Response.json({ models: [
        { id: 'video', modality: 'video', capabilities: ['image_to_video'], sizes: ['720p@16:9'], durations: [5] },
        { id: 'image', modality: 'image', capabilities: ['edit'] }
      ] })));
    adapters = createWebAdapters();
    render(<WebApp adapters={adapters} />);
    fireEvent.mouseEnter(screen.getByRole('button', { name: menu }));
    fireEvent.click(await screen.findByRole('menuitem', { name: item }));
    expect(await screen.findByText(heading)).toBeVisible();
    expect(await screen.findByText('Required')).toBeVisible();
  });

it('passes Web sidebar voiceover and subtitle modes to translation', async () => {
  window.history.replaceState(null, '', '/app');
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  renderApp();
  for (const [name, mode] of [['Voiceover', 'AI dubbing'], ['Subtitle Translation', 'Subtitles only']]) {
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Video' }));
    fireEvent.click(await screen.findByRole('menuitem', { name }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Translation settings' })).toHaveTextContent(mode!));
    expect(document.querySelector('.wt-voice-grid')).toBeNull();
  }
});

it.each([['zh-CN', '360.8 积分'], ['en-US', '360.8 credits']] as const)('rounds the live video quote up in %s', async (language, text) => {
  window.history.replaceState(null, '', '/app#/workbench?tool=video-generation');
  localStorage.setItem(languagePreferenceStorageKey, language);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/me') return Response.json({ account: { id: 'owner' } });
    return Response.json({ models: [{ id: 'movie', modality: 'video', name: 'Movie', capabilities: ['generate'],
      sizes: ['720p@16:9'], durations: [5] }] });
  }));
  adapters = createWebAdapters();
  vi.spyOn(adapters.creator, 'videoQuote').mockResolvedValue(360.714285);
  render(<WebApp adapters={adapters} />);
  await vi.waitFor(() => expect(document.querySelector('.video-generation-submit-row small')?.textContent).toBe(text));
});

it('allows signed-out visitors to select public image and video models without local providers', async () => {
  window.history.replaceState(null, '', '/app#/dashboard');
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/me') return new Response(null, { status: 401 });
    if (url === '/api/v1/models/catalog?sizeLabels=1') return Response.json({
      models: ['image', 'video'].flatMap(modality => [1, 2].map(n => ({
        modality, id: `${modality}-${n}`, name: `Test ${modality} ${n}`, capabilities: ['generate', 'edit'],
        sizes: ['1280x720'], durations: [5]
      })))
    });
    return Response.json({});
  }));
  adapters = createWebAdapters();
  render(<WebApp adapters={adapters} />);
  for (const type of ['Image', 'Video']) {
    fireEvent.click(screen.getByRole('tab', { name: `${type} Generation` }));
    const name = `Test ${type.toLowerCase()} 1`;
    const trigger = await screen.findByDisplayValue(name);
    expect(trigger).toBeEnabled();
    fireEvent.click(trigger);
    const next = `Test ${type.toLowerCase()} 2`;
    fireEvent.click(await screen.findByRole('option', { name: next }));
    expect(trigger).toHaveValue(next);
    expect(screen.queryByText(/local (video|image) service/i)).toBeNull();
    fireEvent.keyDown(trigger, { key: 'Escape' });
  }
  const events = vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/v1/site-events');
  expect(events.map(([, init]) => [init?.credentials, JSON.parse(String(init?.body)).target]))
    .toEqual([['omit', 'translation'], ['omit', 'image'], ['omit', 'video']]);
  fireEvent.click(screen.getByRole('tab', { name: 'Image Generation' }));
  expect(await screen.findByDisplayValue('Test image 2')).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Video Generation' }));
  expect(await screen.findByDisplayValue('Test video 2')).toBeVisible();
});

it.each(['settings', 'settings?tab=ai-services', 'settings?tab=account', 'settings?tab=subscription', 'settings/about'])(
  'redirects legacy #/%s links to the dashboard without settings and falls back to English',
  async path => {
    localStorage.setItem(languagePreferenceStorageKey, 'ja-JP');
    window.history.replaceState(null, '', `/app#/${path}`);
    renderApp();
    await vi.waitFor(() => expect(location.hash).toBe('#/dashboard'));
    expect(screen.getByRole('tab', { name: 'Video Translation', selected: true })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(document.querySelector('a[href^="#/settings"]')).toBeNull();
  }
);

it('keeps the personal center accessible without settings actions', async () => {
  localStorage.setItem(languagePreferenceStorageKey, 'zh-CN');
  window.history.replaceState(null, '', '/app#/dashboard');
  renderApp();
  fireEvent.click(screen.getByRole('button', { name: '个人中心' }));
  expect(await screen.findByRole('heading', { name: '个人中心' })).toBeVisible();
  expect(location.hash).toBe('#/account');
  expect(screen.queryByRole('button', { name: /设置/ })).toBeNull();
  expect(document.querySelector('a[href^="#/settings"]')).toBeNull();
});

it('keeps history in the header and free sample actions outside the Web composer', async () => {
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  window.history.replaceState(null, '', '/app#/dashboard');
  renderApp();
  const card = document.querySelector('.web-home-composer')!;
  expect(document.querySelector('.web-home-heading')).toContainElement(screen.getByRole('button', { name: 'History' }));
  const composer = card.querySelector('.creator-tool-embedded .image-generation-composer')!;
  expect(card.querySelector('.web-home-toolbar')).toContainElement(screen.getByRole('tab', { name: 'Video Translation' }));
  expect(document.querySelector('.web-specimen')).toContainElement(screen.getByText('Try 10-second sample'));
  expect(composer).not.toHaveTextContent('Free, no sign-in');
  const bar = composer.querySelector('.image-generation-action-bar')!;
  const settings = screen.getByRole('button', { name: 'Translation settings' });
  expect(bar).toContainElement(settings);
  expect(settings).toHaveTextContent('Auto-detect to EnglishBilingual, aboveSubtitles onlyFull length');
  expect(bar.querySelectorAll('.image-generation-settings-trigger')).toHaveLength(1);
  expect(bar.querySelector('[role=combobox]')).toBeNull();
  expect(bar.querySelector('.wt-choose')).toBeEnabled();
  expect(bar).not.toHaveTextContent('0 credits');
  expect(composer.querySelector('select, input[type=url]')).toBeNull();
  fireEvent.click(settings);
  const panel = screen.getByRole('dialog', { name: 'Translation settings' });
  expect(panel.parentElement).toBe(document.body);
  expect(panel).toHaveStyle({ width: '480px' });
  fireEvent.click(screen.getByRole('switch', { name: 'AI dubbing' }));
  expect(panel).toContainElement(screen.getByLabelText('Speech model'));
  expect(card.querySelector('.wt-voice-grid')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'History' }));
  expect(await screen.findByRole('tab', { name: 'Generation history' })).toBeVisible();
});

it('keeps refresh, purchases and all help links accessible in the two account panels', async () => {
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  window.history.replaceState(null, '', '/app#/account');
  let requests = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/me')) return Response.json({ account: { id: 'user', email: 'local@example.invalid' } });
    if (url.endsWith('/summary')) return Response.json({ balance: { availableUnits: String(++requests * 1000000), reservedUnits: '0' } });
    return Response.json({ models: [] });
  }));
  adapters = createWebAdapters();
  render(<WebApp adapters={adapters} />);
  const refresh = await screen.findByRole('button', { name: 'Refresh credits' });
  await vi.waitFor(() => expect(refresh).toBeEnabled());
  const count = requests;
  fireEvent.click(refresh);
  await vi.waitFor(() => expect(requests).toBeGreaterThan(count));
  const balance = refresh.closest('.account-credits__balance');
  expect(balance).toContainElement(screen.getByText('Buy credits'));
  const links = screen.getByRole('navigation', { name: 'Account and help' });
  expect(links.parentElement).toBe(balance?.parentElement);
  expect(within(links).getAllByRole('button')).toHaveLength(3);
  expect(within(links).getByRole('link')).toHaveTextContent('Report an issue');
});

it('forbids the collaboration panel even when a result explicitly requests it', () => {
  const { container } = render(<AppCapabilitiesContext.Provider value={webCapabilities}>
    <CreatorToolShell title="Video" subtitle="Preview" context="Video" placeholder="Ask" showAgentPanel
      onBack={vi.fn()} suggestions={['Ask agent']} currentIssue="Failed">
      <p>Result</p>
    </CreatorToolShell>
  </AppCapabilitiesContext.Provider>);
  expect(screen.getByText('Result')).toBeVisible();
  expect(screen.getByText('Failed')).toBeVisible();
  expect(container.querySelector('.creator-workspace-layout')).toBeNull();
  expect(screen.queryByText('Ask agent')).toBeNull();
});

it('links the Web OpenCreator wordmark to the localized homepage in a new tab across sidebar, collapsed, and mobile views', () => {
  window.history.replaceState(null, '', '/app#/dashboard');
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  renderApp();

  const enLabel = 'Open OpenCreator homepage in a new tab';
  const zhLabel = '在新标签页打开 OpenCreator 官网首页';
  const sidebarLink = document.querySelector<HTMLAnchorElement>('.opencreator-sidebar .sidebar-logo-lockup a.web-brand-home-link')!;
  const staticWord = document.querySelector<HTMLElement>('.opencreator-sidebar .sidebar-logo-lockup > span.sidebar-logo-word')!;
  const mobileLink = document.querySelector<HTMLAnchorElement>('.mobile-navigation-toolbar a.web-mobile-brand-link')!;
  expect(sidebarLink).toHaveTextContent('OpenCreator');
  expect(staticWord.hidden).toBe(true);
  expect(staticWord).toHaveAttribute('aria-hidden', 'true');

  for (const link of [sidebarLink, mobileLink]) {
    expect(link).toHaveAttribute('href', '/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('title', enLabel);
    expect(link).toHaveAttribute('aria-label', enLabel);
  }
  expect(mobileLink).toHaveTextContent('OpenCreator');

  const sidebar = within(document.querySelector<HTMLElement>('.opencreator-sidebar-pane')!);
  fireEvent.click(sidebar.getByRole('button', { name: '简体中文', pressed: false }));
  for (const link of [sidebarLink, mobileLink]) {
    expect(link).toHaveAttribute('href', '/zh/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('title', zhLabel);
    expect(link).toHaveAttribute('aria-label', zhLabel);
  }

  fireEvent.click(sidebar.getByRole('button', { name: 'English', pressed: false }));
  for (const link of [sidebarLink, mobileLink]) {
    expect(link).toHaveAttribute('href', '/');
    expect(link).toHaveAttribute('title', enLabel);
    expect(link).toHaveAttribute('aria-label', enLabel);
  }

  fireEvent.click(sidebar.getByRole('button', { name: 'Collapse sidebar' }));
  const collapsedLink = document.querySelector<HTMLAnchorElement>('.opencreator-sidebar[data-collapsed="true"] .sidebar-brand a.web-brand-home-link--collapsed')!;
  expect(collapsedLink).toHaveAttribute('href', '/');
  expect(collapsedLink).toHaveAttribute('target', '_blank');
  expect(collapsedLink).toHaveAttribute('rel', 'noopener noreferrer');
  expect(collapsedLink).toHaveAttribute('title', enLabel);
  expect(collapsedLink).toHaveAttribute('aria-label', enLabel);
  const expandButton = sidebar.getByRole('button', { name: 'Expand sidebar' });
  expect(expandButton).toBeEnabled();
  fireEvent.click(expandButton);
  expect(document.querySelector<HTMLAnchorElement>('.opencreator-sidebar .sidebar-logo-lockup a.web-brand-home-link')).toHaveAttribute('href', '/');
});
