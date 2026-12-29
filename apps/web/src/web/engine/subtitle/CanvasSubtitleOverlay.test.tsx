import { cleanup, fireEvent, render } from '@testing-library/react';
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

it('treats queries and replacements as literals and keeps changes in scope', () => {
  expect(findSubtitleMatches([...cues], 'a.b', 'all', false)).toHaveLength(3);
  const matches = findSubtitleMatches([...cues], 'a.b', 'targetText', false);
  expect(replaceSubtitleMatches([...cues], matches, '$&')).toEqual([{ ...cues[0], targetText: '$& $&' }]);
});
