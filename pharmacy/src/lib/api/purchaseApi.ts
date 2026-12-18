/**
 * The purchase documents: orders, goods receipts, supplier bills and payments,
 * the payables reports, and the purchase importers.
 *
 * `pharmacyApi.ts` already names most of these routes, but several of its
 * methods were written before the screens existed and do not match the wire:
 * `listGoodsReceipts` reads the register as a paginated list when the API
 * answers with one object (`{ rows, totalCount, … }`), so it always came back
 * empty; and the "safe" readers turn a refusal into an empty table that looks
 * like a real answer. These are typed against the controller and service as
 * they are (`backend/src/modules-tenant/pharmacy/pharmacy.controller.ts`), and
 * the reads throw so a screen can say it failed.
 */

import {
  ApiError,
  apiDownloadBase64,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  apiPut,
  buildApiUrl,
  failureMessage,
  NETWORK_UNREACHABLE_MESSAGE,
  type ApiEnvelope,
  type Paginated,
  type QueryValue,
  toQueryString,
} from '../http';
import type { PurchaseOrder } from '../pharmacyApi';

const P = '/pharmacy';

type Query = Record<string, QueryValue>;

// ---------------------------------------------------------------------------
// Vocabulary (mirrors backend/src/entities/pharmacy.constants.ts)
// ---------------------------------------------------------------------------

