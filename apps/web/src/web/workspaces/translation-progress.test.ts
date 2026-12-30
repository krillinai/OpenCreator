import { expect, it } from 'vitest';
import { createProject } from '../engine/types.js';
import { checkpointPercent, progressPercent, resumePercent, type WebStageProgress } from './translation-progress.js';

function value(stage: Omit<WebStageProgress, 'startedAtMs'>, seconds = 0) {
  return progressPercent({ startedAtMs: 0, ...stage }, seconds * 1000);
}

it('maps local work, alignment and finalization to the global timeline', () => {
  expect(value({ step: 'reading' })).toBe(0);
  expect(value({ step: 'extract', ratio: 0.5 })).toBe(5);
  expect(value({ step: 'extract', ratio: 1 })).toBe(10);
  expect(value({ step: 'translate', sublabel: 'aligning' })).toBe(45);
  expect(value({ step: 'translate', sublabel: 'aligning', ratio: 1 })).toBe(48);
  expect(value({ step: 'finalizing' })).toBe(98);
  expect(value({ step: 'finalizing' }, 120)).toBe(99);
  expect(progressPercent('complete', 1000)).toBe(100);
});

it('allocates each chunk its own upload, waiting and confirmed range', () => {
  for (const chunkTotal of [1, 2, 7]) {
    for (let chunkIndex = 1; chunkIndex <= chunkTotal; chunkIndex++) {
      const chunk = { step: 'transcribe', chunkIndex, chunkTotal } as const;
      const start = 10 + (chunkIndex - 1) * 35 / chunkTotal;
      const span = 35 / chunkTotal;
      expect(value({ ...chunk, sublabel: 'uploading', ratio: 0 })).toBeCloseTo(start);
      expect(value({ ...chunk, sublabel: 'uploading', ratio: 0.5 })).toBeCloseTo(start + 0.1 * span);
      const cloud = { ...chunk, sublabel: 'transcribing', estimatedSeconds: 8, requestStartedAtMs: 12000 } as const;
      expect(value(cloud, 12)).toBeCloseTo(start + 0.2 * span);
      let last = value(cloud, 12);
      for (let sec = 13; sec <= 180; sec++) {
        const tick = value(cloud, sec);
        expect(tick).toBeGreaterThan(last);
        expect(tick).toBeLessThan(start + 0.92 * span);
        last = tick;
      }
      expect(value(chunk)).toBeCloseTo(start);
      expect(value({ ...chunk, ratio: 1 })).toBeCloseTo(start + span);
    }
  }
});

it('uses the estimated duration without committing extrapolated progress to a draft', () => {
  const cloud = { step: 'transcribe', sublabel: 'transcribing', startedAtMs: 0 } as const;
  expect(value({ ...cloud, estimatedSeconds: 8 }, 4)).toBeGreaterThan(value({ ...cloud, estimatedSeconds: 60 }, 4));
  expect(checkpointPercent(cloud)).toBe(17);
  expect(value({ step: 'terminology' })).toBe(48);
  expect(value({ step: 'terminology' }, 8)).toBe(50);
  expect(value({ step: 'terminology' }, 3600)).toBeLessThan(52);
});

it.each([
  ['grouping', 53, 65], ['translating', 65, 98], [undefined, 53, 98]
] as const)('bounds %s request estimates by the next batch', (sublabel, start, end) => {
  const phase = { step: 'translate', sublabel, requestShare: 0.25 } as const;
  expect(value(phase)).toBe(start);
  const halfway = value({ ...phase, ratio: 0.5 });
  expect(halfway).toBe((start + end) / 2);
  expect(value({ ...phase, ratio: 0.5 }, 4)).toBeGreaterThan(halfway);
  expect(value({ ...phase, ratio: 0.5 }, 3600)).toBeLessThan(value({ ...phase, ratio: 0.75 }));
  expect(value({ ...phase, ratio: 1 })).toBe(end);
});

it('scales subtitles only for automatic dubbing and bounds independent tasks until completion', () => {
  expect(value({ step: 'transcribe', autoDub: true, ratio: 1 })).toBeCloseTo(45 * 0.72);
  expect(value({ step: 'dubbing', autoDub: true })).toBe(72);
  expect(value({ step: 'dubbing', autoDub: true, ratio: 0.5 })).toBe(86);
  expect(value({ step: 'dubbing', ratio: 0.5 })).toBe(50);
  expect(value({ step: 'export', ratio: 1 })).toBe(99);
  expect(value({ step: 'dubbing', ratio: 1 })).toBe(99);
  expect(value({ step: 'extract', ratio: -1 })).toBe(0);
  expect(value({ step: 'extract', ratio: NaN })).toBe(0);
});

it('never moves back during retries, revised totals or checkpoint replay', () => {
  const minimum = value({ step: 'translate', sublabel: 'translating', ratio: 0.4 });
  expect(value({ step: 'translate', sublabel: 'translating', ratio: 0.3, minimum })).toBe(minimum);
  expect(value({ step: 'preflight', minimum })).toBe(minimum);
  const project = createProject('sample', 'en');
  expect(resumePercent(project)).toBe(0);
  project.transcript = { portrait: true, chunks: [] };
  expect(resumePercent(project)).toBe(45);
  project.chatCache = { 'group:digest:1': '{}' };
  expect(resumePercent(project)).toBe(53);
  project.chatCache['translate:digest:1'] = '{}';
  expect(resumePercent(project)).toBe(65);
  project.subtitleProgress = minimum;
  expect(resumePercent(project)).toBe(minimum);
  project.cues = ['complete', ''].map((targetText, i) => ({
    id: String(i), startSec: i, endSec: i + 1, sourceText: 'line', targetText
  }));
  expect(resumePercent(project)).toBe(75.5);
});
