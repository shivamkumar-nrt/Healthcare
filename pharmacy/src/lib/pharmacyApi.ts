/**
 * Typed access to the Klinivate pharmacy API.
 *
 * Every screen calls through here rather than assembling URLs of its own, so
 * a route that moves is corrected once. Reads that a screen can survive
 * without use the "safe" variants and degrade to empty; anything that writes
 * throws, because a failed write must reach the operator.
 */

import type { StockAdjustmentRequest, StockAdjustmentRequestInput } from './stockAdjustmentRequest';
import type { PurchaseInsight } from './purchaseInsight';
import type { BatchCorrection, BatchCorrectionInput } from './batchCorrection';
import type { PosCatalogue } from './posCatalogue';
import {
  apiDelete,
  apiDownload,
  apiDownloadBase64,
  apiGet,
  apiGetPaginated,
  apiGetPaginatedSafe,
  apiGetSafe,
  apiPatch,
  apiPost,
  apiPut,
  type Paginated,
  type QueryValue,
  toQueryString,
} from './http';
import type { PosQuote, PosQuoteRequest } from './posQuote';
import type { SupplierPurchaseTerms } from './supplierTerms';

const P = '/pharmacy';

type Query = Record<string, QueryValue>;

// ---------------------------------------------------------------------------
// Shared vocabulary (mirrors backend/src/entities/pharmacy.constants.ts)
// ---------------------------------------------------------------------------

export const POS_PAYMENT_METHODS = ['Cash', 'Card', 'UPI'] as const;
export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];

export const POS_CUSTOMER_TYPES = ['walkin', 'patient'] as const;
export type PosCustomerType = (typeof POS_CUSTOMER_TYPES)[number];

export const FEFO_OVERRIDE_REASONS = [
  'Patient course length',
  'Physical stock location',
  'Damaged pack',
  'Batch recall hold',
  'Customer request',
  'Reserved for collection',
  'Other',
] as const;
export type FefoOverrideReason = (typeof FEFO_OVERRIDE_REASONS)[number];

export type PosPaymentStatus = 'Paid' | 'Partial' | 'Pending';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Medicine {
  id: string;
  code: string;
  name: string;
  genericName: string;
  category: string;
  manufacturer: string;
  /** Earliest active batch; null for an item set up with no stock yet. */
  batchNo: string | null;
  hsnCode: string;
  schedule: string;
  composition: string | null;
  strength: string;
  packSize: string;
  salesUnitLabel: string;
  purchaseUnitLabel: string;
  unitsPerPurchaseUnit: number;
  mrp: number;
  /** Absent when the caller lacks `tenant:pharmacy.costs:read`. */
  purchasePrice?: number;
  sellingPrice: number;
  gstPercent: number;
  stockQty: number;
  totalStockQty: number;
  warehouseStockQty: number;
  pharmacyStockQty: number;
  minStockLevel: number;
  reorderLevel: number;
  /** Earliest active batch's expiry; null for an item with no batch yet. */
  expiryDate: string | null;
  rackLocation: string | null;
  supplierId: string | null;
  supplierName: string | null;
  status: string;
  isActive: boolean;
  barcode: string | null;
  prescriptionRequired: boolean;
  storageCondition: string | null;
  /* The rest of §5.1, which the item form opens for editing. */
  caseUnitLabel?: string | null;
  purchaseUnitsPerCase?: number;
  maxStockLevel?: number;
  mfgDate?: string | null;
  marketer?: string | null;
  dosageForm?: string | null;
  therapeuticClass?: string | null;
  itemCategory?: string;
  taxType?: string;
  /** Absent when the caller lacks `tenant:pharmacy.costs:read`. */
  ptr?: number | null;
  /** Absent when the caller lacks `tenant:pharmacy.costs:read`. */
  pts?: number | null;
  discountCapPercent?: number | null;
  reorderQuantity?: number;
  isAntibiotic?: boolean;
  isNarcotic?: boolean;
  isRefrigerated?: boolean;
  isHighRisk?: boolean;
  looseSaleAllowed?: boolean;
  /** Last change to the item record. */
  updatedAt?: string;
}

export interface MedicineBatch {
  id: string;
  medicineId: string;
  batchNo: string;
  expiryDate: string;
  mfgDate: string | null;
  daysToExpiry: number;
  isExpired: boolean;
  isSellable: boolean;
  stockQty: number;
  availableQty: number;
  /** What `stockQty` / `availableQty` count ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack it comes in ("Strip") and the loose units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  looseSaleAllowed?: boolean;
  /** Asked with a location: whether the batch was ever stocked there. */
  atLocation?: boolean;
  mrp: number;
  purchasePrice?: number;
  sellingPrice: number;
  supplierId: string | null;
  supplierName: string | null;
  status: string;
  damageFlagReason: string | null;
  damageFlagQty: number;
  notes: string | null;
}

export interface MedicineFacet {
  value: string;
  /** Active items carrying this value. */
  count: number;
}

/** What the catalogue actually uses, from `GET pharmacy/medicines/facets`. */
export interface MedicineFacets {
  categories: MedicineFacet[];
  manufacturers: MedicineFacet[];
  salts: MedicineFacet[];
}

/**
 * The server-side filter for one category, in nestjs-paginate's form.
 *
 * Filtering on the server is what lets a paged catalogue be filtered at all:
 * filtering the page in hand would show page 1's tablets, not the catalogue's.
 * `null` (all categories) adds nothing.
 */
export function categoryFilter(category: string | null): Query {
  const value = category?.trim();
  return value ? { 'filter.category': `$eq:${value}` } : {};
}

/**
 * The item statuses that are stock alerts - the backend's own list
 * (`isPharmacyAlertStatus`). The bell counts these and opens a list of them,
 * so both must come from here or the badge and the list disagree.
 */
export const STOCK_ALERT_STATUSES = ['Low Stock', 'Out of Stock', 'Near Expiry', 'Expired'] as const;

/** The server-side filter for the alert list, in nestjs-paginate's form. */
export function stockAlertFilter(): Query {
  return { 'filter.status': `$in:${STOCK_ALERT_STATUSES.join(',')}` };
}

/** How many items are in an alert status - the bell's number. */
export function stockAlertCount(summary: MedicineSummary | null | undefined): number | null {
  if (!summary) return null;
  const n = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return n(summary.lowStock) + n(summary.outOfStock) + n(summary.nearExpiry) + n(summary.expired);
}

export interface MedicineSummary {
  total: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
  nearExpiry: number;
  /** Absent from servers that predate it; read as 0. */
  expired?: number;
  /** Valued at purchase price - what the shelf cost, not what it will fetch. Absent without costs:read. */
  inventoryValue?: number;
  totalStockQty: number;
  warehouseStockQty: number;
  pharmacyStockQty: number;
  /** The branch the figures cover; null (or absent on older servers) when clinic-wide. */
  branchId?: string | null;
}

export interface BatchRegisterRow {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  strength: string | null;
  category: string | null;
  batchNo: string;
  expiryDate: string;
  daysToExpiry: number;
  bucket: string;
  status: string;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** Absent without costs:read, like `purchasePrice`. */
  stockValue?: number;
  mrp: number;
  purchasePrice?: number;
  /** Last change to the batch record; absent from servers before 09-10-2026. */
  updatedAt?: string;
}

export interface BatchRegister {
  /** One page of the register, nearest expiry first. */
  rows: BatchRegisterRow[];
  /** Per bucket, over every match - not just this page. */
  summary: Array<{ bucket: string; batchCount: number; stockQty: number; stockValue?: number }>;
  /** Every batch the filters match, across all pages. */
  totalCount: number;
  truncated: boolean;
  /** Sent by servers that page the register; absent from older ones. */
  page?: number;
  pageSize?: number;
}

export interface PosLineItemInput {
  medicineId: string;
  qty: number;
  batchId?: string;
  discountPercent?: number;
  fefoOverrideReason?: FefoOverrideReason;
  fefoOverrideNote?: string;
  packageEntitlementId?: string;
  /**
   * On a prescription bill only: the prescribed medicine this line stands in
   * for. Must be an approved substitution; the line then counts against the
   * prescribed item. The API refuses it on a bill with no prescription.
   */
  substitutedForMedicineId?: string;
}

export interface PosSplitPayment {
  method: PosPaymentMethod;
  amount: number;
  referenceNo?: string;
}

export interface PosCheckoutInput {
  customerType: PosCustomerType;
  paymentMethod: PosPaymentMethod;
  items: PosLineItemInput[];
  patientId?: string;
  customerName?: string;
  customerMobile?: string;
  discountPercent?: number;
  paidAmount?: number;
  walletAmount?: number;
  payments?: PosSplitPayment[];
  deliveryCharge?: number;
  buyerGstin?: string;
  branchId?: string;
  pharmacyId?: string;
  doctorId?: string;
  /** An outside doctor from the pharmacy's list. */
  outsideDoctorId?: string;
  doctorName?: string;
  doctorRegistrationNo?: string;
  prescriptionId?: string;
  consultationId?: string;
  discountApprovedByUserId?: string;
  discountApprovalPin?: string;
  discountApprovalNote?: string;
  clientRequestId?: string;
  notes?: string;
}

export interface PosSaleItem {
  id: string;
  medicineId: string;
  batchId: string | null;
  batchNo: string | null;
  expiryDate: string | null;
  hsnCode: string | null;
  medicineCode: string;
  medicineName: string;
  strength: string | null;
  qty: number;
  /** What `qty` counts — the medicine's loose sales unit ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  unitPrice: number;
  gstPercent: number;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  /** Sent by servers from the 18 Sep rework on; older ones leave them out. */
  discountPercent?: number;
  discountAmount?: number;
  taxableValue?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  packSize?: string | null;
  mrp?: number;
  /** Already credited back on earlier returns, so a return offers only the rest. */
  returnedQty?: number;
}