export const PURCHASE_ORDER_STATUSES = [
  'Draft',
  'Ordered',
  'Partially Received',
  'Received',
  'Cancelled',
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export const SUPPLIER_BILL_STATUSES = ['Unpaid', 'Partially Paid', 'Paid', 'Cancelled'] as const;
export type SupplierBillStatus = (typeof SUPPLIER_BILL_STATUSES)[number];

export const SUPPLIER_PAYMENT_METHODS = ['Cash', 'Cheque', 'NEFT', 'RTGS', 'UPI', 'Adjustment'] as const;
export type SupplierPaymentMethod = (typeof SUPPLIER_PAYMENT_METHODS)[number];

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------

/** `CreatePurchaseOrderDto` / `UpdatePurchaseOrderDto` — the same body. */
export interface PurchaseOrderPayload {
  supplierId: string;
  orderDate: string;
  expectedDelivery?: string;
  notes?: string;
  items: Array<{ medicineId: string; qty: number; unitPrice: number; gstPercent?: number }>;
}

/** `ReceivePurchaseOrderItemDto` — exactly its fields; the API refuses any other. */
export interface ReceiveLinePayload {
  itemId: string;
  receivedQty: number;
  unitPrice?: number;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  mrp?: number;
  sellingPrice?: number;
  freeQty?: number;
}

export interface ReceivePurchaseOrderPayload {
  items: ReceiveLinePayload[];
  receivedDate?: string;
  warehouseId?: string;
  supplierInvoiceNo?: string;
  supplierInvoiceDate?: string;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Goods receipts
// ---------------------------------------------------------------------------

/** One row of `GET pharmacy/goods-receipts` — `listGoodsReceipts` in the service. */
export interface GoodsReceiptRow {
  id: string;
  code: string;
  receiptDate: string;
  supplierId: string;
  supplierName: string | null;
  supplierInvoiceNo: string | null;
  supplierInvoiceDate: string | null;
  purchaseOrderId: string | null;
  purchaseOrderCode: string | null;
  chargedQty: number;
  freeQty: number;
  /** The pack the quantities are in ("Strip"); null when the lines are mixed. */
  purchaseUnitLabel?: string | null;
  totalValue: number;
  lineCount: number;
  receivedBy: string | null;
  receivedByName: string | null;
  notes: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface GoodsReceiptRegister {
  rows: GoodsReceiptRow[];
  totalCount: number;
  truncated: boolean;
  totals: { receiptCount: number; totalValue: number; freeQty: number };
  registerBeginsOn: string | null;
  coverageNote: string;
}

/** `GoodsReceiptQueryDto`. `limit` is 1–1000, default 200. */
export interface GoodsReceiptQuery {
  search?: string;
  supplierId?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}

/**
 * `GET pharmacy/goods-receipts/:id` returns the entity itself, with its
 * `supplier`, `purchaseOrder` and `items` relations. Numeric columns have no
 * transformer, so money arrives as strings: read it through `toNumber`.
 */
export interface GoodsReceiptLine {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string | null;
  batchNo: string | null;
  expiryDate: string | null;
  chargedQty: number;
  freeQty: number;
  /** What the quantities count — the item's purchase unit, e.g. "Strip". */
  purchaseUnitLabel?: string | null;
  /** Loose units in that pack; `mrp` is per loose unit. */
  unitsPerPurchaseUnit?: number;
  /** The loose unit in that pack ("Tablet"). */
  salesUnitLabel?: string | null;
  /** What one pack cost after every discount. */
  unitPrice: number | string;
  amount: number | string;
  mrp: number | string | null;
  /** The bill's own figures; null on older and purchase-order receipts. */
  billRate?: number | string | null;
  discountPercent?: number | string | null;
  schemePercent?: number | string | null;
  gstPercent?: number | string | null;
  gstAmount?: number | string | null;
}

export interface GoodsReceiptDetail {
  id: string;
  code: string;
  receiptDate: string;
  supplierId: string;
  supplierInvoiceNo: string | null;
  supplierInvoiceDate: string | null;
  purchaseOrderId: string | null;
  chargedQty: number;
  freeQty: number;
  totalValue: number | string;
  /** The bill's cash discount %, after the line discounts. */
  cashDiscountPercent?: number | string | null;
  lineCount: number;
  receivedBy: string | null;
  notes: string | null;
  createdAt?: string;
  supplier?: { id: string; name: string; gstin?: string | null } | null;
  purchaseOrder?: { id: string; code: string; status?: string } | null;
  items: GoodsReceiptLine[];
}

// ---------------------------------------------------------------------------
// Supplier bills, payments and payables
// ---------------------------------------------------------------------------

/** `SupplierBillResponseDto`. */
export interface SupplierBill {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string | null;
  supplierBillNo: string;
  billDate: string;
  dueDate: string | null;
  purchaseOrderId: string | null;
  subtotal: number;
  discountAmount: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  freightAmount: number;
  otherCharges: number;
  roundOffAmount: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  status: SupplierBillStatus | string;
  notes: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/**
 * `SupplierBillQueryDto`. `outstandingOnly` is read with `@Type(() => Boolean)`,
 * which turns the string "false" into `true` — so it is only ever sent as true.
 */
export interface SupplierBillQuery {
  supplierId?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  outstandingOnly?: boolean;
}

/** `CreateSupplierBillDto`. There is no GRN field: see `unbilledToBill`. */
export interface SupplierBillPayload {
  supplierId: string;
  supplierBillNo: string;
  billDate: string;
  dueDate?: string;
  purchaseOrderId?: string;
  subtotal: number;
  discountAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  cessAmount?: number;
  freightAmount?: number;
  otherCharges?: number;
  roundOffAmount?: number;
  notes?: string;
}

/** `CreateSupplierPaymentDto` (debit notes left out: this screen does not apply them). */
export interface SupplierPaymentPayload {
  supplierId: string;
  paymentDate: string;
  method: SupplierPaymentMethod;
  referenceNo?: string;
  /** What left the bank; 0 when debit notes alone settle the bills. */
  amount: number;
  allocations?: Array<{ billId: string; amount: number }>;
  notes?: string;
  /** Debit notes (purchase returns) settled against these bills instead of cash. */
  debitNotes?: Array<{ purchaseReturnId: string; amount: number }>;
}

/** `SupplierPaymentResponseDto`. */
export interface SupplierPaymentResult {
  id: string;
  code: string;
  supplierId: string;
  paymentDate: string;
  method: string;
  referenceNo: string | null;
  amount: number;
  creditApplied: number;
  allocatedAmount: number;
  unallocatedAmount: number;
  allocations: Array<{ billId: string; billNo: string; amount: number }>;
  notes: string | null;
}

export interface AgeingBucketRow {
  bucket: 'notDue' | 'days1To30' | 'days31To60' | 'days61To90' | 'over90';
  label: string;
  billCount: number;
  outstanding: number;
}

/** `GET pharmacy/payables/ageing` — `buildPayablesAgeing`. */
export interface PayablesAgeing {
  asOfDate: string;
  pendingReturnCredits: Array<{ supplierId: string; supplierName: string; claimedAmount: number }>;
  pendingReturnTotal: number;
  pendingReturnNote: string;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    outstanding: number;
    buckets: AgeingBucketRow[];
    oldestOverdueDays: number;
  }>;
  totals: AgeingBucketRow[];
  outstanding: number;
}

/** `GET pharmacy/payables/due-schedule` — `buildSupplierDueSchedule`. */
export interface DueSchedule {
  asOf: string;
  horizonDays: number;
  buckets: Array<{
    key: 'overdue' | 'due-now' | 'due-soon' | 'later' | 'undated';
    label: string;
    billCount: number;
    amount: number;
  }>;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    dueWithinHorizon: number;
    overdue: number;
    availableCredit: number;
    cashRequired: number;
    earliestDueDate: string | null;
    bills: Array<{
      billId: string;
      billNo: string;
      billDate: string;
      dueDate: string | null;
      outstanding: number;
      daysToDue: number | null;
    }>;
  }>;
  totals: { dueWithinHorizon: number; overdue: number; availableCredit: number; cashRequired: number };
  note: string;
}

/** One row of `GET pharmacy/payables/unbilled-receipts` — `findUnbilledReceipts`. */
export interface UnbilledReceipt {
  source: 'receipt' | 'purchase-order';
  id: string;
  code: string;
  receivedOn: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string | null;
  /** Goods value before tax. */
  value: number;
  /** The GST the bill should carry, from the order's rates; pre-fills the bill. */
  cgst: number;
  sgst: number;
  igst: number;
}

export interface UnbilledReceipts {
  rows: UnbilledReceipt[];
  totalValue: number;
  note: string;
}

/** `GET pharmacy/payables/rate-variance` — `buildRateVariance` rows. */
export interface RateVarianceRow {
  medicineId: string;
  medicineName: string;
  /** Pack name the purchase quantities are counted in ("Strip"). */
  purchaseUnitLabel: string | null;
  /** The loose unit in that pack ("Tablet"), and how many it holds. */
  salesUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  bestRate: number;
  bestSupplierName: string;
  worstRate: number;
  worstSupplierName: string;
  spread: number;
  spreadPercent: number;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    medicineId: string;
    medicineName: string;
    lastRate: number;
    lastPurchasedOn: string | null;
    quantityPurchased: number;
  }>;
}

// ---------------------------------------------------------------------------
// Importers
// ---------------------------------------------------------------------------

/** `ImportResultResponseDto`; the invoice importer adds the GRN codes it wrote. */
export interface ImportResult {
  createdCount: number;
  updatedCount: number;
  successCount: number;
  failureCount: number;
  rowErrors: Array<{ row: number; message: string }>;
  /** Rows read and deliberately left out — a service line, a negative batch. */
  skippedRows?: Array<{ row: number; message: string }>;
  receipts?: string[];
}

/**
 * Posts one file as `multipart/form-data`.
 *
 * `http.ts` only sends JSON, and these three routes read the upload with
 * `req.parts()` (`readUploadedImportFile` in the controller). The browser
 * sets the multipart boundary itself, so no Content-Type is given here. The
 * URL is relative and goes through this app's proxy like every other call,
 * which streams multipart bodies through unchanged.
 */
async function uploadFile<T>(
  endpoint: string,
  file: File,
  fields: Record<string, string | undefined> = {},
): Promise<T> {
  const form = new FormData();
  // Fields before the file: the controller drains every part either way, but
  // this is the order a reader of the request expects.
  for (const [key, value] of Object.entries(fields)) {
    if (value) form.append(key, value);
  }
  form.append('file', file, file.name);

  let response: Response;
  try {
    response = await fetch(buildApiUrl(endpoint), {
      method: 'POST',
      body: form,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(NETWORK_UNREACHABLE_MESSAGE, 0, 'NETWORK');
  }

  const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
  const body = (isJson ? await response.json().catch(() => null) : null) as
    | (ApiEnvelope<T> & { message?: unknown })
    | null;

  if (!response.ok) {
    throw new ApiError(
      failureMessage(response.status, body, `Upload failed (${response.status})`),
      response.status,
      typeof body?.error === 'string' ? body.error : null,
      body,
    );
  }
  return (body?.data ?? null) as T;
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export const purchaseDocsApi = {
  // Orders — pharmacy.controller.ts `purchase-orders*`, all under
  // `tenant:pharmacy.inventory:purchase`.
  listPurchaseOrders(params: Query = {}): Promise<Paginated<PurchaseOrder>> {
    return apiGetPaginated<PurchaseOrder>(`${P}/purchase-orders${toQueryString(params)}`);
  },

  getPurchaseOrder(id: string): Promise<PurchaseOrder> {
    return apiGet<PurchaseOrder>(`${P}/purchase-orders/${id}`);
  },

  createPurchaseOrder(payload: PurchaseOrderPayload): Promise<PurchaseOrder> {
    return apiPost<PurchaseOrder>(`${P}/purchase-orders`, payload);
  },

  updatePurchaseOrder(id: string, payload: PurchaseOrderPayload): Promise<PurchaseOrder> {
    return apiPut<PurchaseOrder>(`${P}/purchase-orders/${id}`, payload);
  },

  setPurchaseOrderStatus(id: string, status: PurchaseOrderStatus): Promise<PurchaseOrder> {
    return apiPatch<PurchaseOrder>(`${P}/purchase-orders/${id}/status`, { status });
  },

  receivePurchaseOrder(id: string, payload: ReceivePurchaseOrderPayload): Promise<PurchaseOrder> {
    return apiPost<PurchaseOrder>(`${P}/purchase-orders/${id}/receive`, payload);
  },

  /**
   * A CSV, returned base64 inside the envelope. Honours the list's `search`,
   * `filter.*` and `sortBy` (see `purchaseOrderQuery`), up to 10,000 orders.
   */
  exportPurchaseOrders(params: Record<string, string | number | string[] | undefined> = {}): Promise<string> {
    return apiDownloadBase64(
      `${P}/purchase-orders/export${toQueryString(params)}`,
      'pharmacy-purchase-orders.csv',
    );
  },

  // Goods receipts
  listGoodsReceipts(params: GoodsReceiptQuery = {}): Promise<GoodsReceiptRegister> {
    return apiGet<GoodsReceiptRegister>(
      `${P}/goods-receipts${toQueryString(params as Query)}`,
    );
  },

  getGoodsReceipt(id: string): Promise<GoodsReceiptDetail> {
    return apiGet<GoodsReceiptDetail>(`${P}/goods-receipts/${id}`);
  },

  // Supplier bills and payments
  async listSupplierBills(params: SupplierBillQuery = {}): Promise<SupplierBill[]> {
    const { outstandingOnly, ...rest } = params;
    const rows = await apiGet<SupplierBill[] | null>(
      `${P}/supplier-bills${toQueryString({ ...rest, outstandingOnly: outstandingOnly ? 'true' : undefined })}`,
    );
    return Array.isArray(rows) ? rows : [];
  },

  createSupplierBill(payload: SupplierBillPayload): Promise<SupplierBill> {
    return apiPost<SupplierBill>(`${P}/supplier-bills`, payload);
  },

  paySupplier(payload: SupplierPaymentPayload): Promise<SupplierPaymentResult> {
    return apiPost<SupplierPaymentResult>(`${P}/supplier-payments`, payload);
  },

  payablesAgeing(params: { asOfDate?: string; supplierId?: string } = {}): Promise<PayablesAgeing> {
    return apiGet<PayablesAgeing>(`${P}/payables/ageing${toQueryString(params)}`);
  },

  /** `supplierId` narrows the plan to one supplier's bills and credit. */
  dueSchedule(params: { asOfDate?: string; withinDays?: number; supplierId?: string } = {}): Promise<DueSchedule> {
    return apiGet<DueSchedule>(`${P}/payables/due-schedule${toQueryString(params)}`);
  },

  /** Takes no parameters: the service reads the latest 500 receipts and orders. */
  unbilledReceipts(): Promise<UnbilledReceipts> {
    return apiGet<UnbilledReceipts>(`${P}/payables/unbilled-receipts`);
  },

  async rateVariance(): Promise<RateVarianceRow[]> {
    const data = await apiGet<{ rows?: RateVarianceRow[] } | null>(`${P}/payables/rate-variance`);
    return data?.rows ?? [];
  },

  // Importers — CSV, XLSX or XLS, multipart.
  importGoodsReceipts(
    file: File,
    options: { supplierId?: string; warehouseId?: string; pharmacyId?: string } = {},
  ): Promise<ImportResult> {
    return uploadFile<ImportResult>(`${P}/goods-receipts/import`, file, options);
  },

  importSuppliers(file: File): Promise<ImportResult> {
    return uploadFile<ImportResult>(`${P}/suppliers/import`, file);
  },

  importSupplierBills(file: File): Promise<ImportResult> {
    return uploadFile<ImportResult>(`${P}/supplier-bills/import`, file);
  },

  /**
   * Items with their opening batches — the item template, or a billing
   * system's stock register (`tenant:pharmacy.inventory:stock`).
   */
  importItems(file: File, options: { warehouseId?: string; pharmacyId?: string } = {}): Promise<ImportResult> {
    return uploadFile<ImportResult>(`${P}/medicines/import`, file, options);
  },
};
