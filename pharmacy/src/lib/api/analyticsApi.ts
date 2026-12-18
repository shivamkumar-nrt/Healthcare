/**
 * The reads behind `/analytics` and `/alerts`, typed to what the backend
 * actually returns.
 *
 * `reportsApi` in `pharmacyApi.ts` already names most of these routes, but it
 * types every one as a loose `ReportRows` and swallows failures to `null`.
 * Both pages here have an error state per panel, and an empty table after a
 * refused or failed read looks exactly like "nothing to report" - the one
 * answer an alert list must never give by accident. So these reads throw.
 *
 * Every shape below was read off the service that builds it
 * (backend/src/modules-tenant/pharmacy/pharmacy.service.ts and the pure
 * builders beside it); the comment on each names where.
 *
 * `branchId` is sent only to routes whose query DTO declares it: the API
 * refuses unknown query fields, and for those routes the branch interceptor
 * already narrows to the active branch from `x-active-branch-id` when none is
 * named.
 */

import { apiGet, apiGetPaginated, toQueryString, type Paginated } from '../http';
import type {
  BatchRegister,
  H1RegisterEntry,
  Medicine,
  MedicineSummary,
  ReorderReport,
  StockTransferRow,
} from '../pharmacyApi';

const P = '/pharmacy';

// ---------------------------------------------------------------------------
// Sales - `reports/sales` (pharmacy.reports.ts buildSalesReport)
// ---------------------------------------------------------------------------

/** Mirrors `SALES_REPORT_GROUPINGS` in backend pharmacy.reports.ts. */
export const SALES_GROUPINGS = [
  'item',
  'category',
  'operator',
  'tender',
  'doctor',
  'patient',
  'day',
  'month',
  'branch',
  'department',
  'manufacturer',
] as const;
export type SalesGrouping = (typeof SALES_GROUPINGS)[number];

export interface SalesReportRow {
  key: string;
  label: string;
  billCount: number;
  qty: number;
  /** What `qty` counts, on item rows only (absent for other groupings and totals). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  taxAmount: number;
  netAmount: number;
  /** Absent (not zero) without costs:read; the screen shows them only with CAN_VIEW_COSTS. */
  cogs?: number;
  margin?: number;
  marginPercent?: number;
}

export interface SalesReport {
  period: { from: string; to: string };
  groupBy: SalesGrouping;
  rows: SalesReportRow[];
  totals: SalesReportRow;
  /** Bill edits, kept out of the rows the way the GST returns keep them out. */
  adjustmentAmount: number;
}

// ---------------------------------------------------------------------------
// Purchase - `reports/grn-register`, `returns/purchase-register`
// ---------------------------------------------------------------------------

export interface GrnRegisterRow {
  id: string;
  code: string;
  receiptDate: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string | null;
  supplierInvoiceDate: string | null;
  lineCount: number;
  chargedQty: number;
  freeQty: number;
  /** The pack the quantities are in ("Strip"); null when the lines are mixed. */
  purchaseUnitLabel?: string | null;
  totalValue: number;
  unmatched: boolean;
}

export interface GrnRegisterReport {
  period: { from: string; to: string };
  rows: GrnRegisterRow[];
  suppliers: Array<{ supplierId: string; supplierName: string; receipts: number; totalValue: number }>;
  totals: { receipts: number; totalValue: number; chargedQty: number; freeQty: number; unmatched: number };
}

export interface PurchaseRegisterRow {
  supplierName: string;
  supplierGstin: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalAmount: number;
}

export interface PurchaseRegisterReport {
  period: { from: string; to: string };
  rows: PurchaseRegisterRow[];
  totals: Omit<PurchaseRegisterRow, 'supplierName' | 'supplierGstin' | 'invoiceNumber' | 'invoiceDate'>;
}

// ---------------------------------------------------------------------------
// Inventory - valuation, closing stock, ageing
// ---------------------------------------------------------------------------

/** Mirrors `ValuationBasis` in backend pharmacy.valuation.ts. */
export const VALUATION_BASES = ['BatchActual', 'WeightedAverage', 'Fifo', 'Replacement'] as const;
export type ValuationBasis = (typeof VALUATION_BASES)[number];