export interface PosSale {
  id: string;
  code: string;
  kind: string;
  branchId: string | null;
  pharmacyId: string | null;
  customerType: PosCustomerType;
  patientId: string | null;
  patientNumber: string | null;
  customerName: string;
  customerMobile: string | null;
  /** The primary method. `tenders` says how the bill was actually paid. */
  paymentMethod: PosPaymentMethod;
  /** Each method and what it paid, net of refunds; absent from older servers. */
  tenders?: Array<{ method: string; amount: number }>;
  /** "Cash + UPI" — the payment in one phrase. */
  paymentLabel?: string;
  subtotal: number;
  gstAmount: number;
  discountAmount: number;
  discountPercent: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: PosPaymentStatus;
  itemCount: number;
  prescriptionId: string | null;
  createdAt: string;
  /** Last change to the bill (an edit, a due collected); absent from older servers. */
  updatedAt?: string;
  hasReturns: boolean;
  statusLabel: string;
  items?: PosSaleItem[];
  /** The GST invoice number, which is what the customer's copy shows. */
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  walletAmount?: number;
  doctorName?: string | null;
  consultationId?: string | null;
  notes?: string | null;
  /** How many times the bill has been edited, for the edit's stale-copy check. */
  editCount?: number;
  lastEditedAt?: string | null;
  lastEditReason?: string | null;
  /** Set once the bill is cancelled; it keeps its number. */
  cancelledAt?: string | null;
  cancelReason?: string | null;
  /**
   * A sales return (credit note) was raised against the bill. Not the same as
   * `hasReturns`, which also turns on when a bill edit takes units back.
   */
  hasCreditNotes?: boolean;
  /** Taken off the bill's due by returns adjusted against it. */
  creditAdjustedAmount?: number;
  /** Register rows only: every credit note against the bill, added up. */
  returnedAmount?: number;
  /** The part of `returnedAmount` actually paid back. */
  returnRefundedAmount?: number;
  /** The part of `returnedAmount` set off against the bill's due. */
  returnAdjustedAmount?: number;
  /** Which medicines came back on this bill, on the register only. */
  returnedItems?: Array<{ medicineName: string; qty: number }>;
  /** The bill less `returnedAmount`; `totalAmount` stays what was invoiced. */
  netAmount?: number;
}

/**
 * A saved bill, rewritten under the same invoice number.
 *
 * The wallet is not re-applied on an edit (the API keeps what the sale drew),
 * so the checkout's `walletAmount` has no place here; a lower total is handed
 * back by `refundMethod`, and `expectedEditCount` stops two counters
 * overwriting each other's edit.
 */
export type PosAdjustInput = Omit<PosCheckoutInput, 'clientRequestId' | 'walletAmount'> & {
  reason?: string;
  refundMethod?: PosPaymentMethod;
  /**
   * Collect a higher total now, in this tender. The server works out the exact
   * difference: existing lines keep the price they were billed at, so the
   * counter's own sum can be a few paise off.
   */
  collectMethod?: PosPaymentMethod;
  collectReferenceNo?: string;
  expectedEditCount?: number;
};

/** Counter settings the POS reads; the settings screen owns the rest. */
export interface PosSettings {
  receiptFormat?: string;
  /** The A4 / A5 invoice layout: classic, retail or modern. */
  invoiceTemplate?: string;
  /** Print the HSN summary; absent on servers from before 2 Nov, which print it. */
  showHsnSummary?: boolean;
  receiptHeaderText?: string | null;
  receiptFooterText?: string | null;
  requireAdjustmentReason?: boolean;
  salesReturnWindowDays?: number;
  /** Sell past what the shelf holds; the batch goes negative until restocked. */
  allowNegativeStockWarningOnly?: boolean;
  /** Let a walk-in leave owing money (a mobile number is then required). */
  allowWalkInDueBilling?: boolean;
  [key: string]: unknown;
}

export interface PosHeldBill {
  id: string;
  code: string;
  customerName: string;
  customerMobile: string | null;
  totalAmount: number;
  itemCount: number;
  createdAt: string;
  [key: string]: unknown;
}

export interface PosDashboardKpis {
  grossSales: number;
  totalSaleAmount: number;
  collectedAmount: number;
  dueAmount: number;
  totalDiscountGiven: number;
  totalTaxPaid: number;
  /** The three below are absent without costs:read. */
  costOfGoodsSold?: number;
  profitAmount?: number;
  lossAmount?: number;
  adjustmentTotal: number;
  /** Sales returns (credit notes) in the range, already taken off `netSales`. */
  returnTotal?: number;
  netSales: number;
  billCount: number;
  averageBillValue: number;
  heldBillCount: number;
}

export interface PosDashboardSplitItem {
  label: string;
  count: number;
  amount: number;
}

export interface PosDashboardTrendItem {
  date: string;
  grossSales: number;
  netSales: number;
  billCount: number;
  profitAmount?: number;
}

