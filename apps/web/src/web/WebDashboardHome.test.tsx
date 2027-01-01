import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from './adapters/web-adapters.js';
import { WebApp } from './WebApp.js';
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('has three static examples, no autoplay and an independent desktop link', () => {
  const { container } = mount();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('OpenCreator Web Studio');
  expect(screen.getAllByRole('tab').map(n => n.textContent)).toEqual(['Video Translation', 'Image Generation', 'Video Generation']);
  expect(container.querySelectorAll('.web-home-examples img[src$=".webp"]')).toHaveLength(3);
  expect(container.querySelector('video')).toBeNull();
  const download = screen.getByRole('link', { name: 'Download desktop app' });
  expect(download).toHaveAttribute('href', '/#download');
  download.addEventListener('click', e => e.preventDefault());
  fireEvent.click(download);
  expect(fetch).toHaveBeenCalledWith('/api/v1/site-events', expect.objectContaining({
    body: JSON.stringify({ event: 'cta_click', page: '/app', target: 'download' })
  }));
});

it.each(['Image', 'Video'])('preserves the %s draft until replacing it is confirmed', type => {
  mount();
  const card = screen.getByRole('button', { name: new RegExp(`^${type} generation`) });
  fireEvent.click(card);
  const field = document.querySelector('textarea')!;
  const prompt = field.value;
  expect(prompt).not.toBe('');
  fireEvent.change(field, { target: { value: 'my draft' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Video Translation' }));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(card);
  expect(confirm).toHaveBeenCalledOnce();
  expect(field).toHaveValue('my draft');
  confirm.mockReturnValue(true);
  fireEvent.click(card);
  expect(document.querySelector('textarea')).toHaveValue(prompt);
});

it('does not start a sample over a local file', () => {
  const start = vi.spyOn(TranslationSession.prototype, 'start').mockResolvedValue(undefined);
  mount();
  fireEvent.change(screen.getByLabelText('Choose local file'), { target: { files: [new File(['data'], 'local.srt')] } });
  fireEvent.click(screen.getByRole('button', { name: /^Video translation & dubbing/ }));
  expect(start).not.toHaveBeenCalled();
  expect(screen.getByText('local.srt')).toBeVisible();
});
