/**
 * Rules shared by the plan form and the plan cards a clinic picks from at
 * signup, so both read a plan's duration options the same way.
 */

export const DUPLICATE_DURATION_MESSAGE =
  "This duration is already added. Each duration can appear only once per plan.";

/** Durations (in months) that appear on more than one option. */
export function findDuplicateDurations(
  options: ReadonlyArray<{ duration: number }>,
): Set<number> {
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  for (const option of options) {
    if (seen.has(option.duration)) {
      duplicates.add(option.duration);
    }
    seen.add(option.duration);
  }
  return duplicates;
}

/** Whether a server error is the duplicate-duration rejection. */
export function isDuplicateDurationError(message: string | null | undefined): boolean {
  return /is added more than once/i.test(message ?? "");
}

/**
 * The lowest monthly price across a plan's durations - what a plan card
 * advertises, since a longer commitment is usually cheaper per month.
 * Falls back when the plan has no usable option.
 */
export function lowestMonthlyPrice(
  options: ReadonlyArray<{ pricePerMonth: number }>,
  fallback = 0,
): number {
  const prices = options
    .map((option) => Number(option.pricePerMonth))
    .filter((price) => Number.isFinite(price) && price >= 0);
  return prices.length > 0 ? Math.min(...prices) : fallback;
}

/** Whether the monthly price depends on the duration chosen. */
export function hasVaryingMonthlyPrice(
  options: ReadonlyArray<{ pricePerMonth: number }>,
): boolean {
  return new Set(options.map((option) => Number(option.pricePerMonth))).size > 1;
}