export interface PosDashboardTopMedicine {
  medicineId: string;
  medicineName: string;
  qty: number;
  /** What `qty` counts — the medicine's loose sales unit ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  amount: number;
  profitAmount?: number;
}

export interface PosSalesDashboard {
  kpis: PosDashboardKpis;
  paymentMethodBreakdown: PosDashboardSplitItem[];
  customerTypeBreakdown: PosDashboardSplitItem[];
  trend: PosDashboardTrendItem[];
  topMedicines: PosDashboardTopMedicine[];
}

/** A supplier's GST registration, as `GET suppliers/gstin-lookup/:gstin` reads it. */
export interface GstinRegistration {
  gstin: string;
  legalName: string | null;
  tradeName: string | null;
  status: string | null;
  registrationDate: string | null;
  cancellationDate: string | null;
  stateCode: string | null;
  stateName: string | null;
  pincode: string | null;
  address: string | null;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  drugLicense: string | null;
  status: string;
  rating: number | null;
  totalOrders: number;
  lastOrderDate: string | null;
  paymentTerms: string | null;
  /** Days of credit agreed; read from the payment terms when not typed. */
  creditDays?: number | null;
  /** Most the clinic may owe this supplier; null means none was agreed. */
  creditLimit?: number | string | null;
  updatedAt?: string;
}

/** `GET pharmacy/suppliers/:id/credit-exposure` — advisory, never a refusal. */
export interface SupplierCreditExposure {
  supplierId: string;
  supplierName: string;
  creditLimit: number | null;
  outstanding: number;
  headroom: number | null;
  wouldBreach: boolean;
}

/** `GET pharmacy/suppliers/:id/purchase-history` — an object, not a list. */
export interface SupplierPurchaseHistory {
  supplier: { id: string; code: string; name: string; gstin: string | null };
  orders: Array<{
    id: string;
    code: string;
    orderDate: string;
    status: string;
    totalAmount: number;
    lineCount: number;
  }>;
  bills: Array<{
    id: string;
    code: string;
    supplierBillNo: string | null;
    billDate: string;
    dueDate: string | null;
    totalAmount: number;
    paidAmount: number;
    status: string;
  }>;
  totals: {
    orderCount: number;
    orderValue: number;
    billCount: number;
    billedValue: number;
    outstanding: number;
  };
}

export interface SupplierPurchaseEntry {
  id: string;
  kind: 'Order' | 'Bill';
  label: string;
  date: string;
  totalAmount: number;
}

/**
 * The supplier's purchase documents, newest first: orders and bills together,
 * because both are what "recent purchases" means to the person at the bench.
 */
export function recentSupplierPurchases(
  history: SupplierPurchaseHistory | null,
  limit = 8,
): SupplierPurchaseEntry[] {
  if (!history) return [];
  const entries: SupplierPurchaseEntry[] = [
    ...history.orders.map((order) => ({
      id: order.id,
      kind: 'Order' as const,
      label: order.code,
      date: order.orderDate,
      totalAmount: Number(order.totalAmount ?? 0),
    })),
    ...history.bills.map((bill) => ({
      id: bill.id,
      kind: 'Bill' as const,
      label: bill.supplierBillNo ? `${bill.code} · ${bill.supplierBillNo}` : bill.code,
      date: bill.billDate,
      totalAmount: Number(bill.totalAmount ?? 0),
    })),
  ];
  return entries
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
    .slice(0, limit);
}

export interface PurchaseOrderItem {
  id: string;
  medicineId: string;
  medicineName: string;
  /** What `qty` counts — the item's purchase unit, e.g. "Strip". */
  purchaseUnitLabel?: string | null;
  /** Loose units in one of those packs (10 tablets a strip). */
  unitsPerPurchaseUnit?: number;
  /** The loose unit in that pack ("Tablet"). */
  salesUnitLabel?: string | null;
  qty: number;
  /** Scheme quantity promised with the line, not paid for. */
  freeQty?: number;
  /** How much of `freeQty` has arrived across earlier deliveries. */
  receivedFreeQty?: number;
  receivedQty: number;
  unitPrice: number;
  gstPercent: number;
  amount: number;
}

export interface PurchaseOrder {
  /** On a receipt only: batches it changed the expiry or MRP of. */
  batchWarnings?: string[];
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  orderDate: string;
  expectedDelivery: string | null;
  receivedDate: string | null;
  status: string;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  notes: string | null;
  items: PurchaseOrderItem[];
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface OpenVial {
  id: string;
  code: string;
  medicineId: string;
  batchId: string;
  openedAt: string;
  beyondUseDate: string;
  totalUnits: number;
  remainingUnits: number;
  wastedUnits: number;
  isClosed: boolean;
  closeReason: string | null;
  notes: string | null;
  medicine?: { id: string; name: string; salesUnitLabel?: string } | null;
  batch?: { id: string; batchNo: string; expiryDate: string } | null;
}

/** `POST pharmacy/vials/draw` — which vials the draw actually came out of. */
export interface VialDrawResult {
  draws: Array<{ vialId: string; code: string; units: number }>;
  openedVialIds: string[];
  shortfallUnits: number;
}

export interface IndentItem {
  id: string;
  medicineId: string;
  medicineName: string;
  requestedQty: number;
  approvedQty: number;
  issuedQty: number;
  returnedQty: number;
  consumedQty: number;
  /** What every quantity on the line counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack it comes in ("Strip"), and how many loose units it holds. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  notes: string | null;
}

export interface Indent {
  id: string;
  code: string;
  departmentStoreId: string;
  branchId: string;
  sourcePharmacyId: string | null;
  status: string;
  purpose: string | null;
  requiredBy: string | null;
  requestedAt: string;
  issuedAt: string | null;
  notes: string | null;
  cancelReason: string | null;
  items: IndentItem[];
  departmentStore?: { id: string; name: string } | null;
  requestedBy?: { id: string; email?: string } | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface DepartmentStore {
  id: string;
  name: string;
  code?: string | null;
  branchId?: string | null;
  isActive?: boolean;
  [key: string]: unknown;
}

export interface H1RegisterEntry {
  id: string;
  entryDate: string;
  serialNo: number;
  saleCode: string | null;
  invoiceNumber: string | null;
  patientName: string;
  patientAddress: string | null;
  patientMobile: string | null;
  prescriberName: string | null;
  prescriberRegistrationNo: string | null;
  medicineId: string;
  medicineName: string;
  schedule: string;
  batchNo: string | null;
  expiryDate: string | null;
  quantity: number;
  /** What `quantity` counts — the medicine's loose sales unit ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  dispensedByName: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** A pharmacy that is low on an item, after open orders are shared out. */
export interface PharmacyReorderLine {
  pharmacyId: string;
  pharmacyName: string;
  onHandQty: number;
  /** The level it was compared with. */
  triggerLevel: number;
  /** Loose units of the open orders counted towards this pharmacy. */
  onOrderAppliedQty: number;
  /** Loose units this pharmacy needs on top of those. */
  suggestedQty: number;
  urgency: 'critical' | 'due' | 'watch';
}

export interface ReorderSuggestion {
  medicineId: string;
  medicineName: string;
  onHandQty: number;
  /** The pharmacies that put the item here; absent on a single stock pool. */
  pharmacies?: PharmacyReorderLine[];
  /** Still to arrive on open purchase orders; already netted off the suggestion. */
  onOrderQty?: number;
  reorderLevel: number;
  maxStockLevel: number;
  dailyVelocity: number;
  daysOfCover: number | null;
  suggestedQty: number;
  /** Why this number, in words the buyer can check. */
  reason: string;
  urgency: 'critical' | 'due' | 'watch';
  estimatedCost: number;
  /** Loose unit ("Tablet"): what on hand, reorder level and suggested count. */
  salesUnitLabel?: string | null;
  /** Pack ("Strip"): what the on-order quantity counts (purchase-order lines). */
  purchaseUnitLabel?: string | null;
  /** Loose units in one pack (10 tablets a strip). */
  unitsPerPurchaseUnit?: number;
  /** The suggestion in whole packs, rounded up: what a purchase order orders. */
  suggestedPacks?: number;
}

/**
 * A supplier's slice of the reorder list, as `GET /pharmacy/reorder-suggestions`
 * actually returns it: flat `supplierId`/`supplierName`, `items`, and a total the
 * server has already rounded.
 *
 * This was previously declared as `{ supplier: { id, name } | null; suggestions }`,
 * which matched nothing on the wire. `suggestions` came back `undefined` and took
 * the page down; `supplier?.name` merely resolved to nothing, so every group
 * labelled itself "No preferred supplier" — the optional chaining hid that half of
 * the mismatch entirely. Kept in step with `groupSuggestionsBySupplier` in
 * `backend/src/modules-tenant/pharmacy/pharmacy.reorder.ts`.
 */
export interface ReorderSuggestionGroup {
  supplierId: string | null;
  supplierName: string;
  items: ReorderSuggestion[];
  estimatedCost: number;
}

export interface ReorderReport {
  period: { from: string; to: string; windowDays: number };
  suggestions: ReorderSuggestion[];
  groups: ReorderSuggestionGroup[];
  /** Units still to arrive on open purchase orders, per medicine id. */
  onOrder?: Record<string, number>;
}

/** `POST pharmacy/purchase-orders/from-suggestions` — what was drafted, and what was not. */
export interface DraftedPurchaseOrders {
  created: Array<{
    purchaseOrderId: string;
    code: string;
    supplierId: string;
    supplierName: string;
    lineCount: number;
    totalAmount: number;
  }>;
  skipped: Array<{ medicineId: string; medicineName: string; reason: string }>;
  totals: { orderCount: number; lineCount: number; totalAmount: number; skippedCount: number };
  status: string;
}

/** Names the draft orders the server actually wrote — possibly none. */
export function describeDraftedOrders(result: DraftedPurchaseOrders | null): string {
  const orders = result?.created ?? [];
  if (orders.length === 0) return 'No purchase order was drafted.';
  return `Drafted ${orders.length} purchase order${orders.length === 1 ? '' : 's'}: ${orders
    .map((order) => `${order.code} (${order.supplierName})`)
    .join(', ')}. Nothing has been sent to a supplier yet.`;
}

/**
 * The items the server did not order, grouped by why. Null when everything
 * selected made it onto an order.
 */
export function describeSkippedOrders(result: DraftedPurchaseOrders | null): string | null {
  const skipped = result?.skipped ?? [];
  if (skipped.length === 0) return null;
  const byReason = new Map<string, string[]>();
  for (const row of skipped) {
    byReason.set(row.reason, [...(byReason.get(row.reason) ?? []), row.medicineName]);
  }
  const parts = [...byReason].map(([reason, names]) => `${names.join(', ')} — ${reason}`);
  return `${skipped.length} item${skipped.length === 1 ? '' : 's'} not ordered: ${parts.join(' ')}`;
}

export interface RefillWorklistRow {
  id?: string;
  patientId?: string | null;
  patientName: string;
  patientMobile?: string | null;
  medicineName: string;
  dueDate?: string | null;
  lastDispensedAt?: string | null;
  status?: string;
  [key: string]: unknown;
}

/**
 * A transfer as `GET pharmacy/transfers/in-transit` returns it: the entity with
 * its `sourcePharmacy`, `sourceWarehouse` and `destinationPharmacy` relations.
 * There are no flat `fromPharmacyName`/`toPharmacyName` fields on the wire.
 */
export interface StockTransferRow {
  id: string;
  code: string;
  quantity: number;
  /** What `quantity` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack it reads in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  status: string;
  dispatchedAt: string | null;
  sourcePharmacyId: string | null;
  sourceWarehouseId: string | null;
  destinationPharmacyId: string;
  sourcePharmacy?: { id: string; name: string } | null;
  sourceWarehouse?: { id: string; name: string } | null;
  destinationPharmacy?: { id: string; name: string } | null;
  medicine?: { id: string; name: string } | null;
  batch?: { id: string; batchNo: string; expiryDate: string } | null;
  reason?: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** Where a transfer left from: a counter, or the warehouse that fed it. */
export function transferSourceName(row: Pick<StockTransferRow, 'sourcePharmacy' | 'sourceWarehouse'>): string {
  return row.sourcePharmacy?.name ?? row.sourceWarehouse?.name ?? 'Warehouse';
}

export interface PendingPrescription {
  id: string;
  patientId?: string | null;
  patientName: string;
  patientMobile?: string | null;
  doctorName?: string | null;
  prescribedAt?: string | null;
  status?: string;
  items?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

/** `POST pharmacy/recall/notify` — who was told, and who has to be telephoned. */
export interface RecallNoticeResult {
  batchNo: string | null;
  sent: number;
  unreachable: Array<{
    patientId: string | null;
    patientName: string | null;
    mobile: string | null;
    reason: string;
  }>;
}

/** The recall outcome in words: how many were actually messaged. */
export function describeRecallNotice(result: RecallNoticeResult | null): string {
  if (!result) return 'Recall notice sent.';
  const sent = `Recall notice sent to ${result.sent} patient${result.sent === 1 ? '' : 's'}`;
  const unreachable = result.unreachable.length;
  return unreachable === 0 ? `${sent}.` : `${sent}; ${unreachable} could not be reached.`;
}

/**
 * Who has to be telephoned. A notice that reached four of nine patients is not
 * a success, so the rest are named rather than counted away. Null when nobody
 * was missed.
 */
export function recallCallList(result: RecallNoticeResult | null): string | null {
  if (!result || result.unreachable.length === 0) return null;
  const names = result.unreachable
    .map((row) => `${row.patientName ?? 'Unnamed patient'}${row.mobile ? ` (${row.mobile})` : ''}`)
    .join(', ');
  return `Call ${result.unreachable.length}: ${names}.`;
}

export interface AuditTrailRow {
  id?: string;
  occurredAt?: string;
  action?: string;
  entity?: string;
  actorName?: string;
  description?: string;
  [key: string]: unknown;
}

export interface TallyLedgerMap {
  salesByRate: Record<string, string>;
  purchaseLedger: string;
  outputCgst: string;
  outputSgst: string;
  outputIgst: string;
  inputCgst: string;
  inputSgst: string;
  inputIgst: string;
  outputCess: string;
  inputCess: string;
  roundOff: string;
  /** Kept for saved maps; no longer posted (taxable values are net of the bill discount). */
  discountLedger: string;
  deliveryIncomeLedger: string;
  cashLedger: string;
  cardLedger: string;
  upiLedger: string;
  gatewayLedger: string;
  patientAdvanceLedger: string;
  writeOffLedger: string;
  sundryCreditorsGroup: string;
  sundryDebtorsGroup: string;
  defaultSalesLedger: string;
}

export interface TallyExport {
  xml: string;
  csv: string;
  voucherCount: number;
  totals: Record<string, number>;
}

export type ReportRows<T = Record<string, unknown>> = {
  rows?: T[];
  totals?: Record<string, number>;
  [key: string]: unknown;
};

// ---------------------------------------------------------------------------
// Inventory & catalogue
// ---------------------------------------------------------------------------

export const inventoryApi = {
  listMedicines(params: Query = {}): Promise<Paginated<Medicine>> {
    return apiGetPaginatedSafe<Medicine>(`${P}/medicines${toQueryString(params)}`);
  },

  /**
   * Typeahead for the billing counter.
   *
   * `sortBy` is fixed on name so a partial match lands on the obvious row, and
   * the page size stays small because a dropdown that scrolls forever is
   * slower to use than typing another letter.
   */
  searchMedicines(search: string, params: Query = {}): Promise<Paginated<Medicine>> {
    return apiGetPaginatedSafe<Medicine>(
      `${P}/medicines${toQueryString({ search, limit: 25, sortBy: 'name:ASC', ...params })}`,
    );
  },

  getMedicine(id: string): Promise<Medicine> {
    return apiGet<Medicine>(`${P}/medicines/${id}`);
  },

  createMedicine(payload: Record<string, unknown>): Promise<Medicine> {
    return apiPost<Medicine>(`${P}/medicines`, payload);
  },

  updateMedicine(id: string, payload: Record<string, unknown>): Promise<Medicine> {
    return apiPut<Medicine>(`${P}/medicines/${id}`, payload);
  },

  deleteMedicine(id: string): Promise<unknown> {
    return apiDelete(`${P}/medicines/${id}`);
  },

  medicineFacets(): Promise<MedicineFacets | null> {
    return apiGetSafe<MedicineFacets | null>(`${P}/medicines/facets`, null);
  },

  /**
   * Tenant-wide, not per-location: the endpoint takes no scope. Anything that
   * shows these figures should say so rather than implying they belong to the
   * selected counter.
   */
  summary(): Promise<MedicineSummary | null> {
    return apiGetSafe<MedicineSummary | null>(`${P}/medicines/summary`, null);
  },

  listBatches(medicineId: string, params: Query = {}): Promise<MedicineBatch[]> {
    return apiGetSafe<MedicineBatch[]>(
      `${P}/medicines/${medicineId}/batches${toQueryString(params)}`,
      [],
    );
  },

  /** Batches for dispensing: in date, in stock, earliest expiry first. */
  listSellableBatches(medicineId: string, pharmacyId?: string): Promise<MedicineBatch[]> {
    return apiGetSafe<MedicineBatch[]>(
      `${P}/medicines/${medicineId}/batches${toQueryString({ sellableOnly: true, pharmacyId })}`,
      [],
    );
  },

  /** A batch's prices, expiry or status; its number never changes. Prices per sales unit. */
  updateBatch(medicineId: string, batchId: string, payload: Record<string, unknown>): Promise<MedicineBatch> {
    return apiPut<MedicineBatch>(`${P}/medicines/${medicineId}/batches/${batchId}`, payload);
  },

  createBatch(medicineId: string, payload: Record<string, unknown>): Promise<MedicineBatch> {
    return apiPost<MedicineBatch>(`${P}/medicines/${medicineId}/batches`, payload);
  },

  batchRegister(params: Query = {}): Promise<BatchRegister> {
    // `page` is new on this endpoint, and the API refuses a field it does not
    // know. Page 1 is its default, so leaving it off keeps the first page
    // working against a server that predates paging.
    const { page, ...rest } = params;
    const query = typeof page === 'number' && page > 1 ? { ...rest, page } : rest;
    return apiGetSafe<BatchRegister>(`${P}/batches${toQueryString(query)}`, {
      rows: [],
      summary: [],
      totalCount: 0,
      truncated: false,
    });
  },

  fefoPreview(medicineId: string, qty: number, pharmacyId?: string) {
    return apiGetSafe<{
      allocations: Array<{ batchId: string; batchNo: string; qty: number; expiryDate: string }>;
      allocatedQty: number;
      shortfallQty: number;
    } | null>(
      `${P}/medicines/${medicineId}/fefo-preview${toQueryString({ qty, pharmacyId })}`,
      null,
    );
  },

  stockBalances(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/stock-balances${toQueryString(params)}`,
      [],
    );
  },

  stockTransactions(params: Query = {}) {
    return apiGetPaginatedSafe<Record<string, unknown>>(
      `${P}/stock-transactions${toQueryString(params)}`,
    );
  },

  adjustStock(medicineId: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/medicines/${medicineId}/stock-adjustments`, payload);
  },

