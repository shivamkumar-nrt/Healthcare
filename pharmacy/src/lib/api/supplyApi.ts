/**
 * Internal supply - `/pharmacy/supply/*`: requisitions from a pharmacy to its
 * godown or hub, the dispatch notes that answer them, the staff posted at a
 * godown, and the supply dashboard. Kept apart from `pharmacyApi.ts` like the
 * other stock clients.
 *
 * A godown is optional: a hub pharmacy can supply other pharmacies the same
 * way a godown does, so "source" is always a godown or a pharmacy.
 */

import { apiDownload, apiGet, apiPost, apiPut, toQueryString } from '../http';
import type { MovementKind } from '../godownBatchHistory';

const S = '/pharmacy/supply';

export type SupplyLocationType = 'warehouse' | 'pharmacy';

export type RequisitionStatus =
  | 'Draft'
  | 'Submitted'
  | 'Approved'
  | 'Partially Dispatched'
  | 'Fulfilled'
  | 'Cancelled';

export type DispatchStatus = 'In Transit' | 'Received' | 'Cancelled';
export type DispatchKind = 'supply' | 'return';

export interface RequisitionItem {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string | null;
  /** What every quantity on the line counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack it is stocked in ("Strip") and the loose units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  requestedQty: number;
  approvedQty: number | null;
  dispatchedQty: number;
  /** Approved and not yet sent. */
  remainingQty: number;
  notes: string | null;
}

export interface Requisition {
  id: string;
  code: string;
  status: RequisitionStatus;
  pharmacyId: string;
  pharmacyName: string;
  branchId: string;
  sourceType: SupplyLocationType;
  sourceWarehouseId: string | null;
  sourcePharmacyId: string | null;
  sourceName: string;
  isAutoDraft: boolean;
  requiredBy: string | null;
  notes: string | null;
  cancelReason: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  itemCount: number;
  items: RequisitionItem[];
  createdAt: string;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface DispatchItem {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNo: string | null;
  expiryDate: string | null;
  quantity: number;
  receivedQty: number | null;
  /** What `quantity` and `receivedQty` count ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack it is stocked in ("Strip") and the loose units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  unitCost: number;
  discrepancyNote: string | null;
  requisitionItemId: string | null;
}

export interface DispatchNote {
  id: string;
  code: string;
  kind: DispatchKind;
  status: DispatchStatus;
  sourceType: SupplyLocationType;
  sourceWarehouseId: string | null;
  sourcePharmacyId: string | null;
  sourceName: string;
  destinationType: SupplyLocationType;
  destinationWarehouseId: string | null;
  destinationPharmacyId: string | null;
  destinationName: string;
  requisitionId: string | null;
  requisitionCode: string | null;
  totalQty: number;
  totalValue: number;
  notes: string | null;
  cancelReason: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  items: DispatchItem[];
}

export interface SupplySource {
  type: SupplyLocationType;
  id: string;
  name: string;
  branchId: string | null;
}

export interface SupplyDashboard {
  location: SupplySource;
  itemCount: number;
  totalQty: number;
  totalValue: number;
  openRequisitionCount: number;
  openRequisitions: Requisition[];
  inTransitCount: number;
  inTransit: DispatchNote[];
  nearExpiry: Array<{
    medicineId: string;
    medicineName: string;
    batchId: string;
    batchNo: string;
    expiryDate: string;
    daysToExpiry: number;
    qty: number;
    /** What `qty` counts ("Tablet"). */
    salesUnitLabel?: string | null;
    /** The pack it is stocked in ("Strip") and the loose units in one. */
    purchaseUnitLabel?: string | null;
    unitsPerPurchaseUnit?: number;
  }>;
  fedPharmacies: Array<{
    pharmacyId: string;
    pharmacyName: string;
    belowReorderCount: number;
  }>;
  purchaseSuggestions: Array<{
    medicineId: string;
    medicineName: string;
    onHand: number;
    reorderLevel: number;
    suggestedQty: number;
    /** What the three quantities count ("Tablet"). */
    salesUnitLabel?: string | null;
    /** The pack it is stocked in ("Strip") and the loose units in one. */
    purchaseUnitLabel?: string | null;
    unitsPerPurchaseUnit?: number;
  }>;
}

export interface WarehouseStaffMember {
  userId: string;
  name: string;
  email: string | null;
}

export interface RequisitionInput {
  pharmacyId: string;
  /** Godown mode: the godown asked, when not the one that supplies the pharmacy. */
  sourceWarehouseId?: string;
  items: Array<{ medicineId: string; requestedQty: number; notes?: string }>;
  requiredBy?: string;
  notes?: string;
  submit?: boolean;
}

export interface DispatchInput {
  requisitionId?: string;
  kind?: DispatchKind;
  sourceWarehouseId?: string;
  sourcePharmacyId?: string;
  destinationPharmacyId?: string;
  items?: Array<{ medicineId: string; quantity: number; batchId?: string; requisitionItemId?: string }>;
  notes?: string;
}

