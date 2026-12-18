/**
 * Things the counter sends that have to match what the API accepts.
 */

import type { SellableBatch } from './posTypes';

type BatchFacts = Pick<
  SellableBatch,
  'medicineId' | 'batchId' | 'expiryDateIso' | 'stockQuantity' | 'isExpired'
>;

/**
 * How many sellable batches of the same medicine expire sooner than `picked`.
 *
 * The API's own test for a FEFO override: more than zero, and it refuses the
 * line unless a reason comes with it. No screen could give one, so choosing
 * any batch but the top one ended the sale in "Select an override reason".
 */
export function soonerExpiringCount(
  candidates: ReadonlyArray<BatchFacts>,
  picked: Pick<SellableBatch, 'medicineId' | 'batchId' | 'expiryDateIso'>,
): number {
  const pickedExpiry = picked.expiryDateIso;
  if (!pickedExpiry) return 0;
  return candidates.filter(
    (candidate) =>
      candidate.medicineId === picked.medicineId &&
      candidate.batchId !== null &&
      candidate.batchId !== picked.batchId &&
      candidate.stockQuantity > 0 &&
      !candidate.isExpired &&
      candidate.expiryDateIso !== null &&
      candidate.expiryDateIso < pickedExpiry,
  ).length;
}

/**
 * The same count for a batch chosen from one medicine's batch list, as the
 * transfer and adjustment screens hold it.
 */
export function soonerExpiringInList(
  medicineId: string,
  batches: ReadonlyArray<{
    id: string;
    expiryDate?: string | null;
    availableQty?: number | string | null;
    isExpired?: boolean | null;
  }>,
  batchId: string,
): number {
  const facts = batches.map((batch) => ({
    medicineId,
    batchId: batch.id,
    expiryDateIso: batch.expiryDate ?? null,
    stockQuantity: Number(batch.availableQty ?? 0),
    isExpired: Boolean(batch.isExpired),
  }));
  const picked = facts.find((fact) => fact.batchId === batchId);
  return picked ? soonerExpiringCount(facts, picked) : 0;
}

/**
 * The deepest discount on the bill, which is what an approver must be allowed.
 *
 * The approver list is answered for a percentage: asked without one, the API
 * treats it as 0% and returns nobody, so the approval dialog had an empty
 * picker and a discount past the cap could never be authorised.
 */
export function deepestDiscount(items: ReadonlyArray<{ discountPercent?: number | null }>): number {
  return items.reduce((deepest, item) => {
    const percent = Number(item.discountPercent ?? 0);
    return Number.isFinite(percent) && percent > deepest ? percent : deepest;
  }, 0);
}

/**
 * A checkout payload cut to what the held-bill route accepts.
 *
 * The API refuses fields it does not know, and a held bill takes no wallet
 * amount: nothing is paid yet, so no advance is applied until the bill is
 * recalled and settled. Sent anyway, it turned Hold into a 400 whenever wallet
 * mode was on. The remark does travel, so it reaches the invoice after Recall.
 */
export function toHeldBillPayload<T extends { notes?: unknown; walletAmount?: unknown }>(
  payload: T,
): Omit<T, 'walletAmount'> {
  const held = { ...payload };
  delete held.walletAmount;
  return held;
}

/** A mobile number as the API keys a customer on: digits only. */
export function mobileDigits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/**
 * Whether this bill may leave money owing, and if not, what to tell the
 * operator.
 *
 * A registered patient always may (the Khata ledger follows them). A walk-in
 * only where the clinic has switched that on, and then only with a mobile
 * number: the ledger keys a walk-in's dues by mobile, and a due with no way to
 * reach the customer is a write-off waiting to happen. The API applies the
 * same rule; this stops the counter before it asks.
 */
export function dueAllowance(
  customer: { patientId?: string | null; phone?: string | null },
  allowWalkInDue: boolean,
): { allowed: true } | { allowed: false; reason: string } {
  if (customer.patientId) return { allowed: true };
  if (!allowWalkInDue) {
    return {
      allowed: false,
      reason:
        'Only a registered patient can leave an amount due. A stock manager can allow walk-ins in Settings → Counter.',
    };
  }
  if (mobileDigits(customer.phone).length < 10) {
    return {
      allowed: false,
      reason: "Enter the customer's 10-digit mobile number to bill a walk-in with an amount due.",
    };
  }
  return { allowed: true };
}

