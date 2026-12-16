import { describe, expect, it } from 'vitest';
import { parseSrt } from '../../src/creator/validators/srt.js';

describe('SRT validator', () => {
  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n']
  ])('accepts %s cues separated by more than one blank line', (_name, eol) => {
    const content = ['1', '00:00:01,000 --> 00:00:02,000', 'Hello', '', '', '2', '00:00:03,000 --> 00:00:04,000', 'World', ''].join(eol);

    expect(parseSrt(content)).toEqual([
      { index: 1, startMs: 1000, endMs: 2000, text: 'Hello' },
      { index: 2, startMs: 3000, endMs: 4000, text: 'World' }
    ]);
  });
});
