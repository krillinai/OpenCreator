import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { mergeSubtitle, retimeSubtitle, splitSubtitle } from '../../features/dashboard/subtitle-editing.js';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import SubtitleTimeline from '../../features/dashboard/SubtitleTimeline.js';
import { createWebAdapters } from '../adapters/web-adapters.js';
import { projectTimeline } from '../engine/subtitle/srt.js';
import { TranslationSession } from './translation-session.js';
import { TranslationResult } from './TranslationResult.js';
import { applyTimelineEdit, mapTimeline } from './WebSubtitleTimeline.js';
import { readTimelineLayout } from './studio-preferences.js';
import { useWaveform } from './use-waveform.js';

function fixture() {
  const session = new TranslationSession(createWebAdapters(), vi.fn(), 'en');
  session.project.durationSec = 5;
  session.project.firstAudioPtsSec = .25;
  session.project.cues = [0, 2, 8].map((startSec, i) => ({
    id: `cue-${i + 1}`, startSec, endSec: startSec + 2, targetText: 'Good day', sourceText: '你好'
  }));
  return session;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('keeps precise audio-relative times and stable IDs except where a split or merge replaces rows', () => {
  const { project } = fixture();
  const ids = new Map<string, number>();
  const mapping = mapTimeline(projectTimeline(project), ids);
  expect(mapping.cues.map(c => c.start)).toEqual(['00:00:00,250', '00:00:02,250']);
  const apply = (next: ReturnType<typeof retimeSubtitle>) => applyTimelineEdit(project.cues, mapping, next, .25);
  const moved = apply(retimeSubtitle(mapping.cues, 1, .751, 2.25));
  expect(moved[0]).toMatchObject({ id: 'cue-1', startSec: .501, endSec: 2 });
  expect(apply(retimeSubtitle(mapping.cues, 1, .1, 1.797))[0]).toMatchObject({ startSec: 0, endSec: 1.547 });
  const split = apply(splitSubtitle(mapping.cues, 1, 1.25));
  expect(split.map(c => c.targetText)).toEqual(['Good', 'day', 'Good day', 'Good day']);
  expect(split[0]?.sourceText).toBe('你');
  expect(split[1]?.startSec).toBe(1);
  expect(new Set(split.map(c => c.id)).size).toBe(4);
  expect(split.slice(0, 2).every(c => !ids.has(c.id))).toBe(true);
  expect(mapTimeline(split, ids).cues[2]?.id).toBe(2);
  const merged = apply(mergeSubtitle(mapping.cues, 1));
  expect(merged[0]).toMatchObject({ startSec: 0, endSec: 4, sourceText: '你好\n你好' });
  expect(ids.has(merged[0]!.id)).toBe(false);
  expect(merged[1]).toBe(project.cues[2]);
});

it.each([[800, true, 168], [860, false, 168], [900, false, 168], [1080, false, 188], [1334, false, 208]])(
  'chooses the initial layout at %i px', (vh, collapsed, height) => {
    vi.stubGlobal('innerHeight', vh);
    expect(readTimelineLayout()).toEqual({ collapsed, height });
  });

it('switches between a single transport and the full timeline, retaining height and volume controls', () => {
  vi.stubGlobal('innerHeight', 900);
  const session = fixture();
  session.url = 'blob:test';
  session.media = { hasVideo: false, hasAudio: true, target: { width: 960, height: 540 } } as typeof session.media;
  render(<LanguageProvider initialPreference="en-US"><TranslationResult session={session} /></LanguageProvider>);
  const button = (name: string) => screen.getByRole('button', { name });
  expect(button('Play video')).toBeVisible();
  expect(screen.queryByLabelText('Play / pause')).toBeNull();
  fireEvent.click(screen.getByTitle(/00:00:02,250 – 00:00:04,250/));
  const head = screen.getByLabelText('Playback position');
  fireEvent.keyDown(head, { key: 'Home' });
  for (let i = 0; i < 5; i++) fireEvent.keyDown(head, { key: 'ArrowRight' });
  expect(button('Split')).toBeEnabled();
  expect(document.querySelector('.wt-transport')).toHaveAttribute('data-compact', 'true');
  expect(screen.queryByLabelText('Seek')).toBeNull();
  const resize = screen.getByLabelText('Resize timeline');
  fireEvent.keyDown(resize, { key: 'ArrowDown' });
  expect(resize).toHaveAttribute('aria-valuenow', '152');
  fireEvent.click(button('Collapse timeline'));
  expect(readTimelineLayout()).toEqual({ collapsed: true, height: 152 });
  expect(document.querySelector('.subtitle-timeline')).toBeNull();
  expect(button('Play video')).toBeVisible();
  expect(screen.getByLabelText('Seek')).toBeVisible();
  expect(button('Playback speed')).toBeVisible();
  fireEvent.click(button('Expand timeline'));
  expect(screen.getByLabelText('Resize timeline')).toHaveAttribute('aria-valuenow', '152');
  expect(button('Playback speed')).toBeVisible();
  expect(screen.getByLabelText('Playback position')).toBeVisible();
  expect(screen.queryByLabelText('Seek')).toBeNull();
  expect(button('Play video')).toBeVisible();
  expect(document.querySelectorAll('.wt-clock')).toHaveLength(1);
});

it.each([[322, 263], [1200, 1000]])('windows %i seconds of subtitle and dubbing tracks at an anchored density', async (duration, count) => {
  const cues = mapTimeline(Array.from({ length: count }, (_, i) => ({
    id: String(i), startSec: i * 1.2, endSec: i * 1.2 + 1.1, sourceText: '', targetText: `Line ${i}`
  })), new Map()).cues;
  const onSeek = vi.fn();
  const { container } = render(<LanguageProvider initialPreference="en-US">
    <SubtitleTimeline cues={cues} duration={duration} currentTime={0} playing={false} readOnly={false}
      timeScaleMode="density" hideTransport selectedId={1} onChange={vi.fn()} onSelect={vi.fn()} onSeek={onSeek}
      onPlaybackChange={vi.fn()} onTogglePlay={vi.fn()} externalWaveform={{ status: 'loading', peaks: [], duration }}
      dubbing={{ visible: true, onSelect: vi.fn(), onToggle: vi.fn(), segments: cues.map(({ id, text }, i) =>
        ({ id: String(id), cueIndex: id, text, startMs: 1200 * i, endMs: 1200 * i + 1100 })) }} />
  </LanguageProvider>);
  const track = container.querySelector<HTMLElement>('.subtitle-timeline-track')!;
  const scroll = container.querySelector<HTMLElement>('.subtitle-timeline-scroll')!;
  const countClips = () => track.querySelectorAll('.subtitle-timeline-clip').length;
  expect(countClips()).toBeLessThanOrEqual(120);
  expect(track.style.width).toBe(`${duration * 48}px`);
  const input = screen.getByRole('spinbutton', { name: 'End time' }) as HTMLInputElement;
  expect(input.value).toBe('1.100');
  fireEvent.change(input, { target: { value: '.02' } });
  fireEvent.blur(input);
  expect(input.value).toBe('1.100');
  vi.stubGlobal('PointerEvent', MouseEvent);
  scroll.setPointerCapture = vi.fn();
  fireEvent.pointerDown(track, { clientX: 650, button: 0 });
  fireEvent.pointerMove(scroll, { clientX: 150 });
  fireEvent.pointerUp(scroll);
  expect(scroll.scrollLeft).toBe(500);
  expect(onSeek).not.toHaveBeenCalled();
  fireEvent.wheel(scroll, { shiftKey: true, deltaY: 2500 });
  expect(scroll.scrollLeft).toBe(3000);
  fireEvent.scroll(scroll);
  await waitFor(() => expect(screen.queryByText('Line 2')).toBeNull());
  expect(screen.getByText('Line 0')).toBeVisible();
  expect(countClips()).toBeLessThanOrEqual(120);
  fireEvent.wheel(scroll, { ctrlKey: true, clientX: 200, deltaY: -1 });
  expect(screen.getByText('60 px/s')).toBeVisible();
  fireEvent.click(screen.getByText('Fit'));
  expect(track.style.width).toBe('900px');
  fireEvent.click(screen.getByText('Fit'));
  expect(screen.getByText('48 px/s')).toBeVisible();
});

it('terminates pending workers on project change and unmount, and skips decoding on a cache hit', async () => {
  const session = fixture();
  session.source = new File(['audio'], 'clip.mp4');
  session.id = 'first';
  const store = session.adapters.history.jobStore;
  vi.spyOn(store, 'loadWaveform').mockResolvedValue(undefined);
  const stop = vi.fn(), start = vi.fn();
  vi.stubGlobal('Worker', class { terminate = stop; postMessage = start; });
  const hook = renderHook(() => useWaveform(session));
  await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  session.id = 'second';
  hook.rerender();
  expect(stop).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
  hook.unmount();
  expect(stop).toHaveBeenCalledTimes(2);
  vi.mocked(store.loadWaveform).mockResolvedValue(new Uint8Array(240).fill(255));
  const cached = renderHook(() => useWaveform(session));
  await waitFor(() => expect(cached.result.current.status).toBe('ready'));
  expect(cached.result.current.peaks[0]).toBe(1);
  expect(start).toHaveBeenCalledTimes(2);
});