/**
 * The most a cart line may take from its batch.
 *
 * Normally what the batch holds here. Where the clinic sells beyond stock the
 * shelf count is not a limit — the batch goes negative until the next receipt
 * — so only a sanity ceiling applies.
 */
export const OVERSELL_CEILING = 9999;

export function maxLineQty(stockQuantity: number, allowNegativeStock: boolean): number {
  if (allowNegativeStock) return OVERSELL_CEILING;
  return Math.max(0, Math.trunc(stockQuantity));
}

/** How far below zero a line takes its batch, for the note on the line. */
export function shortfallAfterSale(stockQuantity: number, qty: number): number {
  return Math.max(0, Math.trunc(qty) - Math.max(0, Math.trunc(stockQuantity)));
}

/**
 * Why a saved bill can't be edited here, or null when it can.
 *
 * The API refuses the same cases; saying so on the button spares the operator
 * a round trip and names the way out. A bill with returns is already split
 * across credit notes, and a bill from an earlier month is in a GST return
 * that may be filed — both are corrected with a return, not an edit. A paid
 * bill needs the refund permission as well, since an edit can hand money back.
 */
/**
 * Why a bill cannot be cancelled from the counter, or null when it can.
 *
 * Cancelling hands money back, so it needs the refund permission. The server
 * also keeps it inside the return window; that is said when it refuses.
 */
export function billCancelBlock(
  sale: { kind?: string | null; cancelledAt?: string | null },
  options: { canCancel: boolean },
): string | null {
  if (sale.kind && sale.kind !== 'Sale') return 'Only a sale can be cancelled.';
  if (sale.cancelledAt) return 'This bill is already cancelled.';
  if (!options.canCancel) return 'Cancelling a bill needs Pharmacy Billing → Refund.';
  return null;
}

/**
 * What cancelling does to the money, for the confirmation. Exact only for a
 * bill with no return yet; after a return the note covers what is left.
 */
export function cancelMoney(sale: {
  totalAmount: number | string;
  dueAmount?: number | string | null;
  hasCreditNotes?: boolean | null;
}): { refund: number; dueCleared: number } | null {
  if (sale.hasCreditNotes) return null;
  const total = Number(sale.totalAmount) || 0;
  const due = Math.max(0, Number(sale.dueAmount ?? 0) || 0);
  return { refund: Math.max(0, Math.round((total - due) * 100) / 100), dueCleared: due };
}

export function billEditBlock(
  sale: {
    kind?: string | null;
    hasCreditNotes?: boolean | null;
    paymentStatus?: string | null;
    invoiceDate?: string | null;
    createdAt?: string | null;
  },
  options: { canEditPaid: boolean; paidHelp: string; now?: Date },
): string | null {
  if (sale.kind && sale.kind !== 'Sale') return 'Only a sale can be edited.';
  if (sale.hasCreditNotes) return 'This bill has returns — raise a return instead.';
  const billed = sale.invoiceDate ?? sale.createdAt ?? null;
  if (billed) {
    const now = options.now ?? new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const billedDate = new Date(billed.length === 10 ? `${billed}T00:00:00` : billed);
    const billMonth = `${billedDate.getFullYear()}-${String(billedDate.getMonth() + 1).padStart(2, '0')}`;
    if (!Number.isNaN(billedDate.getTime()) && billMonth !== thisMonth) {
      return 'Bills from an earlier GST month cannot be edited — raise a return instead.';
    }
  }
  if (sale.paymentStatus === 'Paid' && !options.canEditPaid) return options.paidHelp;
  return null;
}

/**
 * The line under the counter's Customer name box. A walk-in needs no patient
 * record: whatever is typed there is the name on the bill (QA Pharmacy #4
 * asked how to do it). Nothing once a registered patient is picked.
 */
export function customerNameHint(customer: { name: string; isPatientPicked: boolean }): string | null {
  if (customer.isPatientPicked) return null;
  const name = customer.name.trim().toUpperCase();
  return name
    ? `Bills as walk-in ${name} - printed on the invoice.`
    : 'Walk-in? Type the name (and mobile) - no registration needed.';
}
