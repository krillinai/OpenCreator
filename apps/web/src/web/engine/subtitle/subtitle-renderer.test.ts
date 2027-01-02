import { expect, it, vi } from 'vitest';
import { classic } from './subtitle-presets.js';
import { DEFAULT_SUBTITLE_STYLE, drawSubtitleCue, layoutSubtitleCue, wrapSubtitleLines } from './subtitle-renderer.js';
import { getContainedVideoRect } from './video-geometry.js';

const cue = { id: 'one', startSec: 0, endSec: 1, primary: 'The long way home', secondary: '回家' };
function context() {
  const ctx = { save: vi.fn(), restore: vi.fn(), measureText: (s: string) => ({ width: s.length * 24 }),
    strokeText: vi.fn(), fillText: vi.fn(), fillRect: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })) };
  return ctx as typeof ctx & CanvasRenderingContext2D;
}

it.each([[1280, 720], [720, 1280]])('wraps before positioning within %i by %i safe bounds', (w, h) => {
  const ctx = context();
  const long = { ...cue, primary: cue.primary.repeat(5) };
  const center = layoutSubtitleCue(ctx, long, w, h, DEFAULT_SUBTITLE_STYLE)!;
  for (const posX of [.05, .95]) for (const posY of [.05, .98]) {
    const box = layoutSubtitleCue(ctx, long, w, h, { ...DEFAULT_SUBTITLE_STYLE, posX, posY })!.boxRect;
    expect(box.width).toBe(center.boxRect.width);
    expect(box.height).toBe(center.boxRect.height);
    expect(box.x).toBeGreaterThanOrEqual(Math.round(.03 * w));
    expect(box.y).toBeGreaterThanOrEqual(Math.round(.02 * h));
    expect(box.x + box.width).toBeLessThanOrEqual(w - Math.round(.03 * w));
    expect(box.y + box.height).toBeLessThanOrEqual(h - Math.round(.02 * h));
  }
});

it('skips zero strokes, flips the translation and does not double the shadow', () => {
  const ctx = context();
  drawSubtitleCue(ctx, cue, 1280, 720, { ...DEFAULT_SUBTITLE_STYLE, backdropMode: 'none', translationPosition: 'bottom', outlineWidth: 0 });
  expect(ctx.strokeText).not.toHaveBeenCalled();
  expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(['回家', cue.primary]);
  ctx.strokeText.mockImplementation(() => expect(ctx.shadowColor).not.toBe('transparent'));
  ctx.fillText.mockImplementation(() => expect(ctx.shadowColor).toBe('transparent'));
  drawSubtitleCue(ctx, cue, 1280, 720, classic);
  expect(ctx.strokeText).toHaveBeenCalledTimes(2);
  expect(ctx.fillText.mock.calls.slice(2).map(call => call[0])).toEqual([cue.primary, '回家']);
});

it('draws cinema bilingual default with soft scrim, zero stroke and balanced wrap without orphans', () => {
  const ctx = context();
  const colors: string[] = [];
  const origFill = ctx.fillText;
  ctx.fillText = vi.fn((text: string, x: number, y: number) => {
    colors.push(String(ctx.fillStyle));
    origFill(text, x, y);
  });
  drawSubtitleCue(ctx, cue, 1280, 720);
  expect(ctx.createLinearGradient).toHaveBeenCalledOnce();
  expect(ctx.fillRect).toHaveBeenCalledOnce();
  expect(ctx.strokeText).not.toHaveBeenCalled();
  expect(colors).toEqual(['#F4D914', 'rgba(242, 244, 246, 0.90)']);
  const spanish = 'Desde la órbita no hay fronteras: solo una cinta de luz dorada.';
  const lines = wrapSubtitleLines(spanish, 58, s => s.length);
  expect(lines).toHaveLength(2);
  expect(lines[1]).not.toBe('dorada.');
  expect(lines[1]!.split(' ').length).toBeGreaterThanOrEqual(4);
});

it('excludes both kinds of black bars', () => {
  expect(getContainedVideoRect(640, 640, 1280, 720)).toEqual({ left: 0, top: 140, width: 640, height: 360, scale: .5 });
  expect(getContainedVideoRect(640, 640, 720, 1280)).toEqual({ left: 140, top: 0, width: 360, height: 640, scale: .5 });
});
