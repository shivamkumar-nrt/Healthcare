/**
 * The two reconciliation registers: the sales payments register
 * (`GET pharmacy/pos/payments`, `…/summary`) and the purchase three-way match
 * (`GET pharmacy/reports/purchase-checking`).
 *
 * Typed against `backend/src/modules-tenant/pharmacy/pharmacy-reconciliation.controller.ts`
 * and the pure modules it answers from (`pharmacy.sales-payments.ts`,
 * `pharmacy.purchase-matching.ts`). Reads throw, so a screen can say it failed
 * rather than show an empty register that looks like a quiet day.
 */

import { apiGet, type QueryValue, toQueryString } from '../http';

const P = '/pharmacy';

// ---------------------------------------------------------------------------
// Sales payments register
// ---------------------------------------------------------------------------

/**
 * `PHARMACY_POS_PAYMENT_METHODS` (backend entities/pharmacy.constants.ts).
 * `Online` is money taken through a payment link, never the drawer.
 */
export const PAYMENT_METHODS = ['Cash', 'Card', 'UPI', 'Online'] as const;
/** `PHARMACY_POS_TENDER_ENTRY_TYPES` (backend PharmacyPosSalePayment.entity.ts). */
/** A tender's three types, and the refund paid on a return (a credit note). */
export const PAYMENT_ENTRY_TYPES = ['Sale', 'Collection', 'Refund', 'Return refund'] as const;

/** The most rows one register call returns (`@Max(500)`, as `pos/sales`). */
export const PAYMENTS_LIST_LIMIT = 500;

/** `PaymentRegisterRow`: one tender. `amount` is signed, out is negative. */
export interface PaymentRow {
  id: string;
  saleId: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  collectedOn: string | null;
  paymentDate: string | null;
  method: string;
  amount: number;
  collected: number;
  refunded: number;
  entryType: string;
  referenceNo: string | null;
  saleKind: string;
  branchId: string | null;
  branchName: string | null;
  pharmacyId: string | null;
  pharmacyName: string | null;
  operatorId: string | null;
  operatorName: string;
  customerName: string | null;
}

export interface PaymentTotals {
  /** Every row, money in and out. */
  count: number;
  /** Rows that only paid money back; included in `count`. Absent on servers before 2 Nov. */
  refundCount?: number;
  collected: number;
  refunded: number;
  net: number;
}

/** `PosPaymentsSummaryReport` (backend dto/sales-payments.dto.ts). */
export interface PaymentsSummary {
  period: { from: string; to: string };
  truncated: boolean;
  byMethod: Array<{ method: string } & PaymentTotals>;
  byEntryType: Array<{ entryType: string } & PaymentTotals>;
  byOperator: Array<{ operatorId: string | null; operatorName: string } & PaymentTotals>;
  totals: PaymentTotals;
}

export interface PaymentsFilter {
  dateFrom?: string;
  dateTo?: string;
  method?: string;
  entryType?: string;
  operatorId?: string;
  branchId?: string;
  pharmacyId?: string;
}

export interface PaymentsListQuery extends PaymentsFilter {
  sortBy?: 'date' | 'amount';
  sortOrder?: 'ASC' | 'DESC';
  limit?: number;
}

// ---------------------------------------------------------------------------
// Purchase three-way match
// ---------------------------------------------------------------------------

/** `PURCHASE_MATCH_STATUSES` (backend pharmacy.purchase-matching.ts). */
export const PURCHASE_MATCH_STATUSES = [
  'matched',
  'unbilled',
  'overBilled',
  'underBilled',
  'billWithoutReceipt',
  'partiallyReceived',
  'noInvoiceNo',
] as const;
export type PurchaseMatchStatus = (typeof PURCHASE_MATCH_STATUSES)[number];

export interface PurchaseMatchLine {
  purchaseOrderId: string | null;
  medicineId: string;
  medicineName: string;
  /** Pack name the quantities are counted in ("Strip"); null if unknown. */
  purchaseUnitLabel: string | null;
  /** The loose unit in that pack ("Tablet"), and how many it holds. */
  salesUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  orderedQty: number;
  receivedQty: number;
  freeQty: number;
  poRate: number | null;
  grnRate: number | null;
  gstPercent: number | null;
  receivedAmount: number;
  expectedTax: number | null;
  taxUnverifiable: boolean;
  variance: { qty: number; rate: number | null; amount: number | null };
  rateFlag: boolean;
}

export interface PurchaseMatchRow {
  key: string;
  supplierId: string;
  supplierName: string;
  date: string | null;
  purchaseOrderId: string | null;
  poCode: string | null;
  purchaseOrderIds: string[];
  grnIds: string[];
  grnCodes: string[];
  billId: string | null;
  billCode: string | null;
  supplierBillNo: string | null;
  billIds: string[];
  billCodes: string[];
  status: PurchaseMatchStatus;
  poValue: number;
  receivedValue: number;
  billedTaxable: number;
  billedTax: number;
  expectedTax: number;
  billedTotal: number;
  taxUnverifiable: boolean;
  unbilledGrnCodes: string[];
  variance: { qty: number; rate: number; tax: number | null; amount: number };
  lines: PurchaseMatchLine[];
}

/** `PurchaseCheckingReport` (backend dto/purchase-checking.dto.ts). */
export interface PurchaseChecking {
  period: { from: string; to: string };
  tolerance: { percent: number; amount: number };
  rows: PurchaseMatchRow[];
  matchedRowCount: number;
  totals: {
    documents: number;
    byStatus: Record<PurchaseMatchStatus, number>;
    receivedValue: number;
    billedTaxable: number;
    varianceAmount: number;
  };
  truncated: boolean;
}

export interface PurchaseCheckingQuery {
  dateFrom?: string;
  dateTo?: string;
  supplierId?: string;
  status?: PurchaseMatchStatus;
  tolerancePercent?: number;
  toleranceAmount?: number;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

export const reconciliationApi = {
  /** Newest first by default; capped at `limit` (max 500). */
  async listPayments(params: PaymentsListQuery = {}): Promise<PaymentRow[]> {
    const rows = await apiGet<PaymentRow[] | null>(`${P}/pos/payments${toQueryString(params as Record<string, QueryValue>)}`);
    return Array.isArray(rows) ? rows : [];
  },

  /** Totals of the whole filtered set, from the same sign rule as the rows. */
  paymentsSummary(params: PaymentsFilter = {}): Promise<PaymentsSummary> {
    return apiGet<PaymentsSummary>(`${P}/pos/payments/summary${toQueryString(params as Record<string, QueryValue>)}`);
  },

  purchaseChecking(params: PurchaseCheckingQuery = {}): Promise<PurchaseChecking> {
    return apiGet<PurchaseChecking>(`${P}/reports/purchase-checking${toQueryString(params as Record<string, QueryValue>)}`);
  },
};
