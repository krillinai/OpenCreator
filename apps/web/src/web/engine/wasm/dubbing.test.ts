import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DubbingCore } from './client.js';
import { installDubbingRuntime } from './test-dubbing-runtime.js';

beforeEach(installDubbingRuntime);
afterEach(() => { vi.restoreAllMocks(); });

const cue = (targetText: string, i = 0) => ({
  id: String(i), sourceText: '', targetText, startSec: i, endSec: i + 1
});

it.each([
  ['en', 'do not go', 'go'], ['zh_cn', '不能去', '能去'], ['ja', '行かない', '行きます'],
  ['ko', '안 가', '가'], ['vi', 'không đi', 'đi'], ['fr', 'ne partez pas', 'partez'],
  ['de', 'nicht gehen', 'gehen'], ['es', 'no ir', 'ir'], ['pt', 'não vá', 'vá'],
  ['it', 'non andare', 'andare'], ['ru', 'не иди', 'иди'], ['ar', 'لا تذهب', 'تذهب'],
  ['en', '5% and 5%', '5%'], ['en', '5%', '5% and 7'], ['en', 'Need R&D', 'Need D'],
  ['en', 'H.264', '264'], ['en', 'It works', 'Basically it works'], ['en', 'It works', 'It works works']
])('blocks unsafe %s rewrites of %s before synthesis', async (language, original, candidate) => {
  const core = new DubbingCore(new AbortController().signal, language);
  const plan = await core.planDubbingUnits([cue(original)]);
  const unit_id = plan[0]!.unit_id;
  const result = await core.call('validateBatchRewrite', {
    plan, items: [{ unit_id, mode: 'compress' }],
    response: JSON.stringify({ items: [{ unit_id, target_text: candidate }] })
  });
  expect(result[unit_id]?.feedback).toBeDefined();
  expect(result[unit_id]?.text).toBeUndefined();
});

it('batches both directions by six and passes measured feedback to the next prompt', async () => {
  const core = new DubbingCore(new AbortController().signal, 'en');
  const plan = await core.planDubbingUnits(Array.from({ length: 8 }, (_, i) => cue('Do not drop 5%', i)));
  plan.forEach((p, i) => { p.actual_duration = i < 4 ? 1.3 : 0.5; });
  const only = plan.map(p => p.unit_id);
  const batches = await core.call('buildBatchRewritePrompts', { plan, only, round: 1 });
  expect(batches.map(b => b.items.length)).toEqual([6, 2]);
  expect(new Set(batches[0]!.items.map(i => i.mode))).toEqual(new Set(['compress', 'expand']));
  const unit_id = only[0]!;
  const result = await core.call('validateBatchRewrite', { plan, items: batches[0]!.items,
    response: JSON.stringify({ items: [{ unit_id, target_text: 'Never drop 5%' }] }), durations: { [unit_id]: 1.2 } });
  expect(result[unit_id]?.adopt).toBe(true);
  const retry = await core.call('buildBatchRewritePrompts', { plan, only: [unit_id], round: 2,
    feedback: { [unit_id]: result[unit_id]?.feedback } });
  expect(retry[0]?.prompt).toContain('still_too_long');
});

it('keeps legacy cues separate and protects 400 ms pauses on both borrowing passes', async () => {
  const core = new DubbingCore(new AbortController().signal, 'en');
  const plan = await core.planDubbingUnits([cue('first'), cue('second', 1.4), cue('third', 2.65)]);
  expect(plan.map(p => p.unit_id)).toEqual(['C1_0', 'C2_0', 'C3_0']);
  plan.forEach(p => { p.actual_duration = 1.3; });
  const borrowed = await core.call('allocateDubbingBorrowing', { plan });
  expect(borrowed[0]?.trail_borrow ?? 0).toBe(0);
  expect(borrowed[1]?.lead_borrow ?? 0).toBe(0);
  expect((borrowed[1]?.trail_borrow ?? 0) + (borrowed[2]?.lead_borrow ?? 0)).toBeLessThanOrEqual(.25);
  plan[1]!.actual_duration = 1;
  expect((await core.call('allocateDubbingBorrowing', { plan }))[2]?.lead_borrow).toBeCloseTo(.12);
});
