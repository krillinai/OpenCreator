import { renderHook, act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createWebAdapters } from '../adapters/web-adapters.js';
import { useLanguageProbe } from './use-language-probe.js';

it('does not even extract a handoff probe until explicit submission', async () => {
  const adapters = createWebAdapters();
  const sample = vi.fn(async () => 'es');
  const engine = await adapters.loadEngine();
  adapters.loadEngine = async () => ({ ...engine, languageProbeInput: sample });
  const file = new File(['voice'], 'clip.mp4');
  const ready = vi.fn();
  const hook = renderHook(() => useLanguageProbe(file, adapters, { deferUntilSubmit: true }));
  await act(async () => {});
  expect(sample).not.toHaveBeenCalled();
  await act(async () => hook.result.current.check(ready));
  expect(sample).toHaveBeenCalledOnce();
  expect(ready).toHaveBeenCalledWith('es');
  hook.unmount();
  adapters.dispose();
});
