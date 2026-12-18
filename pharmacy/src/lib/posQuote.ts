/**
 * The bill as the server prices it.
 *
 * The counter's own arithmetic (`priceLine` / `totalsFor`) is an instant
 * preview, and it cannot be more than that: the server charges the tax
 * master's dated rate rather than the item's `gstPercent`, rounds every line
 * to the paisa, and follows the branch's GST profile - none of which a role
 * without inventory rights can even read. `POST pharmacy/pos/quote` runs the
 * checkout pricing path and saves nothing; these helpers put its answer on the
 * screen in the shapes the counter already renders.
 */

import type { BilledItem, CartTotals } from './posTypes';

export interface PosQuoteLine {
  index: number;
  medicineId: string;
  qty: number;
  unitPrice: number;
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  ratePercent: number;
  cgst: number;
  sgst: number;
  igst: number;
  cessAmount: number;
  taxAmount: number;
  lineTotal: number;
}

/** `POST pharmacy/pos/quote`. */
export interface PosQuote {
  lines: PosQuoteLine[];
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cessAmount: number;
  taxAmount: number;
  subTotal: number;
  roundOff: number;
  deliveryCharge: number;
  totalAmount: number;
  itemCount: number;
  isInterState: boolean;
  priceIncludesGst: boolean;
  roundToRupee: boolean;
  invoiceDate: string;
}

export interface PosQuoteRequest {
  items: Array<{ medicineId: string; qty: number; discountPercent?: number; batchId?: string }>;
  /** The whole-bill discount, on top of each line's own. */
  discountPercent?: number;
  branchId?: string;
}

/** What the server is asked to price for this cart. */
export function quoteRequestFor(
  items: BilledItem[],
  branchId?: string | null,
  billDiscountPercent = 0,
): PosQuoteRequest {
  return {
    items: items.map((item) => ({
      medicineId: item.batch.medicineId,
      qty: item.quantity,
      ...(item.discountPercent ? { discountPercent: item.discountPercent } : {}),
      // The batch prices the line: an older batch can carry a lower MRP.
      ...(item.batch.batchId ? { batchId: item.batch.batchId } : {}),
    })),
    ...(billDiscountPercent ? { discountPercent: billDiscountPercent } : {}),
    ...(branchId ? { branchId } : {}),
  };
}

/**
 * A stable key for "this exact cart". A quote only describes the cart it was
 * asked about; one that comes back after the operator changed a quantity is
 * for a bill that no longer exists and must not be shown.
 */
export function quoteKey(request: PosQuoteRequest): string {
  return JSON.stringify(request);
}

/** The server's figures in the shape the totals panel reads. */
export function quoteToCartTotals(quote: PosQuote, items: BilledItem[]): CartTotals {
  return {
    grossMrpTotal: quote.grossAmount,
    discountTotal: quote.discountAmount,
    taxableValue: quote.taxableValue,
    // The counter sends no buyer GSTIN, so its bills are intra-state and the
    // server charges the two halves; they are shown exactly as charged.
    cgstTotal: quote.cgst,
    sgstTotal: quote.sgst,
    netBeforeRound: quote.subTotal,
    netPayableTotal: quote.totalAmount,
    roundOff: quote.roundOff,
    totalUnits: items.reduce((sum, item) => sum + item.quantity, 0),
    lineCount: items.length,
  };
}

/** Each cart line carrying the server's own figures for it. */
export function applyQuoteToLines(items: BilledItem[], quote: PosQuote): BilledItem[] {
  const byIndex = new Map(quote.lines.map((line) => [line.index, line]));
  return items.map((item, index) => {
    const line = byIndex.get(index);
    if (!line || line.medicineId !== item.batch.medicineId) return item;
    return {
      ...item,
      unitPrice: line.unitPrice,
      mrpTotal: line.grossAmount,
      taxableValue: line.taxableValue,
      cgstAmount: line.cgst,
      sgstAmount: line.sgst,
      netAmount: line.lineTotal,
    };
  });
}
