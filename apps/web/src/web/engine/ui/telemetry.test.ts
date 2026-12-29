import { afterEach, expect, it, vi } from 'vitest';
import { trackEvent, trackPageView } from './telemetry.js';

afterEach(() => vi.unstubAllGlobals());

it('sends a single page view and workspace exposures without cookies, file names or task ids', () => {
  const fetch = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal('fetch', fetch);
  trackPageView();
  trackPageView();
  for (const target of ['translation', 'image', 'video'] as const) trackEvent('private', 'web_workspace_open', target);
  expect(fetch).toHaveBeenCalledTimes(4);
  for (const [url, init] of fetch.mock.calls) {
    expect(url).toBe('/api/v1/site-events');
    expect(init).toMatchObject({ mode: 'same-origin', credentials: 'omit', method: 'POST', keepalive: true });
  }
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
    { page: '/app', event: 'page_view', target: '' },
    ...['translation', 'image', 'video'].map(target => ({ page: '/app', event: 'web_workspace_open', target }))
  ]);
});
