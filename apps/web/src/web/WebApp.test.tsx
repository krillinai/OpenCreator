import { StrictMode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppCapabilitiesContext } from '../app/app-capabilities.js';
import CreatorToolShell from '../features/dashboard/CreatorToolShell.js';
import { languagePreferenceStorageKey } from '../i18n/language.js';
import { createWebAdapters, finishAuthPopup, type WebAdapters } from './adapters/web-adapters.js';
import { webCapabilities } from './capabilities.js';
import { WebApp } from './WebApp.js';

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
  expect(screen.getByText('选择本地文件')).toBeVisible();
  expect(screen.queryByText('视频下载')).toBeNull();
  expect(screen.queryByText('视频切片')).toBeNull();
  expect(screen.queryByText('定时任务')).toBeNull();
  fireEvent.mouseEnter(screen.getByRole('button', { name: '视频' }));
  const menu = within(await screen.findByRole('menu', { name: '视频' }));
  expect(menu.queryByText('处理')).toBeNull();
  expect(menu.queryByText('视频下载')).toBeNull();
  fireEvent.click(menu.getByRole('menuitem', { name: '视频翻译' }));
  expect(await screen.findByText('选择本地文件')).toBeVisible();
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

it('keeps the translation shortcut on the dashboard and opens the dedicated tool from its card', async () => {
  window.history.replaceState(null, '', '/app');
  renderApp();
  expect(screen.getByRole('tab', { name: '视频翻译' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('button', { name: /^视频翻译/ }));
  await vi.waitFor(() => expect(location.hash).toBe('#/workbench?tool=video-translation'));
  expect(screen.getByText('选择本地文件')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '工作台' }));
  await vi.waitFor(() => expect(location.hash).toBe('#/dashboard'));
  expect(screen.getByRole('tab', { name: '图像生成' })).toBeVisible();
  expect(screen.getByRole('tab', { name: '视频翻译' })).toHaveAttribute('aria-selected', 'true');
});

it.each([
  ['zh-CN', '视频翻译', '选择本地文件', '图像生成', '图像生成网页版即将上线。', '视频生成', '视频生成网页版即将上线。'],
  ['en-US', 'Video Translation', 'Choose local file', 'Image Generation', 'Image generation is coming soon on Web.',
    'Video Generation', 'Video generation is coming soon on Web.']
] as const)('defaults to translation on the %s dashboard and labels upcoming tools', (language, translation, choose, image, imageCopy, video, videoCopy) => {
  window.history.replaceState(null, '', '/app#/dashboard');
  localStorage.setItem(languagePreferenceStorageKey, language);
  renderApp();
  expect(screen.getByRole('tab', { name: translation })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText(choose)).toBeVisible();
  expect(document.querySelectorAll('select')).toHaveLength(0);
  expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
  expect(location.hash).toBe('#/dashboard');
  fireEvent.click(screen.getByRole('tab', { name: image }));
  expect(screen.getByText(imageCopy)).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: video }));
  expect(screen.getByText(videoCopy)).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: translation }));
  expect(screen.getByText(choose)).toBeVisible();
});

it('keeps image job links in the browser workspace', () => {
  window.history.replaceState(null, '', '/app#/workbench?tool=image-generation&jobId=generated');
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  renderApp();
  expect(screen.getByText('Image generation is coming soon on Web.')).toBeVisible();
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/v1/site-events')).toEqual([
    ['/api/v1/site-events', expect.objectContaining({ credentials: 'omit',
      body: JSON.stringify({ event: 'web_workspace_open', page: '/app', target: 'image' }) })]
  ]);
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

it('groups the translation controls and history action in the Web composer', async () => {
  localStorage.setItem(languagePreferenceStorageKey, 'en-US');
  window.history.replaceState(null, '', '/app#/dashboard');
  renderApp();
  const card = document.querySelector('.dashboard-generation')!;
  expect(card.querySelector(':scope > .dashboard-generation-history-trigger')).toHaveTextContent('Generation history');
  expect(card.querySelector('.wt-language-grid')).toContainElement(screen.getByLabelText('Target language'));
  expect(within(card as HTMLElement).getByText('Output mode')).toBeVisible();
  fireEvent.click(screen.getByText('Bilingual subtitles + AI dubbing'));
  expect(card.querySelector('.wt-voice-grid')).toContainElement(screen.getByLabelText('Speech model'));
  fireEvent.click(screen.getByRole('button', { name: 'Generation history' }));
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
