/**
 * The calls behind the expiry, low-stock, movement, customer-history,
 * patient-medicine and substitute screens that `pharmacyApi.ts` does not
 * already carry.
 *
 * Reads here throw rather than degrading to empty: each of these screens has
 * an error state of its own, and an empty list after a refused or failed read
 * looks exactly like "nothing expiring", which is the one answer an expiry
 * screen must never give by accident.
 */

import { apiDelete, apiGet, apiGetPaginated, apiPost, toQueryString, type Paginated, type QueryValue } from '../http';
import type { BatchRegister, BatchRegisterRow, Medicine } from '../pharmacyApi';

const P = '/pharmacy';

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

/** `GET pharmacy/picking-sheet` — near-expiry stock in walking order. */
export interface PickingSheetRow extends BatchRegisterRow {
  supplierName?: string | null;
  storageFullCode: string | null;
  storageName: string | null;
  isRefrigerated: boolean;
}

export interface PickingSheet {
  withinDays: number;
  generatedAt: string;
  rows: PickingSheetRow[];
  /** `stockValue` is absent without costs:read. */
  totals: { lineCount: number; stockQty: number; stockValue?: number; unplaced: number };
}

/** What `POST pharmacy/expiry/quarantine-run` moved. */
export interface QuarantineRunResult {
  quarantined: number;
  batches: string[];
}

/** Mirrors `PHARMACY_WRITE_OFF_REASONS` in backend/src/entities/pharmacy.constants.ts. */
export const WRITE_OFF_REASONS = ['Expired', 'Damaged', 'Breakage', 'Theft', 'Recall', 'Other'] as const;
export type WriteOffReason = (typeof WRITE_OFF_REASONS)[number];

export const WRITE_OFF_STATUSES = ['Pending', 'Approved', 'Rejected'] as const;
export type WriteOffStatus = (typeof WRITE_OFF_STATUSES)[number];

