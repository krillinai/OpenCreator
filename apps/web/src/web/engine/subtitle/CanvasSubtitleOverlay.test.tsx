import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SUBTITLE_STYLE, drawSubtitleCue } from './subtitle-renderer.js';
import { CanvasSubtitleOverlay } from './CanvasSubtitleOverlay.js';
import { findSubtitleMatches, replaceSubtitleMatches } from './subtitle-search.js';
vi.mock('./subtitle-renderer.js', async importOriginal => ({
  ...await importOriginal<typeof import('./subtitle-renderer.js')>(), drawSubtitleCue: vi.fn()
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const cues = [{ id: 'cue-1', startSec: 0, endSec: 1, sourceText: 'A.b', targetText: 'a.b A.b' }] as const;

it('uses the export renderer on mount, playback, seek and subtitle edits, and detaches listeners', () => {
  const context = {} as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  const video = document.createElement('video');
  const props = { cues: [...cues], videoRef: { current: video }, width: 1280, height: 720, style: DEFAULT_SUBTITLE_STYLE };
  const { rerender, unmount } = render(<CanvasSubtitleOverlay {...props} />);
  expect(drawSubtitleCue).toHaveBeenLastCalledWith(context, expect.objectContaining({ primary: 'a.b A.b', secondary: 'A.b' }),
    1280, 720, props.style, { clearCanvas: true });
  video.currentTime = 1;
  fireEvent.timeUpdate(video);
  expect(drawSubtitleCue).toHaveBeenLastCalledWith(context, null, 1280, 720, props.style, { clearCanvas: true });
  video.currentTime = 0.5;
  fireEvent.seeked(video);
  expect(drawSubtitleCue).toHaveBeenCalledTimes(3);
  const style = { ...props.style, fontScale: 1.3 };
  rerender(<CanvasSubtitleOverlay {...props} style={style} cues={[{ ...cues[0], targetText: 'edited' }]} />);
  expect(drawSubtitleCue).toHaveBeenLastCalledWith(context, expect.objectContaining({ primary: 'edited' }),
    1280, 720, style, { clearCanvas: true });
  unmount();
  fireEvent.seeked(video);
  expect(drawSubtitleCue).toHaveBeenCalledTimes(4);
});

it('captures only the subtitle box, snaps inside letterboxing, commits once and resets', async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 640, 640));
  vi.mocked(drawSubtitleCue).mockReturnValue({ x: 540, y: 500, width: 200, height: 90 });
  const parent = vi.fn(), change = vi.fn();
  const props = { cues: [...cues], videoRef: { current: document.createElement('video') }, width: 1280, height: 720,
    style: DEFAULT_SUBTITLE_STYLE, onChange: change };
  const view = render(<div onPointerDown={parent} onClick={parent}><CanvasSubtitleOverlay {...props} /></div>);
  const handle = view.getByRole('slider');
  handle.setPointerCapture = vi.fn();
  expect(handle).toHaveStyle({ left: '262px', top: '382px' });
  fireEvent.pointerDown(handle, { button: 0, clientX: 315, clientY: 410 });
  fireEvent.pointerMove(handle, { clientX: 320, clientY: 255 });
  await waitFor(() => expect(view.container.querySelectorAll('.wt-snap-guide')).toHaveLength(2));
  expect(change).not.toHaveBeenCalled();
  fireEvent.pointerUp(handle, { clientX: 320, clientY: 255 });
  fireEvent.click(handle);
  expect(parent).not.toHaveBeenCalled();
  expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ posX: .5, posY: .5, bottomMarginPct: 50 }));
  fireEvent.doubleClick(handle);
  expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ posX: .5, posY: .93, bottomMarginPct: 7 }));
  fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
  expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ posX: .55 }));
  fireEvent.pointerDown(handle, { button: 0, clientX: 315, clientY: 410 });
  fireEvent.pointerMove(handle, { clientX: 320, clientY: 255, altKey: true });
  await waitFor(() => expect(handle).toHaveAttribute('aria-valuetext', 'X 51%, Y 50%'));
  expect(view.container.querySelectorAll('.wt-snap-guide')).toHaveLength(0);
  fireEvent.pointerUp(handle);
  expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ posX: .5 + 5 / 640 }));
  view.rerender(<CanvasSubtitleOverlay {...props} readOnly />);
  expect(view.queryByRole('slider')).toBeNull();
  view.rerender(<CanvasSubtitleOverlay {...props} captionMode="off" />);
  expect(view.queryByRole('slider')).toBeNull();
  vi.mocked(drawSubtitleCue).mockReset();
});

it('treats queries and replacements as literals and keeps changes in scope', () => {
  expect(findSubtitleMatches([...cues], 'a.b', 'all', false)).toHaveLength(3);
  const matches = findSubtitleMatches([...cues], 'a.b', 'targetText', false);
  expect(replaceSubtitleMatches([...cues], matches, '$&')).toEqual([{ ...cues[0], targetText: '$& $&' }]);
});
