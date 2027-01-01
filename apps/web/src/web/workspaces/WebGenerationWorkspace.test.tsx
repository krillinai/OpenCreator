import { StrictMode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createWebAdapters } from '../adapters/web-adapters.js';
import { WebApp } from '../WebApp.js';
import * as consumer from './web-handoff-consumer.js';

let adapters: ReturnType<typeof createWebAdapters>;
afterEach(() => {
  cleanup();
  adapters.dispose();
  history.replaceState(null, '', '/');
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['image-generation', 'video-generation'] as const)('keeps an incompatible %s reference local under StrictMode', async tool => {
  const file = new File(['image'], 'cover.png', { type: 'image/png' });
  const claim = vi.spyOn(consumer, 'consumeHandoffIntent').mockReturnValueOnce({
    tool, autoStart: false, file, generation: { prompt: 'private', aspectRatio: '9:16', duration: 10 }
  });
  history.replaceState(null, '', `/app#/workbench?tool=${tool}`);
  localStorage.setItem('opencreator.preferences.language', 'en-US');
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:cover';
    static revokeObjectURL = vi.fn();
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/me') ? new Response(null, { status: 401 })
    : Response.json({ models: [{ id: 'text', name: 'Text only', modality: tool.split('-')[0], capabilities: ['generate'],
      catalogSchema: 2, status: 'ready', sizes: ['720p@9:16'], durations: [10], imageOptions: { maxReferences: 0 } }] })));
  adapters = createWebAdapters();
  const create = vi.spyOn(adapters.creator, 'createJob');
  render(<StrictMode><WebApp adapters={adapters} /></StrictMode>);
  expect(await screen.findByDisplayValue('private')).toBeVisible();
  expect(await screen.findByText(/saved in this tab/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
  expect(document.querySelector(`.${tool}-reference img`)).toBeTruthy();
  expect(claim).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
});