  /** Correct a batch's number, expiry or manufacture date; applied once approved. */
  requestBatchCorrection(payload: BatchCorrectionInput) {
    return apiPost<BatchCorrection>(`${P}/batch-corrections`, payload);
  },

  listBatchCorrections(params: Query = {}) {
    return apiGetSafe<BatchCorrection[]>(`${P}/batch-corrections${toQueryString(params)}`, []);
  },

  decideBatchCorrection(id: string, payload: { approve: boolean; reason?: string }) {
    return apiPost<BatchCorrection>(`${P}/batch-corrections/${id}/decide`, payload);
  },

  /** `selfApproval`: nobody else may change batches, so the caller approves their own. */
  batchCorrectionRule() {
    return apiGetSafe<{ selfApproval: boolean }>(`${P}/batch-corrections/approval-rule`, { selfApproval: false });
  },

  /** A hand correction to one batch; stock moves once a stock manager approves it. */
  requestAdjustment(payload: StockAdjustmentRequestInput) {
    return apiPost<StockAdjustmentRequest>(`${P}/stock-adjustment-requests`, payload);
  },

  listAdjustmentRequests(params: Query = {}) {
    return apiGetSafe<StockAdjustmentRequest[]>(`${P}/stock-adjustment-requests${toQueryString(params)}`, []);
  },

  decideAdjustmentRequest(id: string, payload: { approve: boolean; reason?: string }) {
    return apiPost<StockAdjustmentRequest>(`${P}/stock-adjustment-requests/${id}/decide`, payload);
  },

  exportMedicines(params: Query = {}) {
    return apiDownloadBase64(`${P}/medicines/export${toQueryString(params)}`, 'medicines.csv');
  },

  companyWiseStock(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/stock/company-wise${toQueryString(params)}`,
      [],
    );
  },

  quarantineExpired() {
    return apiPost(`${P}/expiry/quarantine-run`, {});
  },

  /** Scope is tenant-wide; the endpoint accepts no location filter. */
  reorderSuggestions(params: Query = {}): Promise<ReorderReport> {
    return apiGetSafe<ReorderReport>(`${P}/reorder-suggestions${toQueryString(params)}`, {
      period: { from: '', to: '', windowDays: 0 },
      suggestions: [],
      groups: [],
    });
  },

  createPurchaseOrdersFromSuggestions(
    payload: Record<string, unknown>,
  ): Promise<DraftedPurchaseOrders> {
    return apiPost<DraftedPurchaseOrders>(`${P}/purchase-orders/from-suggestions`, payload);
  },
};

// ---------------------------------------------------------------------------
// Point of sale
// ---------------------------------------------------------------------------

/** `GET pharmacy/medicines/:id/sale-insight`: what the counter is told about an item. */
export interface PosSaleInsightLine {
  invoiceNumber: string | null;
  code: string;
  soldAt: string;
  customerName: string | null;
  /** Per loose unit, before the line discount. */
  unitPrice: number;
  discountPercent: number;
}
export interface PosSaleInsight {
  lastSale: PosSaleInsightLine | null;
  lastSaleToPatient: PosSaleInsightLine | null;
  /** Absent without the View costs permission. Per loose unit. */
  lastPurchase?: { receiptDate: string | null; supplierName: string | null; unitCost: number } | null;
}

export const posApi = {
  /** The last sale and purchase rates of an item, for the line being billed. */
  saleInsight(medicineId: string, patientId?: string): Promise<PosSaleInsight | null> {
    return apiGetSafe<PosSaleInsight | null>(
      `${P}/medicines/${medicineId}/sale-insight${toQueryString(patientId ? { patientId } : {})}`,
      null,
    );
  },

  /** Prices a cart through the checkout engine; writes nothing. */
  quote(payload: PosQuoteRequest): Promise<PosQuote> {
    return apiPost<PosQuote>(`${P}/pos/quote`, payload);
  },

  checkout(payload: PosCheckoutInput): Promise<PosSale> {
    return apiPost<PosSale>(`${P}/pos/checkouts`, payload);
  },

  listSales(params: Query = {}): Promise<PosSale[]> {
    return apiGetSafe<PosSale[]>(`${P}/pos/sales${toQueryString(params)}`, []);
  },

  getSale(id: string): Promise<PosSale> {
    return apiGet<PosSale>(`${P}/pos/sales/${id}`);
  },

  getInvoice(id: string) {
    return apiGet<Record<string, unknown>>(`${P}/pos/sales/${id}/invoice`);
  },

  sendInvoice(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/pos/sales/${id}/invoice/send`, payload);
  },

  adjustSale(id: string, payload: PosAdjustInput): Promise<PosSale> {
    return apiPost<PosSale>(`${P}/pos/sales/${id}/adjust`, payload);
  },

