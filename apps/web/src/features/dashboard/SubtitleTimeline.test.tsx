import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import SubtitleTimeline from './SubtitleTimeline.js';

beforeEach(() => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No media in unit tests')));
});
afterEach(() => vi.unstubAllGlobals());

async function setup(playing = false, src = 'blob:video') {
  const callbacks = { onSelect: vi.fn(), onSeek: vi.fn(), onTogglePlay: vi.fn(), onPlaybackChange: vi.fn(), onChange: vi.fn() };
  const { container } = render(<SubtitleTimeline cues={[]} src={src} currentTime={5} duration={20}
    playing={playing} readOnly {...callbacks} />);
  if (src) await screen.findByText('无法生成此媒体的波形，仍可调整字幕时间。');
  const slider = screen.getByRole('slider', { name: '播放位置' });
  const waveform = container.querySelector('.subtitle-timeline-waveform')!;
  // A zoomed track scrolled 100px beyond the viewport's left edge.
  vi.spyOn(container.querySelector('.subtitle-timeline-track')!, 'getBoundingClientRect')
    .mockReturnValue({ left: -100, width: 1000 } as DOMRect);
  let captured: number | undefined;
  Object.assign(slider, {
    setPointerCapture: (id: number) => { captured = id; },
    hasPointerCapture: (id: number) => captured === id,
    releasePointerCapture: () => { captured = undefined; }
  });
  return { ...callbacks, slider, waveform };
}

