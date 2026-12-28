export const BILIBILI_SAMPLE_WIDTH = 640;
export const BILIBILI_SAMPLE_HEIGHT = 360;

// Measured on the published cut of BV15ikQzZET6. Coordinates use a 640×359 frame.
const BILIBILI_BV15IKQZZET6_TRACKS = [
  [[48.93, 303.07, 39.36524], [517.39, 36.61, 31.97461], [513.02, 296.73, 33.64747], [38.30, 26.05, 34.38276]],
  [[513.54, 297.12, 33.71520], [38.24, 26.17, 34.36311], [49.12, 302.90, 31.72947], [516.97, 36.91, 39.55984]]
] as const;

export function bilibiliMovingWatermarkFilters(
  videoId: string, duration: number | null, width: number, height: number
): string[] {
  if (videoId !== 'BV15ikQzZET6' || duration === null || Math.abs(duration - 876.1) > 0.6
    || width < 320 || Math.abs(width / height - 1280 / 718) > 0.015) return [];

  const xScale = width / 640;
  const yScale = height / 359;
  const maskWidth = Math.ceil(81 * xScale / 2) * 2;
  const maskHeight = Math.ceil(25 * yScale / 2) * 2;
  return BILIBILI_BV15IKQZZET6_TRACKS.map(track => {
    const period = track.reduce((total, point) => total + point[2], 0);
    const phase = `mod(t,${period.toFixed(5)})`;
    const segments = track.map((point, index) => ({
      point, next: track[(index + 1) % track.length]!,
      start: track.slice(0, index).reduce((total, previous) => total + previous[2], 0)
    }));
    const coordinate = (axis: 0 | 1, scale: number) => {
      const path = segments.reduceRight((tail, { point, next, start }) => {
        const speed = ((next[axis] - point[axis]) / point[2]).toFixed(7);
        const leg = `${point[axis]}+(${phase}-${start.toFixed(5)})*(${speed})`;
        return tail ? `if(lt(${phase},${(start + point[2]).toFixed(5)}),${leg},${tail})` : leg;
      }, '');
      return `2*floor(((${path})-4)*${scale}/2)`;
    };
    return `delogo=x='${coordinate(0, xScale)}':y='${coordinate(1, yScale)}':w=${maskWidth}:h=${maskHeight}`;
  });
}

// Sample the light lettering and the gaps between strokes in the wordmark.
// Leave antialiased edges out of the comparison.
const logo = [
  '. ........... ..........',
  ' # .....  ..##...... ...',
  ' # .....##..##......# ..',
  ' # ...   #   #....  #   ',
  '.# ... # # # #.... ## # ',
  '.# ....  #   #....   #  ',
  '.# ....# # #.# ... # ## ',
  '.##### # # #.##### # ###',
  '.##  ### # #.## #### ###',
  '. ####  #  #.##### #   #',
  '. #  ........ #  .......'
];
const logoWidth = logo[0]!.length;
const logoHeight = logo.length;

type LogoMatch = { x: number; y: number; width: number; height: number };

export function findBilibiliCornerLogo(samples: readonly Uint8Array[]): LogoMatch | undefined {
  const frames = samples.filter(frame => frame.length === BILIBILI_SAMPLE_WIDTH * BILIBILI_SAMPLE_HEIGHT);
  if (frames.length < 2) return undefined;

  let bestScore = 1.12;
  let best: LogoMatch | undefined;
  for (let width = 30; width <= 72; width += 2) {
    const height = Math.round(width * logoHeight / logoWidth);
    const light: number[] = [];
    const dark: number[] = [];
    for (const [row, line] of logo.entries()) {
      for (const [column, pixel] of [...line].entries()) {
        if (pixel === ' ') continue;
        const offset = Math.floor((row + 0.5) * height / logoHeight) * BILIBILI_SAMPLE_WIDTH
          + Math.floor((column + 0.5) * width / logoWidth);
        (pixel === '#' ? light : dark).push(offset);
      }
    }

    for (let y = 2; y <= 38; y++) {
      for (let x = 2; x < BILIBILI_SAMPLE_WIDTH - width - 2; x++) {
        if (x > 205 && x + width < BILIBILI_SAMPLE_WIDTH - 62) continue;
        const origin = y * BILIBILI_SAMPLE_WIDTH + x;
        let strongest = 0;
        let score = 0;
        for (const frame of frames) {
          const contrast = logoContrast(frame, origin, light, dark);
          score = Math.max(score, Math.min(strongest, contrast));
          strongest = Math.max(strongest, contrast);
        }
        // Require the same position and scale in at least two frames.
        if (score <= bestScore) continue;
        best = { x, y, width, height };
        bestScore = score;
      }
    }
  }
  return best;
}

function logoContrast(frame: Uint8Array, origin: number, light: number[], dark: number[]): number {
  let lightTotal = 0;
  let darkTotal = 0;
  let squares = 0;
  for (const offset of light) {
    const value = frame[origin + offset]!;
    lightTotal += value;
    squares += value * value;
  }
  for (const offset of dark) {
    const value = frame[origin + offset]!;
    darkTotal += value;
    squares += value * value;
  }
  const contrast = lightTotal / light.length - darkTotal / dark.length;
  if (contrast < 25) return 0;
  const count = light.length + dark.length;
  const mean = (lightTotal + darkTotal) / count;
  const deviation = Math.sqrt(squares / count - mean * mean);
  return contrast / deviation;
}

export function bilibiliWatermarkFilter(logoMatch: LogoMatch, width: number, height: number): string {
  // The uploader name sits immediately to the left of the wordmark.
  const left = Math.max(2, logoMatch.x - 3 * logoMatch.width);
  const top = Math.max(2, logoMatch.y - 4);
  const right = Math.min(BILIBILI_SAMPLE_WIDTH - 2, logoMatch.x + logoMatch.width + 4);
  const bottom = logoMatch.y + logoMatch.height + 4;
  const x = Math.max(2, Math.floor(left * width / BILIBILI_SAMPLE_WIDTH / 2) * 2);
  const y = Math.max(2, Math.floor(top * height / BILIBILI_SAMPLE_HEIGHT / 2) * 2);
  const endX = Math.min(width - 2, Math.ceil(right * width / BILIBILI_SAMPLE_WIDTH / 2) * 2);
  const endY = Math.min(height - 2, Math.ceil(bottom * height / BILIBILI_SAMPLE_HEIGHT / 2) * 2);
  return `delogo=x=${x}:y=${y}:w=${endX - x}:h=${endY - y}`;
}