/** One batch's passbook at a godown: a page of movements and totals over all of them. */
export interface GodownBatchHistory {
  warehouse: { id: string; name: string };
  batch: {
    id: string;
    batchNo: string;
    expiryDate: string | null;
    mrp: number | null;
    medicineId: string;
    medicineName: string;
    medicineCode: string | null;
    /** What every quantity in the passbook counts ("Tablet"). */
    salesUnitLabel?: string | null;
    /** The pack the held stock is shown in ("Strip") and units in one. */
    purchaseUnitLabel?: string | null;
    unitsPerPurchaseUnit?: number;
  };
  summary: {
    opening: number;
    received: number;
    cameBack: number;
    adjusted: number;
    sentOut: number;
    writtenOff: number;
    ledgerHeld: number;
    held: number;
    matches: boolean;
    movements: number;
    firstAt: string | null;
    lastAt: string | null;
  };
  rows: Array<{
    id: string;
    code: string;
    transactionDate: string;
    type: string;
    kind: MovementKind;
    delta: number;
    previousStock: number;
    newStock: number;
    referenceType: string | null;
    referenceCode: string | null;
    reason: string | null;
  }>;
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
}

const id = (value: string) => encodeURIComponent(value);

export const supplyApi = {
  listRequisitions(
    query: {
      status?: RequisitionStatus;
      pharmacyId?: string;
      sourceWarehouseId?: string;
      sourcePharmacyId?: string;
    } = {},
  ): Promise<Requisition[]> {
    return apiGet<Requisition[]>(`${S}/requisitions${toQueryString(query)}`);
  },

  getRequisition(requisitionId: string): Promise<Requisition> {
    return apiGet<Requisition>(`${S}/requisitions/${id(requisitionId)}`);
  },

  createRequisition(input: RequisitionInput): Promise<Requisition> {
    return apiPost<Requisition>(`${S}/requisitions`, input);
  },

  updateRequisition(
    requisitionId: string,
    input: Omit<RequisitionInput, 'pharmacyId' | 'submit'>,
  ): Promise<Requisition> {
    return apiPut<Requisition>(`${S}/requisitions/${id(requisitionId)}`, input);
  },

  submitRequisition(requisitionId: string): Promise<Requisition> {
    return apiPost<Requisition>(`${S}/requisitions/${id(requisitionId)}/submit`, {});
  },

  /** Lines left out are approved as asked. */
  approveRequisition(
    requisitionId: string,
    items: Array<{ itemId: string; approvedQty: number }> = [],
  ): Promise<Requisition> {
    return apiPost<Requisition>(`${S}/requisitions/${id(requisitionId)}/approve`, { items });
  },

  cancelRequisition(requisitionId: string, reason: string): Promise<Requisition> {
    return apiPost<Requisition>(`${S}/requisitions/${id(requisitionId)}/cancel`, { reason });
  },

  /** A draft for everything at or below reorder level; null when nothing is short. */
  suggestRequisition(pharmacyId: string): Promise<Requisition | null> {
    return apiPost<Requisition | null>(`${S}/requisitions/suggest`, { pharmacyId });
  },

  listDispatchNotes(
    query: {
      status?: DispatchStatus;
      warehouseId?: string;
      pharmacyId?: string;
      requisitionId?: string;
    } = {},
  ): Promise<DispatchNote[]> {
    return apiGet<DispatchNote[]>(`${S}/dispatch-notes${toQueryString(query)}`);
  },

  getDispatchNote(noteId: string): Promise<DispatchNote> {
    return apiGet<DispatchNote>(`${S}/dispatch-notes/${id(noteId)}`);
  },

  dispatch(input: DispatchInput): Promise<DispatchNote> {
    return apiPost<DispatchNote>(`${S}/dispatch-notes`, input);
  },

  /** Lines left out arrived in full; a short line needs a note. */
  receive(
    noteId: string,
    items: Array<{ itemId: string; receivedQty: number; discrepancyNote?: string }> = [],
  ): Promise<DispatchNote> {
    return apiPost<DispatchNote>(`${S}/dispatch-notes/${id(noteId)}/receive`, { items });
  },

  cancelDispatch(noteId: string, reason: string): Promise<DispatchNote> {
    return apiPost<DispatchNote>(`${S}/dispatch-notes/${id(noteId)}/cancel`, { reason });
  },

  downloadChallan(noteId: string, code: string): Promise<void> {
    return apiDownload(`${S}/dispatch-notes/${id(noteId)}/challan`, `${code || 'challan'}.pdf`);
  },

  sources(): Promise<SupplySource[]> {
    return apiGet<SupplySource[]>(`${S}/sources`);
  },

  dashboard(source: SupplySource): Promise<SupplyDashboard> {
    return apiGet<SupplyDashboard>(
      `${S}/dashboard${toQueryString(
        source.type === 'warehouse' ? { warehouseId: source.id } : { pharmacyId: source.id },
      )}`,
    );
  },

  listStaff(warehouseId: string): Promise<WarehouseStaffMember[]> {
    return apiGet<WarehouseStaffMember[]>(`${S}/warehouses/${id(warehouseId)}/staff`);
  },

  batchHistory(
    warehouseId: string,
    batchId: string,
    query: {
      page?: number;
      limit?: number;
      order?: 'asc' | 'desc';
      kind?: MovementKind;
      dateFrom?: string;
      dateTo?: string;
    } = {},
  ): Promise<GodownBatchHistory> {
    return apiGet<GodownBatchHistory>(
      `${S}/warehouses/${id(warehouseId)}/batches/${id(batchId)}/history${toQueryString(query)}`,
    );
  },

  setStaff(warehouseId: string, userIds: string[]): Promise<WarehouseStaffMember[]> {
    return apiPut<WarehouseStaffMember[]>(`${S}/warehouses/${id(warehouseId)}/staff`, { userIds });
  },
};

/** Requisition statuses a pharmacy can still act on. */
export const OPEN_REQUISITION_STATUSES: RequisitionStatus[] = [
  'Draft',
  'Submitted',
  'Approved',
  'Partially Dispatched',
];