describe('SubtitleTimeline playback controls', () => {
  it('labels each review window at its actual position and leaves pauses unlabelled', () => {
    const cues = [
      { id: 1, start: '00:00:00,000', end: '00:00:03,000', text: 'First' },
      { id: 2, start: '00:00:05,000', end: '00:00:07,000', text: 'Second' }
    ];
    const props = { cues, currentTime: 0, duration: 10, playing: false, readOnly: true,
      onSelect: vi.fn(), onSeek: vi.fn(), onChange: vi.fn(), onTogglePlay: vi.fn(), onPlaybackChange: vi.fn() };
    const { container, rerender } = render(<SubtitleTimeline {...props}
      review={{ timing: false, onToggleTiming: vi.fn() }} dubbing={{ visible: true, onSelect: vi.fn(), onToggle: vi.fn(),
        segments: [{ id: 'joined', cueIndex: 1, cueIndexes: [1, 2], startMs: 0, endMs: 7000, text: 'First Second' }] }} />);
    const ruler = container.querySelector('.subtitle-timeline-ruler')!;
    expect(ruler.children).toHaveLength(1);
    expect(ruler.children[0]).toHaveTextContent('00:00–00:07');
    expect(ruler.children[0]).toHaveStyle({ left: '0%', width: '70%' });
    rerender(<SubtitleTimeline {...props} review={{ timing: true, onToggleTiming: vi.fn() }} />);
    expect(ruler.children).toHaveLength(2);
    expect(ruler.children[0]).toHaveTextContent('00:00–00:03');
    expect(ruler.children[0]).toHaveStyle({ left: '0%', width: '30%' });
    expect(ruler.children[1]).toHaveTextContent('00:05–00:07');
    expect(ruler.children[1]).toHaveStyle({ left: '50%', width: '20%' });
  });

  it('compares dubbing speed ratio against the [0.90, 1.10] envelope and uses actualStartMs/actualEndMs clip bounds', () => {
    const { container } = render(<SubtitleTimeline cues={[]} currentTime={0} duration={4} playing={false} readOnly
      onSelect={vi.fn()} onSeek={vi.fn()} onChange={vi.fn()} onTogglePlay={vi.fn()} onPlaybackChange={vi.fn()}
      review={{ timing: false, onToggleTiming: vi.fn() }} dubbing={{ visible: true, onSelect: vi.fn(), onToggle: vi.fn(),
        segments: [
          { id: '0', cueIndex: 1, startMs: 0, endMs: 1000, text: 'Line', adopted: { id: 'take-0', text: 'Line', naturalDurationMs: 950, durationMs: 950 } },
          { id: '1', cueIndex: 2, startMs: 1000, endMs: 2000, text: 'Line', adopted: { id: 'take-1', text: 'Line', naturalDurationMs: 1000, durationMs: 1000 } },
          { id: '2', cueIndex: 3, startMs: 2000, endMs: 3000, text: 'Line', adopted: { id: 'take-2', text: 'Line', naturalDurationMs: 1080, durationMs: 1000, speedFactor: 1.08, actualStartMs: 2000, actualEndMs: 3200 } },
          { id: '3', cueIndex: 4, startMs: 3250, endMs: 4000, text: 'Line', adopted: { id: 'take-3', text: 'Line', naturalDurationMs: 1500, durationMs: 1500, issueState: 'needs_action_overrun' } }
        ] }} />);
    expect(screen.getByRole('group', { name: '原文 1.0x' })).toBeVisible();
    const clips = Array.from(container.querySelectorAll<HTMLElement>('.subtitle-timeline-dubbing[data-tone]'));
    expect(clips.map(clip => clip.dataset.tone)).toEqual(['normal', 'normal', 'warning', 'danger']);
    expect(clips[2]).toHaveStyle({ left: '50%', width: '30%' });
    expect(clips[2]).toHaveTextContent('1.08x');
    expect(clips[3]).toHaveTextContent('2.0x');
  });

  it('selects and seeks to a dubbing segment without moving its subtitle', () => {
    const onSelect = vi.fn();
    const onSeek = vi.fn();
    const onChange = vi.fn();
    render(<SubtitleTimeline cues={[{ id: 3, start: '00:00:03,000', end: '00:00:04,000', text: 'Third' }]}
      currentTime={0} duration={10} playing={false} readOnly={false} onSelect={vi.fn()}
      onSeek={onSeek} onChange={onChange} onTogglePlay={vi.fn()} onPlaybackChange={vi.fn()}
      dubbing={{ visible: true, segments: [{ id: 'third', cueIndex: 3, startMs: 3000, endMs: 4000, text: 'Third' }],
        onToggle: vi.fn(), onSelect }} />);
    const segment = screen.getByRole('button', { name: '配音第 1 段：未生成' });
    fireEvent.click(segment);
    fireEvent.pointerDown(segment, { clientX: 300 });
    fireEvent.pointerMove(segment, { clientX: 400 });
    fireEvent.pointerUp(segment, { clientX: 400 });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('third');
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(3);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('seeks directly on the waveform and scrubs across a scrolled track while paused', async () => {
    const ui = await setup();
    fireEvent.pointerDown(ui.waveform, { button: 2, clientX: 150 });
    expect(ui.onSeek).not.toHaveBeenCalled();
    fireEvent.pointerDown(ui.waveform, { button: 0, pointerId: 3, clientX: 150 });
    expect(ui.slider).toHaveFocus();
    expect(ui.onSeek).toHaveBeenLastCalledWith(5);
    fireEvent.pointerMove(ui.slider, { pointerId: 4, clientX: 400 });
    expect(ui.onSeek).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(ui.slider, { pointerId: 3, clientX: 400 });
    expect(ui.onSeek).toHaveBeenLastCalledWith(10);
    fireEvent.pointerUp(ui.slider, { pointerId: 3, clientX: 1200 });
    expect(ui.onSeek).toHaveBeenLastCalledWith(20);
    fireEvent.pointerMove(ui.slider, { pointerId: 3, clientX: 0 });
    expect(ui.onSeek).toHaveBeenCalledTimes(3);
    expect(ui.onPlaybackChange).not.toHaveBeenCalled();
    expect(ui.onChange).not.toHaveBeenCalled();
  });

  it.each(['pointerUp', 'pointerCancel', 'lostPointerCapture'] as const)('pauses and resumes playback exactly once on %s', async event => {
    const ui = await setup(true);
    fireEvent.pointerDown(ui.waveform, { button: 0, pointerId: 1, clientX: 200 });
    expect(ui.onPlaybackChange.mock.calls).toEqual([[false]]);
    fireEvent[event](ui.slider, { pointerId: 1, clientX: 300 });
    fireEvent.lostPointerCapture(ui.slider, { pointerId: 1 });
    expect(ui.onPlaybackChange.mock.calls).toEqual([[false], [true]]);
    expect(ui.onSeek).toHaveBeenLastCalledWith(event === 'pointerUp' ? 8 : 6);
  });

  it('supports direct playback shortcuts without repeating toggles while a key is held', async () => {
    const ui = await setup();
    fireEvent.doubleClick(ui.waveform);
    fireEvent.keyDown(ui.slider, { key: ' ' });
    fireEvent.keyDown(ui.slider, { key: ' ', repeat: true });
    fireEvent.keyDown(ui.slider, { key: 'Enter' });
    expect(ui.onTogglePlay).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(ui.slider, { key: 'ArrowRight', shiftKey: true });
    expect(ui.onSeek).toHaveBeenLastCalledWith(10);
    fireEvent.keyDown(ui.slider, { key: 'Home' });
    expect(ui.onSeek).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(ui.slider, { key: 'End' });
    expect(ui.onSeek).toHaveBeenLastCalledWith(20);
  });

  it('keeps seeking available without offering playback for subtitle-only projects', async () => {
    const ui = await setup(false, '');
    fireEvent.doubleClick(ui.waveform);
    fireEvent.keyDown(ui.slider, { key: ' ' });
    expect(ui.onTogglePlay).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '播放 / 暂停' })).toBeNull();
    fireEvent.pointerDown(ui.waveform, { button: 0, clientX: 150 });
    fireEvent.pointerUp(ui.slider, { clientX: 200 });
    expect(ui.onSeek).toHaveBeenLastCalledWith(6);
  });

  it('generates a waveform for a normal high-bitrate video above the old size limit', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(bytes, {
      headers: { 'content-length': String(128 * 1024 * 1024) }
    })));
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        return {
          duration: 20,
          numberOfChannels: 1,
          getChannelData: () => new Float32Array([0, .5, 0, -.25])
        };
      }
    });
    render(<SubtitleTimeline cues={[]} src="blob:large-video" currentTime={5} duration={20}
      playing={false} readOnly onSelect={vi.fn()} onSeek={vi.fn()} onTogglePlay={vi.fn()}
      onPlaybackChange={vi.fn()} onChange={vi.fn()} />);
    await waitFor(() => expect(document.querySelector('.subtitle-timeline-waveform svg')).not.toBeNull());
    expect(document.querySelector('.subtitle-timeline-waveform path')?.getAttribute('d')).toContain('v56.0');
    expect(screen.queryByText('无法生成此媒体的波形，仍可调整字幕时间。')).toBeNull();
  });

  it('shows only the dubbing waveform when available, then returns to the source waveform', async () => {
    const fetchMedia = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMedia);
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        return {
          duration: 20,
          numberOfChannels: 1,
          getChannelData: () => new Float32Array([0, .5, 0, -.25])
        };
      }
    });
    const callbacks = { onSelect: vi.fn(), onSeek: vi.fn(), onTogglePlay: vi.fn(), onPlaybackChange: vi.fn(), onChange: vi.fn() };
    const props = { cues: [{ id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Hello' }],
      src: 'blob:source', currentTime: 0, duration: 20, playing: false, readOnly: true, ...callbacks };
    const { container, rerender } = render(<SubtitleTimeline {...props} voiceSrc="blob:dub" />);
    expect(screen.getByText('配音音频')).toBeVisible();
    expect(screen.getByText('译文字幕')).toBeVisible();
    await waitFor(() => expect(container.querySelector('.subtitle-timeline-waveform svg')).not.toBeNull());
    expect(fetchMedia).toHaveBeenCalledExactlyOnceWith('blob:dub', { signal: expect.any(AbortSignal) });
    expect(container.querySelectorAll('.subtitle-timeline-waveform svg')).toHaveLength(1);
    expect(container.querySelector('.subtitle-timeline-voice')).toBeNull();
    expect(container.querySelector('.subtitle-timeline-clip')).toHaveStyle({ top: '98px' });

    rerender(<SubtitleTimeline {...props} />);
    expect(screen.getByText('源音频')).toBeVisible();
    await waitFor(() => expect(fetchMedia).toHaveBeenCalledTimes(2));
    expect(fetchMedia).toHaveBeenLastCalledWith('blob:source', { signal: expect.any(AbortSignal) });
    await waitFor(() => expect(container.querySelector('.subtitle-timeline-waveform svg')).not.toBeNull());
    expect(container.querySelectorAll('.subtitle-timeline-waveform svg')).toHaveLength(1);
  });

  it.each([
    ['zh-CN', '调整字幕时间窗或拆分/合并字幕后，变更片段的配音需要重新生成。'],
    ['en-US', 'Changing subtitle timing or splitting/merging cues requires regenerating dubbing for affected segments.'],
    ['sv-SE', 'Ändrade undertexttider eller delade/sammanslagna rader kräver att dubbningen genereras om.']
  ] as const)('warns in %s when editing subtitle timing over adopted dubbing segments', (language, expectedNotice) => {
    const callbacks = { onSelect: vi.fn(), onSeek: vi.fn(), onTogglePlay: vi.fn(), onPlaybackChange: vi.fn(), onChange: vi.fn() };
    try {
      const { rerender } = render(
        <LanguageProvider initialPreference={language}>
          <SubtitleTimeline
            cues={[{ id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Hello' }]}
            currentTime={0}
            duration={10}
            playing={false}
            readOnly={false}
            review={{ timing: false, onToggleTiming: vi.fn() }}
            dubbing={{
              visible: true,
              segments: [{ id: 's1', cueIndex: 1, startMs: 0, endMs: 1000, text: 'Hello', adopted: { id: 't1', text: 'Hello', durationMs: 800 } }],
              onSelect: vi.fn(),
              onToggle: vi.fn()
            }}
            {...callbacks}
          />
        </LanguageProvider>
      );
      expect(screen.queryByText(expectedNotice)).toBeNull();
      rerender(
        <LanguageProvider initialPreference={language}>
          <SubtitleTimeline
            cues={[{ id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Hello' }]}
            currentTime={0}
            duration={10}
            playing={false}
            readOnly={false}
            review={{ timing: true, onToggleTiming: vi.fn() }}
            dubbing={{
              visible: true,
              segments: [{ id: 's1', cueIndex: 1, startMs: 0, endMs: 1000, text: 'Hello', adopted: { id: 't1', text: 'Hello', durationMs: 800 } }],
              onSelect: vi.fn(),
              onToggle: vi.fn()
            }}
            {...callbacks}
          />
        </LanguageProvider>
      );
      expect(screen.getByText(expectedNotice)).toBeVisible();
    } finally {
      cleanup();
    }
  });
});