export interface StockValuationReport {
  rows: Array<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    category: string | null;
    stockQty: number;
    /** What `stockQty` counts ("Tablet"). */
    salesUnitLabel?: string | null;
    values: Record<ValuationBasis, number>;
    weightedAverageUnitCost: number;
  }>;
  totals: Record<ValuationBasis, number>;
  itemCount: number;
  stockQty: number;
  uncostedItemCount: number;
  basisSpreadPercent: number;
}

export interface ClosingStockReport {
  asOfDate: string;
  rows: Array<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    category: string | null;
    batchId: string | null;
    stockQty: number;
    /** What `stockQty` counts ("Tablet"). */
    salesUnitLabel?: string | null;
    /** The pack stock is shown in ("Strip") and the units in one. */
    purchaseUnitLabel?: string | null;
    unitsPerPurchaseUnit?: number;
    unitCost?: number;
    stockValue?: number;
  }>;
  totals: { lineCount: number; stockQty: number; stockValue?: number };
  valuationBasis: string;
}

export interface InventoryAgeingReport {
  asOf: string;
  buckets: Array<{
    label: string;
    fromDays: number;
    toDays: number | null;
    batchCount: number;
    stockQty: number;
    stockValue?: number;
  }>;
  oldest: Array<{
    batchId: string;
    medicineId: string;
    medicineName: string;
    batchNo: string | null;
    receivedAt: string | null;
    expiryDate: string | null;
    stockQty: number;
    /** What `stockQty` counts ("Tablet"). */
    salesUnitLabel?: string | null;
    unitCost?: number;
    ageDays: number | null;
    stockValue?: number;
    daysToExpiry: number | null;
  }>;
  totals: { batchCount: number; stockQty: number; stockValue?: number };
  undated: { batchCount: number; stockValue?: number; note: string };
}

// ---------------------------------------------------------------------------
// Profit - `reports/margin` (pharmacy.margin-report.ts)
// ---------------------------------------------------------------------------

export interface MarginReport {
  period: { from: string; to: string };
  rows: Array<{
    medicineId: string;
    medicineName: string;
    category: string | null;
    /** What `qty` counts — the item's loose unit, e.g. "Tablet". */
    salesUnitLabel?: string | null;
    /** Loose units in one pack (1 when the item has no pack). */
    unitsPerPurchaseUnit?: number;
    /** The pack ("Strip"). */
    purchaseUnitLabel?: string | null;
    qty: number;
    revenue: number;
    cost: number;
    marginAmount: number;
    marginPercent: number;
  }>;
  totals: { revenue: number; cost: number; marginAmount: number; marginPercent: number };
  unpriced: { lineCount: number; revenue: number; note: string };
}

// ---------------------------------------------------------------------------
// Customer - `reports/patient-credit`
// ---------------------------------------------------------------------------

export interface PatientCreditRow {
  key: string;
  patientId: string | null;
  customerName: string;
  customerMobile: string | null;
  billCount: number;
  outstanding: number;
  oldestInvoiceDate: string;
  oldestDays: number;
  buckets: { current: number; days30: number; days60: number; days90Plus: number };
}

export interface PatientCreditReport {
  asOf: string;
  rows: PatientCreditRow[];
  totals: {
    customers: number;
    bills: number;
    outstanding: number;
    current: number;
    days30: number;
    days60: number;
    days90Plus: number;
  };
}

// ---------------------------------------------------------------------------
// Supplier - recovery, payables ageing, due schedule
// ---------------------------------------------------------------------------

export interface SupplierRecoveryRow {
  supplierId: string | null;
  supplierName: string;
  /** The four values are absent without costs:read; the quantities and percents stay. */
  writtenOffValue?: number;
  writtenOffQty: number;
  returnedValue?: number;
  returnedQty: number;
  settledValue?: number;
  unrecoveredValue?: number;
  recoveryPercent: number;
  settlementPercent: number;
}

export interface SupplierRecoveryReport {
  period: { from: string; to: string };
  rows: SupplierRecoveryRow[];
  totals: SupplierRecoveryRow;
}