  /**
   * Cancel a bill: it keeps its number, and a credit note for whatever was not
   * returned puts the stock back, refunds what was paid and clears the due.
   */
  cancelSale(
    id: string,
    payload: {
      reason: string;
      refundMethod?: string;
      /** Lines that cannot go back on the shelf; the rest are Saleable. */
      conditions?: Array<{ saleItemId: string; condition: ReturnCondition }>;
    },
  ): Promise<PosSale> {
    return apiPost<PosSale>(`${P}/pos/sales/${id}/cancel`, payload);
  },

  /** Money received later against a bill that was left with an amount due. */
  collectDue(id: string, payload: { payments: PosSplitPayment[]; notes?: string }): Promise<PosSale> {
    return apiPost<PosSale>(`${P}/pos/sales/${id}/payments`, payload);
  },

  dashboard(params: Query = {}): Promise<PosSalesDashboard | null> {
    return apiGetSafe<PosSalesDashboard | null>(
      `${P}/pos/sales/dashboard${toQueryString(params)}`,
      null,
    );
  },

  exportSales(params: Query = {}) {
    return apiDownloadBase64(`${P}/pos/sales/export${toQueryString(params)}`, 'pos-sales.csv');
  },

  listHeldBills(params: Query = {}): Promise<PosHeldBill[]> {
    return apiGetSafe<PosHeldBill[]>(`${P}/pos/held-bills${toQueryString(params)}`, []);
  },

  holdBill(
    payload: Omit<PosCheckoutInput, 'clientRequestId' | 'notes' | 'walletAmount'>,
  ): Promise<PosHeldBill> {
    return apiPost<PosHeldBill>(`${P}/pos/held-bills`, payload);
  },

  resumeHeldBill(id: string) {
    return apiPost<Record<string, unknown>>(`${P}/pos/held-bills/${id}/resume`, {});
  },

  discardHeldBill(id: string) {
    return apiDelete(`${P}/pos/held-bills/${id}`);
  },

  settings() {
    return apiGetSafe<PosSettings | null>(`${P}/pos/settings`, null);
  },

  /** Every sellable product, slim, with stock at the counter: searched in the browser. */
  catalogue(pharmacyId?: string | null): Promise<PosCatalogue> {
    return apiGet<PosCatalogue>(`${P}/pos/catalogue${toQueryString({ pharmacyId: pharmacyId ?? undefined })}`);
  },

  updateSettings(payload: Record<string, unknown>) {
    return apiPatch(`${P}/pos/settings`, payload);
  },

  myDiscountCap() {
    return apiGetSafe<{
      role: string | null;
      maxDiscountPercent: number | null;
      requiresApprovalAbovePercent: number | null;
    } | null>(`${P}/discount-policies/mine`, null);
  },

  /** Who may authorise a discount this deep; nobody is returned for 0%. */
  discountApprovers(discountPercent: number) {
    return apiGetSafe<Array<{ userId: string; name: string; roleName?: string }>>(
      `${P}/discount-approvers${toQueryString({ discountPercent })}`,
      [],
    );
  },

  counselling(saleId: string) {
    return apiGetSafe<Record<string, unknown> | null>(`${P}/pos/sales/${saleId}/counselling`, null);
  },

  pendingPrescriptions(params: Query = {}): Promise<PendingPrescription[]> {
    return apiGetSafe<PendingPrescription[]>(
      `${P}/prescriptions/pending${toQueryString(params)}`,
      [],
    );
  },

  walletBalance(patientId: string) {
    return apiGetSafe<{ balance: number; entries?: Array<Record<string, unknown>> } | null>(
      `${P}/wallet/${patientId}`,
      null,
    );
  },

  topUpWallet(patientId: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/wallet/${patientId}/top-up`, payload);
  },

  packageEntitlements(patientId: string) {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/package-entitlements/${patientId}`, []);
  },
};

// ---------------------------------------------------------------------------
// Purchase, suppliers and payables
// ---------------------------------------------------------------------------

export const purchaseApi = {
  listSuppliers(params: Query = {}): Promise<Paginated<Supplier>> {
    return apiGetPaginatedSafe<Supplier>(`${P}/suppliers${toQueryString(params)}`);
  },

  supplierOptions(): Promise<Array<{ id: string; name: string; code?: string }>> {
    return apiGetSafe<Array<{ id: string; name: string; code?: string }>>(
      `${P}/suppliers/options`,
      [],
    );
  },

  getSupplier(id: string): Promise<Supplier> {
    return apiGet<Supplier>(`${P}/suppliers/${id}`);
  },

  createSupplier(payload: Record<string, unknown>): Promise<Supplier> {
    return apiPost<Supplier>(`${P}/suppliers`, payload);
  },

  /** A GSTIN's registration off the GST network, to fill a new supplier from. */
  lookupSupplierGstin(gstin: string): Promise<GstinRegistration> {
    return apiGet<GstinRegistration>(`${P}/suppliers/gstin-lookup/${encodeURIComponent(gstin)}`);
  },

  updateSupplier(id: string, payload: Record<string, unknown>): Promise<Supplier> {
    return apiPut<Supplier>(`${P}/suppliers/${id}`, payload);
  },

  /** The supplier's agreed buying terms for these items (§7 Rate & Discount Master). */
  getSupplierPurchaseTerms(supplierId: string, medicineIds: string[]): Promise<SupplierPurchaseTerms[]> {
    return apiGet<SupplierPurchaseTerms[]>(
      `${P}/rate-rules/purchase-terms${toQueryString({ supplierId, medicineIds: medicineIds.join(',') })}`,
    );
  },

  /** What is owed to the supplier, with `amount` counted on top. */
  getSupplierCreditExposure(id: string, amount = 0): Promise<SupplierCreditExposure> {
    return apiGet<SupplierCreditExposure>(
      `${P}/suppliers/${id}/credit-exposure${toQueryString({ amount: Math.max(0, amount) })}`,
    );
  },

  deleteSupplier(id: string) {
    return apiDelete(`${P}/suppliers/${id}`);
  },

  /** Takes only `dateFrom`/`dateTo`; any other key is refused with a 400. */
  supplierPurchaseHistory(
    id: string,
    params: { dateFrom?: string; dateTo?: string } = {},
  ): Promise<SupplierPurchaseHistory | null> {
    return apiGetSafe<SupplierPurchaseHistory | null>(
      `${P}/suppliers/${id}/purchase-history${toQueryString(params)}`,
      null,
    );
  },

  /** One item's last five purchases, stock, open orders and near-expiry batches. */
  purchaseInsight(medicineId: string): Promise<PurchaseInsight | null> {
    return apiGetSafe<PurchaseInsight | null>(`${P}/medicines/${medicineId}/purchase-insight`, null);
  },

  supplierStatement(id: string, params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/suppliers/${id}/statement${toQueryString(params)}`, null);
  },

  listPurchaseOrders(params: Query = {}): Promise<Paginated<PurchaseOrder>> {
    return apiGetPaginatedSafe<PurchaseOrder>(`${P}/purchase-orders${toQueryString(params)}`);
  },

  getPurchaseOrder(id: string): Promise<PurchaseOrder> {
    return apiGet<PurchaseOrder>(`${P}/purchase-orders/${id}`);
  },

  createPurchaseOrder(payload: Record<string, unknown>): Promise<PurchaseOrder> {
    return apiPost<PurchaseOrder>(`${P}/purchase-orders`, payload);
  },

  updatePurchaseOrder(id: string, payload: Record<string, unknown>): Promise<PurchaseOrder> {
    return apiPut<PurchaseOrder>(`${P}/purchase-orders/${id}`, payload);
  },

  setPurchaseOrderStatus(id: string, payload: Record<string, unknown>) {
    return apiPatch(`${P}/purchase-orders/${id}/status`, payload);
  },

  /** Books the goods in: creates batches and moves stock. */
  receivePurchaseOrder(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/purchase-orders/${id}/receive`, payload);
  },

  /** A receipt with no purchase order behind it - a direct supplier invoice. */
  /**
   * With a supplier, the API also writes a numbered GRN for the delivery
   * (`goodsReceiptId` / `goodsReceiptCode`, null without one). The body
   * accepts `supplierInvoiceDate`, written onto that GRN.
   */
  /** The entry (GRN) number the next purchase will get. Not reserved: fixed on save. */
  nextEntryNo(params: { receiptDate?: string; pharmacyId?: string; warehouseId?: string } = {}): Promise<{ code: string } | null> {
    return apiGetSafe<{ code: string } | null>(`${P}/goods-receipts/next-number${toQueryString(params)}`, null);
  },

  directReceipt(payload: Record<string, unknown>) {
    return apiPost<{
      reference: string;
      receivedDate: string;
      goodsReceiptId?: string | null;
      goodsReceiptCode?: string | null;
      /** Batches this receipt changed the expiry or MRP of. */
      batchWarnings?: string[];
    }>(`${P}/receipts/direct`, payload);
  },

  listGoodsReceipts(params: Query = {}) {
    return apiGetPaginatedSafe<Record<string, unknown>>(
      `${P}/goods-receipts${toQueryString(params)}`,
    );
  },

  getGoodsReceipt(id: string) {
    return apiGet<Record<string, unknown>>(`${P}/goods-receipts/${id}`);
  },

  listSupplierBills(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/supplier-bills${toQueryString(params)}`,
      [],
    );
  },

  createSupplierBill(payload: Record<string, unknown>) {
    return apiPost(`${P}/supplier-bills`, payload);
  },

  paySupplier(payload: Record<string, unknown>) {
    return apiPost(`${P}/supplier-payments`, payload);
  },

  payablesAgeing(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/payables/ageing${toQueryString(params)}`, null);
  },

