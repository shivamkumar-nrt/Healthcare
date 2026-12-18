/**
 * Supplier credit terms: reading the two number fields on the supplier form
 * and saying, on an order, when it would take a supplier past their limit.
 *
 * The limit is advisory. The API reports a breach and never refuses one, so
 * the purchase desk sees the warning and decides.
 */

import { money } from './format';
import type { SupplierCreditExposure } from './pharmacyApi';

export type CreditFieldResult =
  | { ok: true; value: number | null | undefined }
  | { ok: false; error: string };

/**
 * One credit field as typed. Blank means "leave it": on a new supplier it is
 * simply not sent, but on an edit a value that was there and has been cleared
 * goes out as null, so the clinic can remove a limit as well as set one.
 */
export function readCreditField(
  text: string,
  previous: number | string | null | undefined,
  kind: 'days' | 'amount',
): CreditFieldResult {
  const trimmed = text.trim();
  if (!trimmed) {
    const hadValue = previous !== null && previous !== undefined && previous !== '';
    return { ok: true, value: hadValue ? null : undefined };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    return {
      ok: false,
      error: kind === 'days' ? 'Credit days must be 0 or more.' : 'Credit limit must be 0 or more.',
    };
  }
  if (kind === 'days' && !Number.isInteger(value)) {
    return { ok: false, error: 'Credit days must be a whole number.' };
  }
  return { ok: true, value: kind === 'amount' ? Math.round(value * 100) / 100 : value };
}

/** The value a stored figure shows as in the form: blank when none was set. */
export function creditFieldText(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : '';
}

/** A warning when this order takes the supplier past their limit, else null. */
export function creditBreachMessage(exposure: SupplierCreditExposure | null): string | null {
  if (!exposure || !exposure.wouldBreach || exposure.creditLimit === null) return null;
  const headroom = exposure.headroom ?? 0;
  return headroom > 0
    ? `${exposure.supplierName} has a credit limit of ${money(exposure.creditLimit)}: ${money(exposure.outstanding)} is already owed, so only ${money(headroom)} is left before this order.`
    : `${exposure.supplierName} is already at or over their credit limit of ${money(exposure.creditLimit)} (${money(exposure.outstanding)} owed).`;
}