/** Mirrors `PAYABLE_AGEING_BUCKETS` in backend pharmacy.payables.ts. */
export type PayableAgeingBucket = 'notDue' | 'days1To30' | 'days31To60' | 'days61To90' | 'over90';

export interface PayablesAgeingRow {
  bucket: PayableAgeingBucket;
  label: string;
  billCount: number;
  outstanding: number;
}

export interface PayablesAgeingReport {
  asOfDate: string;
  pendingReturnCredits: Array<{ supplierId: string; supplierName: string; claimedAmount: number }>;
  pendingReturnTotal: number;
  pendingReturnNote: string;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    outstanding: number;
    buckets: PayablesAgeingRow[];
    oldestOverdueDays: number;
  }>;
  totals: PayablesAgeingRow[];
  outstanding: number;
}

export type DueBucketKey = 'overdue' | 'due-now' | 'due-soon' | 'later' | 'undated';

export interface SupplierDueSchedule {
  asOf: string;
  horizonDays: number;
  buckets: Array<{ key: DueBucketKey; label: string; billCount: number; amount: number }>;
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

// ---------------------------------------------------------------------------
// Doctor - `reports/rx-conversion`
// ---------------------------------------------------------------------------

export interface RxConversionRow {
  doctorId: string | null;
  doctorName: string;
  prescriptions: number;
  dispensed: number;
  conversionPercent: number;
}

export interface RxConversionReport {
  period: { from: string; to: string };
  rows: RxConversionRow[];
  totals: RxConversionRow;
}

// ---------------------------------------------------------------------------
// Payment - `reports/day-end`
// ---------------------------------------------------------------------------

export interface DayEndReport {
  date: string;
  billCount: number;
  adjustmentCount: number;
  billedAmount: number;
  methods: Array<{ method: string; collected: number; refunded: number; net: number }>;
  walletSettled: number;
  dueAmount: number;
  expectedCash: number;
  expectedBanked: number;
  expectedTotal: number;
}

// ---------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------

export interface UnclaimedWriteOffsReport {
  period: { from: string | null; to: string | null };
  rows: Array<{
    writeOffId: string;
    code: string;
    medicineName: string;
    /** What `quantity` counts — the item's loose unit, e.g. "Tablet". */
    salesUnitLabel?: string | null;
    /** Loose units in one pack (1 when the item has no pack). */
    unitsPerPurchaseUnit?: number;
    /** The pack ("Strip"). */
    purchaseUnitLabel?: string | null;
    batchNo: string | null;
    reason: string;
    quantity: number;
    lostValue?: number;
    approvedAt: string | null;
    supplierId: string | null;
    supplierName: string | null;
  }>;
  totalLostValue?: number;
  note: string;
}

export interface OutstandingRefundsReport {
  rows: Array<{
    creditNoteId: string;
    noteNumber: string;
    noteDate: string;
    patientId: string | null;
    customerName: string;
    totalAmount: number;
    refundedAmount: number;
    adjustedAgainstDueAmount: number;
    outstandingAmount: number;
    refundMethod: string | null;
    daysOutstanding: number;
  }>;
  totalOutstanding: number;
  note: string;
}

/** Mirrors `LEDGER_SCOPES` in backend pharmacy.ledger-seal.ts. */
export const LEDGER_SCOPES = ['StockLedger', 'ActivityLog'] as const;
export type LedgerScope = (typeof LEDGER_SCOPES)[number];

export type SealVerdict = 'intact' | 'content-changed' | 'chain-broken' | 'row-count-changed';

export interface LedgerVerification {
  scope: LedgerScope;
  sealCount: number;
  checks: Array<{
    sealId: string;
    periodStart: string;
    periodEnd: string;
    verdict: SealVerdict;
    expectedRowCount: number;
    actualRowCount: number;
    detail: string;
  }>;
  intact: boolean;
  firstBreakAt: string | null;
  coverage: string;
}

// ---------------------------------------------------------------------------
// Dashboard - `reports/ops-kpi` (dto/ops-report.dto.ts OpsKpiReport)
// ---------------------------------------------------------------------------

export interface OpsKpiReport {
  period: { from: string; to: string; days: number };
  bills: { count: number; perDay: number; averageValue: number; averageItems: number };
  netSales: number;
  prescriptionLinkedPercent: number;
  reminderOutcome: {
    windowDays: number;
    remindersSent: number;
    patientsReminded: number;
    patientsReturned: number;
    returnRatePercent: number;
  };
  stockOuts: number;
  /** Absent without costs:read. */
  nearExpiryValueAtRisk?: number;
}

// ---------------------------------------------------------------------------
// Alerts-only reads
// ---------------------------------------------------------------------------

/** One row of `refills/worklist` - `due` and `blocked` share it. */
export interface RefillDueRow {
  prescriptionId: string;
  consultationId: string;
  patientId: string | null;
  patientName: string | null;
  medicineId: string;
  medicineName: string | null;
  dispensedOn: string;
  dispensedQty: number;
  runOutDate: string | null;
  daysUntilRunOut: number | null;
  refillsAuthorised: number | null;
  refillsUsed: number;
  validUntil: string | null;
  blockedReason?: string | null;
  requiresReviewAppointment?: boolean;
}

/**
 * `GET refills/worklist` returns this object, not an array - `pharmacyApi`'s
 * `refillWorklist` is typed as a row array, which matches nothing on the wire.
 */
export interface RefillWorklist {
  asOf: string;
  remindDaysBefore?: number;
  due: RefillDueRow[];
  blocked: RefillDueRow[];
}

/** `GET cold-chain/gaps` - an array (pharmacy.cold-chain.ts ColdChainGap). */
export interface ColdChainGap {
  locationId: string;
  fullCode: string;
  hoursSinceReading: number | null;
  message: string;
}

export interface CashClosurePreview {
  businessDate: string;
  openingFloat: number;
  openingFloatIsAssumed: boolean;
  cashCollected: number;
  cashRefunded: number;
  cashBanked: number;
  expectedCash: number;
  varianceTolerance: number;
  /** The closure already recorded for this day and drawer, if any. */
  existing: Record<string, unknown> | null;
  note: string;
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

interface Period {
  dateFrom: string;
  dateTo: string;
}

export const analyticsApi = {
  sales(
    query: Period & {
      groupBy: SalesGrouping;
      branchId?: string;
      /** A company row's key: only that company's lines. */
      manufacturer?: string;
    },
  ): Promise<SalesReport> {
    return apiGet<SalesReport>(`${P}/reports/sales${toQueryString({ ...query })}`);
  },

  grnRegister(query: Period): Promise<GrnRegisterReport> {
    return apiGet<GrnRegisterReport>(`${P}/reports/grn-register${toQueryString({ ...query })}`);
  },

  purchaseRegister(query: Period): Promise<PurchaseRegisterReport> {
    return apiGet<PurchaseRegisterReport>(
      `${P}/returns/purchase-register${toQueryString({ ...query })}`,
    );
  },

  /** Takes no period: valuation is of the shelf as it stands. */
  stockValuation(): Promise<StockValuationReport> {
    return apiGet<StockValuationReport>(`${P}/reports/stock-valuation`);
  },

  closingStock(query: { asOfDate: string; branchId?: string }): Promise<ClosingStockReport> {
    return apiGet<ClosingStockReport>(`${P}/reports/closing-stock${toQueryString({ ...query })}`);
  },

  /**
   * The route reads `dateTo` as the as-of day and ignores `dateFrom`.
   * `warehouseId` limits it to the stock held in one warehouse.
   */
  inventoryAgeing(query: { dateTo: string; warehouseId?: string }): Promise<InventoryAgeingReport> {
    return apiGet<InventoryAgeingReport>(
      `${P}/reports/inventory-ageing${toQueryString({ ...query })}`,
    );
  },

  /** `branchId` narrows to one clinic branch's bills (`MarginReportQueryDto`). */
  margin(query: Period & { branchId?: string }): Promise<MarginReport> {
    return apiGet<MarginReport>(`${P}/reports/margin${toQueryString({ ...query })}`);
  },

  patientCredit(
    query: { asOf?: string; branchId?: string; minOutstanding?: number } = {},
  ): Promise<PatientCreditReport> {
    return apiGet<PatientCreditReport>(`${P}/reports/patient-credit${toQueryString({ ...query })}`);
  },

  supplierRecovery(query: Period): Promise<SupplierRecoveryReport> {
    return apiGet<SupplierRecoveryReport>(
      `${P}/reports/supplier-recovery${toQueryString({ ...query })}`,
    );
  },

  payablesAgeing(query: { asOfDate?: string } = {}): Promise<PayablesAgeingReport> {
    return apiGet<PayablesAgeingReport>(`${P}/payables/ageing${toQueryString({ ...query })}`);
  },

  payablesDueSchedule(
    query: { asOfDate?: string; withinDays?: number } = {},
  ): Promise<SupplierDueSchedule> {
    return apiGet<SupplierDueSchedule>(`${P}/payables/due-schedule${toQueryString({ ...query })}`);
  },

  rxConversion(query: Period & { branchId?: string }): Promise<RxConversionReport> {
    return apiGet<RxConversionReport>(`${P}/reports/rx-conversion${toQueryString({ ...query })}`);
  },

  dayEnd(query: { date: string; branchId?: string; pharmacyId?: string }): Promise<DayEndReport> {
    return apiGet<DayEndReport>(`${P}/reports/day-end${toQueryString({ ...query })}`);
  },

  unclaimedWriteOffs(query: Period): Promise<UnclaimedWriteOffsReport> {
    return apiGet<UnclaimedWriteOffsReport>(
      `${P}/reports/unclaimed-write-offs${toQueryString({ ...query })}`,
    );
  },

  outstandingRefunds(query: Period): Promise<OutstandingRefundsReport> {
    return apiGet<OutstandingRefundsReport>(
      `${P}/reports/outstanding-refunds${toQueryString({ ...query })}`,
    );
  },

  verifyLedger(scope: LedgerScope): Promise<LedgerVerification> {
    return apiGet<LedgerVerification>(`${P}/ledger-seals/verify${toQueryString({ scope })}`);
  },

  h1Register(query: Period): Promise<H1RegisterEntry[]> {
    return apiGet<H1RegisterEntry[]>(`${P}/h1-register${toQueryString({ ...query })}`);
  },

  opsKpi(query: Period & { branchId?: string }): Promise<OpsKpiReport> {
    return apiGet<OpsKpiReport>(`${P}/reports/ops-kpi${toQueryString({ ...query })}`);
  },

  // --- alerts -------------------------------------------------------------

  medicineSummary(): Promise<MedicineSummary> {
    return apiGet<MedicineSummary>(`${P}/medicines/summary`);
  },

  /** Items in the given statuses, lowest stock first. The API caps a page at 100. */
  medicinesInStatus(statuses: readonly string[], limit = 100): Promise<Paginated<Medicine>> {
    return apiGetPaginated<Medicine>(
      `${P}/medicines${toQueryString({
        'filter.status': `$in:${statuses.join(',')}`,
        sortBy: 'stockQty:ASC',
        limit,
      })}`,
    );
  },

  /** Nearest expiry first; `summary` counts every match, not just these rows. */
  batchRegister(limit = 300): Promise<BatchRegister> {
    return apiGet<BatchRegister>(`${P}/batches${toQueryString({ limit })}`);
  },

  reorderSuggestions(): Promise<ReorderReport> {
    return apiGet<ReorderReport>(`${P}/reorder-suggestions`);
  },

  refillWorklist(query: { remindDaysBefore?: number } = {}): Promise<RefillWorklist> {
    return apiGet<RefillWorklist>(`${P}/refills/worklist${toQueryString({ ...query })}`);
  },

  inTransitTransfers(): Promise<StockTransferRow[]> {
    return apiGet<StockTransferRow[]>(`${P}/transfers/in-transit`);
  },

  coldChainGaps(): Promise<ColdChainGap[]> {
    return apiGet<ColdChainGap[]>(`${P}/cold-chain/gaps`);
  },

  cashClosurePreview(query: { date: string; pharmacyId?: string }): Promise<CashClosurePreview> {
    return apiGet<CashClosurePreview>(`${P}/cash-closures/preview${toQueryString({ ...query })}`);
  },
};