  payablesDueSchedule(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/payables/due-schedule${toQueryString(params)}`, null);
  },

  unbilledReceipts(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/payables/unbilled-receipts${toQueryString(params)}`,
      null,
    );
  },

  rateVariance(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/payables/rate-variance${toQueryString(params)}`, null);
  },
};

// ---------------------------------------------------------------------------
// Returns, credit notes and write-offs
// ---------------------------------------------------------------------------

/** How a sales return hands the money back. */
export const CREDIT_NOTE_REFUND_METHODS = ['Cash', 'UPI', 'Card', 'Wallet', 'Adjust against due'] as const;
export type CreditNoteRefundMethod = (typeof CREDIT_NOTE_REFUND_METHODS)[number];

/**
 * The state returned goods came back in. Only Saleable goes back on the shelf;
 * the rest are held off sale on a quarantined batch until written off or sent
 * back to the supplier.
 */
export const RETURN_CONDITIONS = ['Saleable', 'Damaged', 'Expired', 'Quarantine'] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];

export interface CreditNoteInput {
  saleId: string;
  items: Array<{ saleItemId: string; qty: number; condition?: ReturnCondition }>;
  reason?: string;
  refundMethod?: CreditNoteRefundMethod;
  /** When the credit is more than the bill still owes, how the rest goes back. */
  remainderRefundMethod?: Exclude<CreditNoteRefundMethod, 'Adjust against due'>;
  notes?: string;
}

export const returnsApi = {
  listCreditNotes(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/credit-notes${toQueryString(params)}`,
      [],
    );
  },

  createCreditNote(payload: CreditNoteInput) {
    return apiPost<Record<string, unknown>>(`${P}/credit-notes`, payload);
  },

  /** One credit note as its printed slip: the original bill's letterhead and the note's own figures. */
  getCreditNoteDocument(id: string) {
    return apiGet<Record<string, unknown>>(`${P}/credit-notes/${id}/document`);
  },

  refundCreditNote(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/credit-notes/${id}/refund`, payload);
  },

  listPurchaseReturns(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/purchase-returns${toQueryString(params)}`,
      [],
    );
  },

  createPurchaseReturn(payload: Record<string, unknown>) {
    return apiPost(`${P}/purchase-returns`, payload);
  },

  settlePurchaseReturn(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/purchase-returns/${id}/settle`, payload);
  },

  /** Stock back on its batches, note Cancelled, its Debit Note reversed. */
  cancelPurchaseReturn(id: string, payload: { reason?: string } = {}) {
    return apiPost(`${P}/purchase-returns/${id}/cancel`, payload);
  },

  listWriteOffs(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/write-offs${toQueryString(params)}`, []);
  },

  requestWriteOff(payload: Record<string, unknown>) {
    return apiPost(`${P}/write-offs`, payload);
  },

  decideWriteOff(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/write-offs/${id}/decide`, payload);
  },

  /** `selfApproval`: nobody else holds Manage stock, so the caller approves their own. */
  writeOffApprovalRule() {
    return apiGetSafe<{ selfApproval: boolean }>(`${P}/write-offs/approval-rule`, { selfApproval: false });
  },
};

// ---------------------------------------------------------------------------
// Internal consumption: department stores, indents, vials, transfers
// ---------------------------------------------------------------------------

export const operationsApi = {
  listDepartmentStores(params: Query = {}): Promise<DepartmentStore[]> {
    return apiGetSafe<DepartmentStore[]>(`${P}/department-stores${toQueryString(params)}`, []);
  },

  createDepartmentStore(payload: Record<string, unknown>) {
    return apiPost(`${P}/department-stores`, payload);
  },

  departmentStoreStock(id: string) {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/department-stores/${id}/stock`, []);
  },

  listIndents(params: Query = {}): Promise<Indent[]> {
    return apiGetSafe<Indent[]>(`${P}/indents${toQueryString(params)}`, []);
  },

  getIndent(id: string): Promise<Indent> {
    return apiGet<Indent>(`${P}/indents/${id}`);
  },

  createIndent(payload: Record<string, unknown>): Promise<Indent> {
    return apiPost<Indent>(`${P}/indents`, payload);
  },

  updateIndent(id: string, payload: Record<string, unknown>): Promise<Indent> {
    return apiPut<Indent>(`${P}/indents/${id}`, payload);
  },

  issueIndent(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/indents/${id}/issue`, payload);
  },

  returnIndent(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/indents/${id}/return`, payload);
  },

  cancelIndent(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/indents/${id}/cancel`, payload);
  },

  recordConsumption(payload: Record<string, unknown>) {
    return apiPost(`${P}/consumptions`, payload);
  },

  listConsumptions(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/consumptions${toQueryString(params)}`,
      [],
    );
  },

  listVials(params: Query = {}): Promise<OpenVial[]> {
    return apiGetSafe<OpenVial[]>(`${P}/vials${toQueryString(params)}`, []);
  },

  openVial(payload: Record<string, unknown>): Promise<OpenVial> {
    return apiPost<OpenVial>(`${P}/vials`, payload);
  },

  drawFromVial(payload: Record<string, unknown>): Promise<VialDrawResult> {
    return apiPost<VialDrawResult>(`${P}/vials/draw`, payload);
  },

  discardVial(id: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/vials/${id}/discard`, payload);
  },

  sweepExpiredVials() {
    return apiPost(`${P}/vials/sweep-expired`, {});
  },

  /** Filter by where it is going or where it came from - not by "pharmacy". */
  inTransitTransfers(
    params: { destinationPharmacyId?: string; sourcePharmacyId?: string } = {},
  ): Promise<StockTransferRow[]> {
    return apiGetSafe<StockTransferRow[]>(`${P}/transfers/in-transit${toQueryString(params)}`, []);
  },

  dispatchTransfer(payload: Record<string, unknown>) {
    return apiPost(`${P}/pharmacies/transfers`, payload);
  },

  receiveTransfer(id: string, payload: Record<string, unknown> = {}) {
    return apiPost(`${P}/transfers/${id}/receive`, payload);
  },

  cancelTransfer(id: string, payload: Record<string, unknown> = {}) {
    return apiPost(`${P}/transfers/${id}/cancel`, payload);
  },

  downloadChallan(id: string, code: string) {
    return apiDownload(`${P}/transfers/${id}/challan`, `${code || 'challan'}.pdf`);
  },

  listPharmacies(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/pharmacies${toQueryString(params)}`, []);
  },

  listWarehouses(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/warehouses${toQueryString(params)}`, []);
  },

  listStorageLocations(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/storage-locations${toQueryString(params)}`,
      [],
    );
  },

  logTemperature(locationId: string, payload: Record<string, unknown>) {
    return apiPost(`${P}/storage-locations/${locationId}/temperature`, payload);
  },

  temperatureLogs(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/temperature-logs${toQueryString(params)}`,
      [],
    );
  },

  coldChainGaps(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/cold-chain/gaps${toQueryString(params)}`, null);
  },
};

// ---------------------------------------------------------------------------
// Compliance, refills and patient communication
// ---------------------------------------------------------------------------

