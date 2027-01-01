import { expect, it } from 'vitest';
import { formatGatewayCreditAmount, formatGatewayCredits } from './billing-display.js';

it.each([
  ['0', '0'], ['1', '<0.1'], ['99999', '<0.1'], ['100000', '0.1'], ['360690000', '360.6'],
  ['12000000', '12'], ['999999999999999999999', '999999999999999.9'], ['oops', '?']
])('truncates %s microcredits without overstating the balance', (units, expected) => {
  expect(formatGatewayCredits(units)).toBe(expected);
});

it.each([[3.4, '3.4'], [72.142857, '72.2'], [12, '12'], [0.000001, '0.1'], [NaN, '?']] as const)(
  'rounds unit rate %s up to a tenth', (amount, expected) => expect(formatGatewayCreditAmount(amount)).toBe(expected));
