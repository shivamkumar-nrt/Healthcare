/**
 * A line discount typed in rupees. The bill (and the API) keep a line's
 * discount as a percentage of its gross, so rupees are turned into that
 * percentage and shown back from it.
 */

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

/** The line's own discount in rupees: its gross times its discount percent. */
export function lineDiscountAmount(line: { mrpTotal: number; discountPercent: number }): number {
  return round2((Number(line.mrpTotal) || 0) * ((Number(line.discountPercent) || 0) / 100));
}

/**
 * The percentage that takes `amount` off a line worth `gross`, kept to four
 * places so it turns back into the same rupees. Never below 0 or above 100.
 */
export function discountPercentForAmount(amount: number, gross: number): number {
  const rupees = Number(amount) || 0;
  const worth = Number(gross) || 0;
  if (worth <= 0 || rupees <= 0) return 0;
  const percent = Math.round((rupees / worth) * 100 * 10000) / 10000;
  return Math.min(100, Math.max(0, percent));
}
