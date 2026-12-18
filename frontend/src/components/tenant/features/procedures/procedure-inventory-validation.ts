/**
 * Field rules shared by the procedure inventory forms (supplier, consumable).
 * Kept free of React so they can be unit-tested.
 */

/**
 * A supplier phone: an Indian number of 10 digits, optionally with +91 / 91
 * in front. Spaces and hyphens between digits are allowed; letters are not.
 * Mirrors the API's `IsIndiaPhoneNumber` + digits-only rule.
 */
export function isValidSupplierPhone(value: string): boolean {
  const compact = value.trim().replace(/[\s-]/g, "");
  return /^(\+?91)?\d{10}$/.test(compact);
}

/**
 * Minimum stock may not exceed maximum stock. A maximum of 0 (or blank) means
 * "no maximum set", which is what the form defaults to.
 */
export function isStockRangeValid(min: string, max: string): boolean {
  const minValue = Number(min === "" ? 0 : min);
  const maxValue = Number(max === "" ? 0 : max);
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
    return true; // the per-field rule reports bad numbers
  }
  return maxValue === 0 || minValue <= maxValue;
}
