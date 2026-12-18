/**
 * Money is always integer minor units (satang for THB). Never JS floating point for ledger math.
 * Values are kept within Number.MAX_SAFE_INTEGER and Postgres INT range for MVP (see ADR-0004).
 */
export const MAX_MINOR = 2_000_000_000;

export function assertMinor(v: number, label = "amount"): number {
  if (!Number.isSafeInteger(v) || v < 0 || v > MAX_MINOR) throw new RangeError(`${label} must be an integer in [0, ${MAX_MINOR}] minor units`);
  return v;
}

export function addMinor(...vals: number[]): number {
  let total = 0;
  for (const v of vals) total += assertMinor(v);
  return assertMinor(total, "sum");
}

/** Parse a decimal major-unit string like "12.34" into minor units without floats. */
export function parseMajorToMinor(s: string, decimals = 2): number {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s.trim());
  if (!m) throw new RangeError(`invalid decimal amount: ${s}`);
  const frac = (m[2] ?? "").padEnd(decimals, "0");
  if (frac.length > decimals) throw new RangeError(`too many decimal places: ${s}`);
  return assertMinor(Number(BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt(frac || "0")));
}

export function formatMinor(v: number, currency = "THB", decimals = 2): string {
  const neg = v < 0;
  const abs = BigInt(Math.abs(v));
  const base = 10n ** BigInt(decimals);
  const whole = (abs / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (abs % base).toString().padStart(decimals, "0");
  return `${neg ? "-" : ""}${whole}.${frac} ${currency}`;
}

/** Integer percent (floor) of used vs cap; cap 0 with usage > 0 is 100. */
export function percentUsed(used: number, cap: number): number {
  if (cap <= 0) return used > 0 ? 100 : 0;
  return Number((BigInt(used) * 100n) / BigInt(cap));
}
