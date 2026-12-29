import { afterEach, expect, it, vi } from 'vitest';
import * as gateway from '../../adapters/web-gateway-http.js';
import { estimateSpokenUnits, rewriteDubbingDialogue, validateRewriteCandidate } from './rewriter.js';

afterEach(() => { vi.restoreAllMocks(); });

it('counts syllables, CJK characters and spelled acronyms', () => {
  expect(estimateSpokenUnits('你好 API', 'zh')).toBe(5);
  expect(estimateSpokenUnits('simple code', 'en')).toBe(3);
});

it.each([
  ['5% and 5%', '5%', 'number'], ['5%', '5% and 7', 'number'],
  ['Need R&D', 'Need D', 'acronym'], ['H.264', '264', 'acronym'],
  ['We cannot go', 'We go', 'negation'], ['不能去', '能去', 'negation'],
  ['It works', 'Basically it works', 'filler'], ['It works', 'It works works', 'repeated']
])('guards %s against %s', (original, candidate, error) => {
  expect(validateRewriteCandidate('', original, candidate, original.includes('去') ? 'zh' : 'en')).toContain(error);
});

it('includes the first failure reason and will never select an unsafe retry', async () => {
  const original = 'We really do need R&D for 5 years';
  const context = { translation: original, sourceText: '', currentText: original, targetLanguage: 'en', windowMs: 500 };
  const chat = vi.spyOn(gateway, 'chatJson').mockResolvedValueOnce({ target_text: 'R&D' })
    .mockResolvedValueOnce({ target_text: 'Need R&D 5 years' });
  expect(await rewriteDubbingDialogue(context, { accountId: 'a' })).toBe('Need R&D 5 years');
  expect(chat.mock.calls[1]?.[2]).toMatchObject({ correction: expect.stringContaining('number') });
  expect(chat.mock.calls[1]?.[3]).toBe(512);
  chat.mockClear().mockResolvedValueOnce({ target_text: original }).mockResolvedValueOnce({ target_text: '5' });
  expect(await rewriteDubbingDialogue(context, { accountId: 'a' })).toBe(original);
  expect(chat).toHaveBeenCalledTimes(2);
});
