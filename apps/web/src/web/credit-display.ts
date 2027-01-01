import { formatGatewayCreditAmount, formatGatewayCredits } from '../features/account/billing-display.js';

export function formatWebCreditQuoteCeil(credits: number): string {
  return formatGatewayCreditAmount(credits);
}

export function formatWebCreditBalanceFloor(credits: number): string {
  return formatGatewayCredits(String(Math.round(credits * 1_000_000)));
}
