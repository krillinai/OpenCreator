export function formatWebCreditQuoteCeil(credits: number): string {
  const microUnits = Math.round(credits * 1_000_000);
  return String(Math.ceil(microUnits / 100_000) / 10);
}

export function formatWebCreditBalanceFloor(credits: number): string {
  const microUnits = Math.round(credits * 1_000_000);
  if (microUnits > 0 && microUnits < 100_000) return '<0.1';
  return String(Math.floor(microUnits / 100_000) / 10);
}