/** `WriteOffResponseDto`. */
export interface WriteOffRow {
  id: string;
  code: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNo: string;
  expiryDate: string | null;
  quantity: number;
  /** What `quantity` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** Loose units in one pack (1 when the item has no pack). */
  unitsPerPurchaseUnit?: number;
  /** The pack ("Strip"). */
  purchaseUnitLabel?: string | null;
  /** Both absent without costs:read. */
  unitCost?: number;
  totalCost?: number;
  reason: string;
  status: string;
  requestedByUserId: string;
  requestedByName: string | null;
  requestedAt: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  notes: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface WriteOffRequest {
  batchId: string;
  quantity: number;
  reason: WriteOffReason;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Movement and ageing
// ---------------------------------------------------------------------------

export const MOVEMENT_CLASSES = ['fast', 'medium', 'slow', 'non-moving', 'never-sold'] as const;
export type MovementClass = (typeof MOVEMENT_CLASSES)[number];

/** One row of `GET pharmacy/reports/movement` (`ItemVelocity`). */
export interface MovementItem {
  medicineId: string;
  medicineName: string;
  soldQty: number;
  dailyVelocity: number;
  daysOfCover: number | null;
  onHandQty: number;
  /** What `soldQty` and `onHandQty` count ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** At purchase price: the capital tied up. Absent without costs:read. */
  stockValue?: number;
  movement: MovementClass;
  daysSinceLastSale: number | null;
}

export interface MovementReport {
  period: { from: string; to: string; windowDays: number };
  items: MovementItem[];
  summary: Array<{ movement: MovementClass; count: number; stockValue?: number }>;
}

/** `GET pharmacy/reports/inventory-ageing` (`InventoryAgeingReport`). */
export interface AgeingBucket {
  label: string;
  fromDays: number;
  toDays: number | null;
  batchCount: number;
  stockQty: number;
  /** Absent without costs:read, here and on the rows and totals below. */
  stockValue?: number;
}

export interface AgeingRow {
  batchId: string;
  medicineId: string;
  medicineName: string;
  batchNo: string | null;
  receivedAt: string | null;
  expiryDate: string | null;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  unitCost?: number;
  ageDays: number | null;
  stockValue?: number;
  daysToExpiry: number | null;
}

export interface InventoryAgeingReport {
  asOf: string;
  buckets: AgeingBucket[];
  oldest: AgeingRow[];
  totals: { batchCount: number; stockQty: number; stockValue?: number };
  undated: { batchCount: number; stockValue?: number; note: string };
}

// ---------------------------------------------------------------------------
// Substitution (§5.2)
// ---------------------------------------------------------------------------

/**
 * The medicine a rule names. The API sends `{id, code, name, genericName,
 * strength, dosageForm}` only - no prices or cost - and this is what is read of it.
 */
export interface SubstitutionMedicine {
  id: string;
  code: string;
  name: string;
  strength: string | null;
}

/** A `PharmacySubstitution` row with its two medicines joined. */
export interface SubstitutionRule {
  id: string;
  prescribedMedicineId: string;
  substituteMedicineId: string;
  prescribedMedicine: SubstitutionMedicine | null;
  substituteMedicine: SubstitutionMedicine | null;
  approvedByUserId: string;
  approvedByName: string;
  approvedAt: string;
  isBidirectional: boolean;
  isActive: boolean;
  notes: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** `GET pharmacy/substitutions/options`, in-stock first. */
export interface SubstituteOption {
  medicineId: string;
  name: string;
  strength: string | null;
  stockQty: number;
  /** What `stockQty` counts — the medicine's loose sales unit ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  sellingPrice: number;
  approvedByName: string;
}

export interface SubstitutionInput {
  prescribedMedicineId: string;
  substituteMedicineId: string;
  isBidirectional?: boolean;
  notes?: string;
}

// ---------------------------------------------------------------------------
// A bill's lines (for the patient medicine history)
// ---------------------------------------------------------------------------

export interface SaleLine {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  strength: string | null;
  batchNo: string | null;
  expiryDate: string | null;
  qty: number;
  /** What `qty` counts — the medicine's loose sales unit ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  unitPrice: number;
  totalAmount: number;
  returnedQty?: number;
}

/** The part of `GET pharmacy/pos/sales/:id` the history reads. */
export interface SaleWithLines {
  id: string;
  code: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  createdAt: string;
  items: SaleLine[];
}

// ---------------------------------------------------------------------------

export const stockCareApi = {
  /**
   * `GET pharmacy/batches`, throwing on failure (the shared `batchRegister`
   * degrades to an empty register, which reads as "nothing expiring").
   * `page` is left off on page 1, as the shared one does.
   */
  batchRegister(params: {
    search?: string;
    bucket?: string;
    pharmacyId?: string;
    limit?: number;
    page?: number;
  }): Promise<BatchRegister> {
    const { page, ...rest } = params;
    return apiGet<BatchRegister>(
      `${P}/batches${toQueryString(typeof page === 'number' && page > 1 ? { ...rest, page } : rest)}`,
    );
  },

  /**
   * `GET pharmacy/medicines`, throwing on failure. Filters go in
   * nestjs-paginate's `filter.<column>` form; `pharmacyId` scopes the stock
   * figures to one counter.
   */
  medicines(params: Record<string, QueryValue>): Promise<Paginated<Medicine>> {
    return apiGetPaginated<Medicine>(`${P}/medicines${toQueryString(params)}`);
  },

  pickingSheet(params: { withinDays: number; pharmacyId?: string }): Promise<PickingSheet> {
    return apiGet<PickingSheet>(`${P}/picking-sheet${toQueryString(params)}`);
  },

  quarantineRun(): Promise<QuarantineRunResult> {
    return apiPost<QuarantineRunResult>(`${P}/expiry/quarantine-run`, {});
  },

  /** Only `status`, `dateFrom` and `dateTo` are accepted; anything else is a 400. */
  writeOffs(params: { status?: string; dateFrom?: string; dateTo?: string } = {}): Promise<WriteOffRow[]> {
    return apiGet<WriteOffRow[]>(`${P}/write-offs${toQueryString(params)}`);
  },

  requestWriteOff(body: WriteOffRequest): Promise<WriteOffRow> {
    return apiPost<WriteOffRow>(`${P}/write-offs`, body);
  },

  /** Tenant-wide: the endpoint takes no location. */
  movement(params: { windowDays: number; asOf?: string }): Promise<MovementReport> {
    return apiGet<MovementReport>(`${P}/reports/movement${toQueryString(params)}`);
  },

  /**
   * `dateTo` is the as-of day; the API ignores `dateFrom` here. Tenant-wide
   * unless `warehouseId` limits it to one warehouse's stock.
   */
  inventoryAgeing(params: { dateTo?: string; warehouseId?: string } = {}): Promise<InventoryAgeingReport> {
    return apiGet<InventoryAgeingReport>(`${P}/reports/inventory-ageing${toQueryString(params)}`);
  },

  // `includeInactive` is validated as a boolean *string*, and "false" would be
  // read as a value; it is left off rather than sent false.
  substitutions(params: { prescribedMedicineId?: string; includeInactive?: boolean } = {}): Promise<SubstitutionRule[]> {
    return apiGet<SubstitutionRule[]>(
      `${P}/substitutions${toQueryString({
        prescribedMedicineId: params.prescribedMedicineId,
        includeInactive: params.includeInactive ? 'true' : undefined,
      })}`,
    );
  },

  substituteOptions(prescribedMedicineId: string): Promise<SubstituteOption[]> {
    return apiGet<SubstituteOption[]>(
      `${P}/substitutions/options${toQueryString({ prescribedMedicineId })}`,
    );
  },

  createSubstitution(body: SubstitutionInput): Promise<SubstitutionRule> {
    return apiPost<SubstitutionRule>(`${P}/substitutions`, body);
  },

  /** Flags the approval withdrawn; the row stays for the dispenses made under it. */
  withdrawSubstitution(id: string): Promise<SubstitutionRule> {
    return apiDelete<SubstitutionRule>(`${P}/substitutions/${id}`);
  },

  saleWithLines(id: string): Promise<SaleWithLines> {
    return apiGet<SaleWithLines>(`${P}/pos/sales/${id}`);
  },
};
