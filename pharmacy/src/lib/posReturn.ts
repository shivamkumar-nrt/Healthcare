/**
 * Sales-return arithmetic for the counter.
 *
 * A return is credited at what the customer actually paid for the line — the
 * sold price, net of the line's discount, with its GST — not at MRP and not at
 * today's price. The server works the credit note out the same way, from the
 * stored sale line (returned share of the line's taxable value and tax); this
 * is the preview the operator reads out before raising it.
 */

import { money } from './format';
import type { CreditNoteRefundMethod, ReturnCondition } from './pharmacyApi';

export interface ReturnableLine {
  id: string;
  qty: number;
  totalAmount: number;
  returnedQty?: number;
  taxableValue?: number;
}

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * What a line's condition starts at: Expired once its batch is past expiry
 * (it cannot go back on the shelf), Saleable otherwise. The operator can
 * change it either way.
 */
export function defaultReturnCondition(
  expiryDate: string | null | undefined,
  today: string = new Date().toISOString().slice(0, 10),
): ReturnCondition {
  const expiry = String(expiryDate ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry <= today ? 'Expired' : 'Saleable';
}

/** What is left to return on a line after earlier credit notes. */
export function returnableQty(line: ReturnableLine): number {
  return Math.max(0, Math.trunc(line.qty) - Math.trunc(line.returnedQty ?? 0));
}

/** A typed return quantity held to 0…returnable, whole units only. */
export function clampReturnQty(line: ReturnableLine, value: unknown): number {
  const typed = Math.trunc(Number(value));
  if (!Number.isFinite(typed) || typed <= 0) return 0;
  return Math.min(typed, returnableQty(line));
}

/** One unit's credit: the line's paid total spread over what was sold. */
export function unitReturnValue(line: ReturnableLine): number {
  return line.qty > 0 ? Number(line.totalAmount) / line.qty : 0;
}

export interface ReturnTotals {
  units: number;
  lines: number;
  /** Credit including GST, per line rounded to the paisa as the server does. */
  total: number;
  /** The taxable part, when the lines carry it. */
  taxable: number | null;
}

export function returnTotals(
  lines: readonly ReturnableLine[],
  qtyById: Readonly<Record<string, number>>,
): ReturnTotals {
  let units = 0;
  let count = 0;
  let total = 0;
  let taxable = 0;
  let hasTaxable = true;
  for (const line of lines) {
    const qty = clampReturnQty(line, qtyById[line.id] ?? 0);
    if (qty <= 0) continue;
    const share = qty / line.qty;
    units += qty;
    count += 1;
    total += round2(Number(line.totalAmount) * share);
    if (line.taxableValue === undefined) hasTaxable = false;
    else taxable += round2(Number(line.taxableValue) * share);
  }
  return {
    units,
    lines: count,
    total: round2(total),
    taxable: hasTaxable ? round2(taxable) : null,
  };
}

/**
 * The ways this bill's credit can go back.
 *
 * "Adjust against due" only when the bill still owes something — it takes the
 * credit off what is owed instead of handing cash back over a bill that was
 * never paid. The wallet only for a registered patient: a walk-in has none.
 */
export function refundMethodsFor(sale: {
  dueAmount?: number | null;
  patientId?: string | null;
}): CreditNoteRefundMethod[] {
  const methods: CreditNoteRefundMethod[] = [];
  if (Number(sale.dueAmount ?? 0) > 0) methods.push('Adjust against due');
  methods.push('Cash', 'UPI', 'Card');
  if (sale.patientId) methods.push('Wallet');
  return methods;
}

/** How a credit splits between what the bill owes and what is handed back. */
export function dueAdjustment(credit: number, due: number): { adjusted: number; remainder: number } {
  const adjusted = round2(Math.min(Math.max(0, credit), Math.max(0, due)));
  return { adjusted, remainder: round2(Math.max(0, credit - adjusted)) };
}

/**
 * The register's "paid back" line, or null when nothing was handed back.
 *
 * It names how the money went whenever the note's own method does not already
 * say so: a return set off against the bill's due reads "Adjust against due",
 * and the rest went back by UPI or cash, which only its payouts record.
 */
export function paidBackText(note: {
  refundedAmount?: number | null;
  refundMethod?: string | null;
  paidBackMethods?: readonly string[] | null;
}): string | null {
  const refunded = Number(note.refundedAmount ?? 0);
  if (!(refunded > 0)) return null;
  const methods = (note.paidBackMethods ?? []).filter((method) => method.trim());
  const saidAlready = methods.length === 1 && methods[0] === note.refundMethod;
  return methods.length && !saidAlready
    ? `${money(refunded)} paid back by ${methods.join(' + ')}`
    : `${money(refunded)} paid back`;
}
