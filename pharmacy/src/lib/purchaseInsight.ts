/**
 * `GET pharmacy/medicines/:id/purchase-insight`: an item as a purchase entry
 * needs it. Receipt quantities and rates are per purchase pack, MRP per loose
 * unit, stock in loose units. Rates are missing for a user without costs.
 */

export interface PurchaseInsightReceipt {
  receiptId: string;
  receiptCode: string;
  receiptDate: string | null;
  supplierId: string | null;
  supplierName: string | null;
  supplierInvoiceNo: string | null;
  batchNo: string | null;
  expiryDate: string | null;
  chargedQty: number;
  freeQty: number;
  billRate?: number | null;
  unitPrice?: number;
  discountPercent: number | null;
  schemePercent: number | null;
  mrp: number | null;
}

export interface PurchaseInsight {
  medicineId: string;
  medicineName: string;
  salesUnitLabel: string | null;
  purchaseUnitLabel: string | null;
  unitsPerPurchaseUnit: number;
  lastPurchases: PurchaseInsightReceipt[];
  rateChangePercent?: number | null;
  stock: {
    onHand: number;
    minStockLevel: number;
    maxStockLevel: number;
    reorderLevel: number;
    pendingOrderQty: number;
    belowMinimum: boolean;
  };
  batches: Array<{
    batchNo: string;
    expiryDate: string | null;
    stockQty: number;
    status: string;
    expired: boolean;
    nearExpiry: boolean;
  }>;
  nearExpiryDays: number;
  nearExpiryQty: number;
}

/** The rate a receipt was bought at: the bill's PTR, else what was paid. Null when hidden. */
export function receiptRate(row: PurchaseInsightReceipt): number | null {
  if (row.billRate !== undefined && row.billRate !== null && row.billRate > 0) return row.billRate;
  return row.unitPrice === undefined ? null : row.unitPrice;
}

/**
 * How the rate being keyed compares with the last purchase, or null when
 * there is nothing to compare: "12.5% above last" / "4% below last".
 */
export function rateAgainstLast(rate: number, last: PurchaseInsightReceipt | undefined): string | null {
  const previous = last ? receiptRate(last) : null;
  if (!previous || !(rate > 0)) return null;
  const change = Math.round(((rate - previous) / previous) * 1000) / 10;
  if (change === 0) return 'Same as last purchase';
  return `${Math.abs(change)}% ${change > 0 ? 'above' : 'below'} last purchase`;
}
