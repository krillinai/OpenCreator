import { expect, it } from 'vitest';
import { formatWebCreditBalanceFloor, formatWebCreditQuoteCeil } from './credit-display.js';

it.each([
  [360.714285, '360.8', '360.7'],
  [360.69, '360.7', '360.6'],
  [3.96, '4', '3.9'],
  [3.4, '3.4', '3.4'],
  [3.400000000000001, '3.4', '3.4'],
  [12, '12', '12'],
  [0.000001, '0.1', '<0.1'],
  [0.1, '0.1', '0.1'],
  [0, '0', '0']
] as const)('rounds a Web quote up and the available balance down for %s credits', (credits, quote, balance) => {
  expect(formatWebCreditQuoteCeil(credits)).toBe(quote);
  expect(formatWebCreditBalanceFloor(credits)).toBe(balance);
});
