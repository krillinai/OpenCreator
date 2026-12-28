import { describe, expect, it } from 'vitest';
import { bilibiliMovingWatermarkFilters, bilibiliWatermarkFilter, findBilibiliCornerLogo } from '../../src/creator/download/bilibili-watermark.js';

const wordmark = [
  '........................',
  '.#..........##..........',
  '.#......##..##......#...',
  '.#.......#...#......#...',
  '.#.....#.#.#.#.....##.#.',
  '.#.......#...#.......#..',
  '.#.....#.#.#.#....#.##..',
  '.#####.#.#.#.#####.#.###',
  '.##..###.#.#.##.####.###',
  '..####..#..#.#####.#...#',
  '..#...........#.........'
];

function frame(background: number, mark = false): Uint8Array {
  const frame = new Uint8Array(640 * 360).fill(background);
  if (!mark) return frame;
  for (const [y, row] of wordmark.entries()) {
    for (const [x, pixel] of [...row].entries()) {
      if (pixel !== '#') continue;
      const offset = (y * 2 + 10) * 640 + x * 2 + 66;
      frame.set([215, 215], offset);
      frame.set([215, 215], offset + 640);
    }
  }
  return frame;
}

describe('Bilibili video watermark', () => {
  it('uses two moving masks only for the verified source and cut', () => {
    const filters = bilibiliMovingWatermarkFilters('BV15ikQzZET6', 876.1, 1280, 718);
    expect(filters).toHaveLength(2);
    expect(filters.every(filter => filter.includes('mod(t,') && filter.includes(':w=162:h=50'))).toBe(true);
    expect(bilibiliMovingWatermarkFilters('BVother', 876.1, 1280, 718)).toEqual([]);
    expect(bilibiliMovingWatermarkFilters('BV15ikQzZET6', 28, 1280, 718)).toEqual([]);
  });
  it('finds a fixed corner wordmark across different frames and masks the adjacent name', () => {
    const match = findBilibiliCornerLogo([frame(20, true), frame(95, true), frame(130)]);
    const filter = bilibiliWatermarkFilter(match!, 1280, 720);
    const box = [...filter.matchAll(/([xywh])=(\d+)/g)].map(entry => Number(entry[2]));
    const [x, y, width, height] = box as [number, number, number, number];
    expect(x).toBeLessThan(50);
    expect(y).toBeLessThan(20);
    expect(x + width).toBeGreaterThan(228);
    expect(y + height).toBeGreaterThan(64);
  });

  it('leaves the image alone when the wordmark appears in only one sample', () => {
    expect(findBilibiliCornerLogo([frame(20, true), frame(95), frame(130)])).toBeUndefined();
  });
});