export const complianceApi = {
  h1Register(params: Query = {}): Promise<H1RegisterEntry[]> {
    return apiGetSafe<H1RegisterEntry[]>(`${P}/h1-register${toQueryString(params)}`, []);
  },

  refillWorklist(params: Query = {}): Promise<RefillWorklistRow[]> {
    return apiGetSafe<RefillWorklistRow[]>(`${P}/refills/worklist${toQueryString(params)}`, []);
  },

  messageTemplates() {
    return apiGetSafe<Record<string, unknown> | null>(`${P}/message-templates`, null);
  },

  updateMessageTemplates(payload: Record<string, unknown>) {
    return apiPut(`${P}/message-templates`, payload);
  },

  recallTrace(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/recall/trace${toQueryString(params)}`, null);
  },

  notifyRecall(payload: Record<string, unknown>): Promise<RecallNoticeResult> {
    return apiPost<RecallNoticeResult>(`${P}/recall/notify`, payload);
  },

  auditTrail(params: Query = {}): Promise<ReportRows<AuditTrailRow> | null> {
    return apiGetSafe<ReportRows<AuditTrailRow> | null>(
      `${P}/reports/audit-trail${toQueryString(params)}`,
      null,
    );
  },

  listExports(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/exports${toQueryString(params)}`, []);
  },

  requestExport(payload: Record<string, unknown>) {
    return apiPost(`${P}/exports`, payload);
  },

  listLedgerSeals(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/ledger-seals${toQueryString(params)}`,
      [],
    );
  },

  verifyLedgerSeals(params: Query = {}) {
    return apiGetSafe<Record<string, unknown> | null>(
      `${P}/ledger-seals/verify${toQueryString(params)}`,
      null,
    );
  },
};

// ---------------------------------------------------------------------------
// Tax, Tally and accounting
// ---------------------------------------------------------------------------

/** One row of the HSN master: what GST an HSN attracts, and from when. */
export interface TaxRate {
  id: string;
  hsnCode: string;
  description: string | null;
  ratePercent: number;
  cessPercent: number;
  isExempt: boolean;
  effectiveFrom: string;
  isActive: boolean;
  /** The row that would be charged today for its HSN. */
  isCurrent: boolean;
  notes: string | null;
}

export interface TaxRateInput {
  hsnCode: string;
  description?: string;
  ratePercent: number;
  cessPercent?: number;
  isExempt?: boolean;
  effectiveFrom: string;
  notes?: string;
}

export const financeApi = {
  gstr1(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/returns/gstr1${toQueryString(params)}`, null);
  },

  gstr3b(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/returns/gstr3b${toQueryString(params)}`, null);
  },

  purchaseRegister(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/returns/purchase-register${toQueryString(params)}`,
      null,
    );
  },

  hsnAudit(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/hsn-audit${toQueryString(params)}`, null);
  },

  tallyLedgerMap(): Promise<TallyLedgerMap | null> {
    return apiGetSafe<TallyLedgerMap | null>(`${P}/tally/ledger-map`, null);
  },

  updateTallyLedgerMap(map: Partial<TallyLedgerMap>): Promise<TallyLedgerMap> {
    return apiPut<TallyLedgerMap>(`${P}/tally/ledger-map`, { map });
  },

  /** Returns the voucher XML and a CSV of the same period, plus a count. */
  tallyExport(params: Query = {}): Promise<TallyExport> {
    return apiGet<TallyExport>(`${P}/tally/export${toQueryString(params)}`);
  },

  gstProfiles() {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/gst-profiles`, []);
  },

  upsertGstProfile(payload: Record<string, unknown>) {
    return apiPut(`${P}/gst-profile`, payload);
  },

  taxRates() {
    return apiGetSafe<Array<Record<string, unknown>>>(`${P}/tax-rates`, []);
  },

  /** The HSN master with its dated history; throws so a failed read is not "empty". */
  listTaxRates(params: { includeInactive?: boolean } = {}) {
    return apiGet<TaxRate[]>(
      `${P}/tax-rates${toQueryString({ includeInactive: params.includeInactive || undefined })}`,
    );
  },

  createTaxRate(payload: TaxRateInput) {
    return apiPost<TaxRate>(`${P}/tax-rates`, payload);
  },

  /** Only the description, notes and active flag change; a new rate is a new row. */
  updateTaxRate(id: string, payload: { description?: string; notes?: string; isActive?: boolean }) {
    return apiPut<TaxRate>(`${P}/tax-rates/${id}`, payload);
  },

  cashClosurePreview(params: Query = {}) {
    return apiGetSafe<Record<string, unknown> | null>(
      `${P}/cash-closures/preview${toQueryString(params)}`,
      null,
    );
  },

  listCashClosures(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/cash-closures${toQueryString(params)}`,
      [],
    );
  },

  createCashClosure(payload: Record<string, unknown>) {
    return apiPost(`${P}/cash-closures`, payload);
  },

  revenueShareAgreements(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/revenue-share/agreements${toQueryString(params)}`,
      [],
    );
  },

  createRevenueShareAgreement(payload: Record<string, unknown>) {
    return apiPost(`${P}/revenue-share/agreements`, payload);
  },

  revenueShareStatement(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/revenue-share/statement${toQueryString(params)}`,
      null,
    );
  },

  // --- double-entry books -------------------------------------------------
  ledgers(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/accounting/ledgers${toQueryString(params)}`,
      [],
    );
  },

  /**
   * The period parameters here are `from` and `to`, not `dateFrom`/`dateTo`.
   * `branchId` narrows to one clinic branch (as it does on the books below;
   * the day book also takes `voucherType`).
   */
  vouchers(params: Query = {}) {
    return apiGetSafe<Array<Record<string, unknown>>>(
      `${P}/accounting/vouchers${toQueryString(params)}`,
      [],
    );
  },

  createVoucher(payload: Record<string, unknown>) {
    return apiPost(`${P}/accounting/vouchers`, payload);
  },

  postVoucher(id: string) {
    return apiPost(`${P}/accounting/vouchers/${id}/post`, {});
  },

  dayBook(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/accounting/books/day-book${toQueryString(params)}`,
      null,
    );
  },

  cashBankBook(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/accounting/books/cash-bank${toQueryString(params)}`,
      null,
    );
  },

  dutiesAndTaxes(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/accounting/books/duties-and-taxes${toQueryString(params)}`,
      null,
    );
  },

  outstandings(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/accounting/books/outstandings${toQueryString(params)}`,
      null,
    );
  },

  trialBalance(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/accounting/final/trial-balance${toQueryString(params)}`,
      null,
    );
  },
};

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export const reportsApi = {
  sales(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/sales${toQueryString(params)}`, null);
  },

  dayEnd(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/day-end${toQueryString(params)}`, null);
  },

  margin(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/margin${toQueryString(params)}`, null);
  },

  movement(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/movement${toQueryString(params)}`, null);
  },

  stockValuation(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/reports/stock-valuation${toQueryString(params)}`,
      null,
    );
  },

  closingStock(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/closing-stock${toQueryString(params)}`, null);
  },

  inventoryAgeing(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/reports/inventory-ageing${toQueryString(params)}`,
      null,
    );
  },

  rxConversion(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/rx-conversion${toQueryString(params)}`, null);
  },

  patientCredit(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/reports/patient-credit${toQueryString(params)}`,
      null,
    );
  },

  grnRegister(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/grn-register${toQueryString(params)}`, null);
  },

  supplierRecovery(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/reports/supplier-recovery${toQueryString(params)}`,
      null,
    );
  },

  opsKpi(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(`${P}/reports/ops-kpi${toQueryString(params)}`, null);
  },

  outstandingRefunds(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/reports/outstanding-refunds${toQueryString(params)}`,
      null,
    );
  },

  unclaimedWriteOffs(params: Query = {}) {
    return apiGetSafe<ReportRows | null>(
      `${P}/reports/unclaimed-write-offs${toQueryString(params)}`,
      null,
    );
  },
};

// ---------------------------------------------------------------------------
// Catalogue masters (§5.1) - the lists the item master is built from
// ---------------------------------------------------------------------------

export const MASTER_KINDS = [
  'category',
  'brand',
  'division',
  'manufacturer',
  'salt',
  'salt-group',
  'dosage-form',
  'therapeutic-class',
  'unit',
  'substitute-group',
] as const;
export type MasterKind = (typeof MASTER_KINDS)[number];

export const UNIT_MEASURES = ['count', 'volume', 'weight'] as const;
export type UnitMeasure = (typeof UNIT_MEASURES)[number];

export interface MasterRecord {
  id: string;
  kind: MasterKind;
  name: string;
  code: string | null;
  description: string | null;
  parentId: string | null;
  parentName: string | null;
  manufacturerId: string | null;
  manufacturerName: string | null;
  unitMeasure: UnitMeasure | null;
  baseUnitId: string | null;
  baseUnitName: string | null;
  factorToBase: number | null;
  sortOrder: number;
  isSystem: boolean;
  isActive: boolean;
  mergedIntoId: string | null;
  mergedIntoName: string | null;
  /** Manufacturers only: company particulars. Null when none are on file. */
  details: MasterDetails | null;
  itemCount: number;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** A manufacturer's particulars. Every field optional. */
export interface MasterDetails {
  legalName?: string;
  gstin?: string;
  pan?: string;
  tin?: string;
  cin?: string;
  drugLicense?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  city?: string;
  /** GST state code, "27" for Maharashtra. */
  stateCode?: string;
  pincode?: string;
}

export interface MasterPage {
  rows: MasterRecord[];
  total: number;
  page: number;
  limit: number;
}

export const mastersApi = {
  /* Safe: a dropdown that cannot load should show "none yet", not break the
     form it sits in. */
  list(kind: MasterKind, params: Query = {}) {
    return apiGetSafe<MasterPage>(`${P}/masters${toQueryString({ kind, ...params })}`, {
      rows: [],
      total: 0,
      page: 1,
      limit: 50,
    });
  },

  /** The same list, throwing on failure: for the master screen itself, where
      an empty list invites adding records that already exist. */
  listOrThrow(kind: MasterKind, params: Query = {}) {
    return apiGet<MasterPage>(`${P}/masters${toQueryString({ kind, ...params })}`);
  },

  summary() {
    return apiGetSafe<Array<{ kind: MasterKind; count: number }>>(`${P}/masters/summary`, []);
  },

  create(body: Record<string, unknown>) {
    return apiPost<MasterRecord>(`${P}/masters`, body);
  },

  update(id: string, body: Record<string, unknown>) {
    return apiPut<MasterRecord>(`${P}/masters/${id}`, body);
  },

  merge(id: string, intoId: string) {
    return apiPost<{ merged: MasterRecord; itemsMoved: number }>(
      `${P}/masters/${id}/merge`,
      { intoId },
    );
  },

  /** Refused by the server while anything still uses the record. */
  remove(id: string) {
    return apiDelete<{ id: string }>(`${P}/masters/${id}`);
  },

  convert(quantity: number, fromUnitId: string, toUnitId: string) {
    return apiGet<{
      quantity: number;
      sourceFactor: number;
      targetFactor: number;
    }>(`${P}/masters/convert${toQueryString({ quantity, fromUnitId, toUnitId })}`);
  },
};

// ---------------------------------------------------------------------------
// Relationship profiles (§7 customer, §8 doctor, §9 supplier)
// ---------------------------------------------------------------------------

export interface ProfileFigure {
  key: string;
  label: string;
  value: number | string | null;
  kind: 'money' | 'count' | 'date' | 'text';
  tone?: 'plain' | 'warn' | 'bad';
}

export interface CustomerProfile {
  customer: Record<string, string | boolean | null>;
  figures: ProfileFigure[];
  account: {
    outstanding: number;
    oldestDueDays: number | null;
    walletBalance: number;
    netPosition: number;
  };
  bills: Array<Record<string, string | number | null>>;
  medicines: Array<Record<string, string | number | null>>;
  returns: Array<Record<string, string | number | null>>;
  payments: Array<Record<string, string | number | null>>;
  refills: Array<Record<string, string | number | null>>;
  deliveries: Array<Record<string, string | number | null>>;
  /** The patient's EMR prescriptions and how far each has been dispensed. */
  prescriptions?: CustomerPrescription[];
  /**
   * Sent by servers from the 25 Sep prescription-linkage change on; older
   * ones leave it out. Allergies have 'nil/none/NKDA' already dropped.
   */
  clinicalAlerts?: { allergies: string[]; pregnancyStatus: string | null };
}

export type CustomerPrescriptionStatus = 'Pending' | 'Partially Dispensed' | 'Dispensed';

export interface CustomerPrescriptionItem {
  medication: string;
  dosage: string | null;
  frequency: string | null;
  duration: string | null;
  matchedMedicineId: string | null;
  prescribedQty: number;
  dispensedQty: number;
  pendingQty: number;
  /** What the quantities count — the matched medicine's loose sales unit. */
  salesUnitLabel?: string | null;
  refillsRemaining: number;
}

export interface CustomerPrescription {
  id: string;
  consultationId: string;
  date: string;
  doctorName: string;
  status: CustomerPrescriptionStatus;
  items: CustomerPrescriptionItem[];
}

/** One patient with a bill at the pharmacy, as the Patients list shows them. */
export interface CustomerListRow {
  patientId: string;
  name: string;
  patientNumber: string | null;
  mobile: string | null;
  bills: number;
  bought: number;
  outstanding: number;
  firstVisit: string | null;
  lastVisit: string | null;
}

export type CustomerListSort = 'lastVisit' | 'bought' | 'outstanding' | 'bills' | 'name';

export const profilesApi = {
  /** Patients billed here, newest visit first. Throws, so a failed read is not "no patients". */
  customers(query: {
    page?: number;
    limit?: number;
    search?: string;
    sortBy?: CustomerListSort;
    sortOrder?: 'ASC' | 'DESC';
    hasDues?: boolean;
    visitedWithinDays?: number;
  }) {
    return apiGetPaginated<CustomerListRow>(`${P}/customers${toQueryString(query)}`);
  },

  customer(patientId: string) {
    return apiGet<CustomerProfile>(`${P}/customers/${patientId}/profile`);
  },

  doctor(doctorId: string) {
    return apiGet<Record<string, unknown>>(`${P}/doctors/${doctorId}/profile`);
  },

  supplier(supplierId: string) {
    return apiGet<Record<string, unknown>>(`${P}/suppliers/${supplierId}/profile`);
  },
};

export { apiGet, apiGetPaginated, apiPost, apiPut, apiPatch, apiDelete, toQueryString };

// ---------------------------------------------------------------------------
// Location and books masters: warehouses, racks, expense heads, doctors
// ---------------------------------------------------------------------------

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  description: string | null;
  /** The owning branch; null is a central godown. */
  branchId?: string | null;
  branchName?: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  managerName: string | null;
  managerEmail: string | null;
  managerPhone: string | null;
  isActive: boolean;
  isDefault: boolean;
  stockItemCount: number;
  totalStockQty: number;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export const STORAGE_NODE_TYPES = ['Room', 'Rack', 'Shelf', 'Bin'] as const;
export type StorageNodeType = (typeof STORAGE_NODE_TYPES)[number];

export interface StorageNode {
  id: string;
  branchId: string;
  parentId: string | null;
  nodeType: StorageNodeType;
  code: string;
  /** The printable path, e.g. DW1-R3-S2, composed by the server. */
  fullCode: string;
  name: string;
  isRefrigerated: boolean;
  minCelsius: number | null;
  maxCelsius: number | null;
  isActive: boolean;
  notes: string | null;
}

export interface LedgerAccount {
  id: string;
  name: string;
  code: string | null;
  group: string;
  openingBalance: number;
  openingBalanceType: 'Dr' | 'Cr';
  budgetAmount: number | null;
  budgetPeriod: 'Monthly' | 'Quarterly' | 'Yearly' | null;
  isSystem: boolean;
  isActive: boolean;
  notes: string | null;
}

export interface PrescriberOption {
  id: string;
  name: string;
  registrationNo: string | null;
}

export interface DoctorProfile {
  doctor: { id: string; name: string; registrationNumber: string | null };
  figures: ProfileFigure[];
  /** `salesUnitLabel`: what `qty` counts ("Tablet"). */
  medicines: Array<{
    medicineId: string;
    medicineName: string;
    qty: number;
    salesUnitLabel?: string | null;
    /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
    purchaseUnitLabel?: string | null;
    unitsPerPurchaseUnit?: number;
    value: number;
  }>;
  patients: Array<{
    patientId: string;
    name: string;
    bills: number;
    value: number;
    lastSeen: string | null;
  }>;
  bills: Array<{
    id: string;
    code: string;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    customerName: string | null;
    totalAmount: number;
  }>;
}

/** A pharmacy (counter location) as `GET pharmacy/pharmacies` returns it. */
export interface PharmacyLocation {
  id: string;
  name: string;
  code: string;
  description: string | null;
  branchId: string;
  branchName: string | null;
  stockMode: 'independent' | 'fed' | 'hub';
  warehouseId: string | null;
  warehouseName: string | null;
  parentPharmacyId: string | null;
  parentPharmacyName: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  managerName: string | null;
  managerEmail: string | null;
  managerPhone: string | null;
  isActive: boolean;
  isDefault: boolean;
  stockItemCount: number;
  totalStockQty: number;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  /**
   * On the list: false when the caller may not edit it (another branch, or
   * they are posted at a different pharmacy). Absent from older servers.
   */
  canManage?: boolean;
}

export const locationMastersApi = {
  /** The clinic's pharmacies; refused (empty) while multiple pharmacies is off. */
  pharmacies(includeInactive = false) {
    return apiGet<PharmacyLocation[]>(
      `${P}/pharmacies${toQueryString({ includeInactive: includeInactive || undefined })}`,
    );
  },

  createPharmacy(body: Record<string, unknown>) {
    return apiPost<PharmacyLocation>(`${P}/pharmacies`, body);
  },

  updatePharmacy(id: string, body: Record<string, unknown>) {
    return apiPut<PharmacyLocation>(`${P}/pharmacies/${id}`, body);
  },

  /** Deactivates it; the default pharmacy is refused. */
  deletePharmacy(id: string) {
    return apiDelete(`${P}/pharmacies/${id}`);
  },

  // A false flag is left out rather than sent: the API reads the string
  // "false" as true.
  warehouses(includeInactive = false) {
    return apiGetSafe<Warehouse[]>(
      `${P}/warehouses${toQueryString({ includeInactive: includeInactive || undefined })}`,
      [],
    );
  },

  /** One godown; throws, so a missing godown is not read as an empty one. */
  getWarehouse(id: string) {
    return apiGet<Warehouse>(`${P}/warehouses/${encodeURIComponent(id)}`);
  },

  createWarehouse(body: Record<string, unknown>) {
    return apiPost<Warehouse>(`${P}/warehouses`, body);
  },

  updateWarehouse(id: string, body: Record<string, unknown>) {
    return apiPut<Warehouse>(`${P}/warehouses/${id}`, body);
  },

  deleteWarehouse(id: string) {
    return apiDelete(`${P}/warehouses/${id}`);
  },

  storage(params: { branchId?: string; includeInactive?: boolean } = {}) {
    return apiGetSafe<StorageNode[]>(
      `${P}/storage-locations${toQueryString({
        branchId: params.branchId,
        includeInactive: params.includeInactive || undefined,
      })}`,
      [],
    );
  },

  createStorage(body: Record<string, unknown>) {
    return apiPost<StorageNode>(`${P}/storage-locations`, body);
  },

  updateStorage(id: string, body: Record<string, unknown>) {
    return apiPatch<StorageNode>(`${P}/storage-locations/${id}`, body);
  },

  /** Refused by the server while anything is beneath, placed on or logged at it. */
  deleteStorage(id: string) {
    return apiDelete<{ id: string }>(`${P}/storage-locations/${id}`);
  },
};

export const expenseHeadsApi = {
  list(group: string, params: { search?: string; includeInactive?: boolean } = {}) {
    return apiGetSafe<LedgerAccount[]>(
      `${P}/accounting/ledgers${toQueryString({
        group,
        search: params.search,
        includeInactive: params.includeInactive || undefined,
      })}`,
      [],
    );
  },

  create(body: Record<string, unknown>) {
    return apiPost<LedgerAccount>(`${P}/accounting/ledgers`, body);
  },

  update(id: string, body: Record<string, unknown>) {
    return apiPatch<LedgerAccount>(`${P}/accounting/ledgers/${id}`, body);
  },

  /** Refused by the server once anything has been posted to the head. */
  remove(id: string) {
    return apiDelete(`${P}/accounting/ledgers/${id}`);
  },
};

export const doctorsApi = {
  list() {
    return apiGetSafe<PrescriberOption[]>(`${P}/prescribers/options`, []);
  },

  profile(doctorId: string) {
    return apiGet<DoctorProfile>(`${P}/doctors/${doctorId}/profile`);
  },
};

/** A doctor outside the clinic whose prescriptions the pharmacy fills. */
export interface OutsideDoctor {
  id: string;
  name: string;
  registrationNo: string | null;
  qualification: string | null;
  phone: string | null;
  clinicName: string | null;
  isActive: boolean;
  notes: string | null;
  bills: number;
  lastBillOn: string | null;
  updatedAt: string;
}

export interface OutsideDoctorInput {
  name: string;
  registrationNo?: string;
  qualification?: string;
  phone?: string;
  clinicName?: string;
  notes?: string;
}

export const outsideDoctorsApi = {
  /** Throws, so a failed read is not an empty list. */
  list(params: { search?: string; includeInactive?: boolean } = {}) {
    return apiGet<OutsideDoctor[]>(
      `${P}/outside-doctors${toQueryString({
        search: params.search?.trim() || undefined,
        includeInactive: params.includeInactive || undefined,
      })}`,
    );
  },

  /** For pickers: a list that cannot load leaves an ordinary text box. */
  options() {
    return apiGetSafe<OutsideDoctor[]>(`${P}/outside-doctors`, []);
  },

  create(body: OutsideDoctorInput) {
    return apiPost<OutsideDoctor>(`${P}/outside-doctors`, body);
  },

  update(id: string, body: Partial<OutsideDoctorInput> & { isActive?: boolean }) {
    return apiPatch<OutsideDoctor>(`${P}/outside-doctors/${id}`, body);
  },
};
