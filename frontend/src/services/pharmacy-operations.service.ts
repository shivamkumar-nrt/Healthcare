import { ApiEndpoints } from "@/config/api";
import { clientApi } from "@/lib/client-api";

/**
 * Replacements, home delivery, and the rate & discount master (§1, §5, §7).
 *
 * A third pharmacy service rather than more methods on the other two, matching
 * the backend's own split: these three features share nothing with the books
 * and nothing with stock movement, and each is small.
 */

export type ReplacementDirection = "Issue" | "Receive";
export type ReplacementStatus = "Pending" | "Completed" | "Cancelled";
export type ReplacementReason =
  | "Damaged"
  | "Breakage"
  | "Expired"
  | "Wrong Item"
  | "Patient Complaint"
  | "Recall"
  | "Other";

export interface PharmacyReplacement {
  id: string;
  code: string;
  direction: ReplacementDirection;
  replacementDate: string;
  medicineId: string;
  medicineName: string | null;
  medicineCode: string | null;
  batchNo: string | null;
  quantity: number;
  replacementMedicineId: string | null;
  replacementMedicineName: string | null;
  replacementBatchNo: string | null;
  patientId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  counterpartyName: string | null;
  againstReference: string | null;
  reason: ReplacementReason;
  status: ReplacementStatus;
  goodsValue: number;
  completedAt: string | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
}

export type DeliveryStatus =
  | "Pending"
  | "Dispatched"
  | "Delivered"
  | "Failed"
  | "Cancelled";

export interface PharmacyDelivery {
  id: string;
  code: string;
  saleId: string;
  patientId: string | null;
  recipientName: string;
  recipientPhone: string | null;
  address: string;
  pincode: string | null;
  scheduledFor: string | null;
  scheduledSlot: string | null;
  status: DeliveryStatus;
  assignedTo: string | null;
  courier: string | null;
  trackingRef: string | null;
  deliveryCharge: number;
  codAmount: number;
  codCollected: boolean;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  failureReason: string | null;
  attemptCount: number;
  notes: string | null;
  createdAt: string;
}

export interface PharmacyDeliveryLog {
  rows: PharmacyDelivery[];
  counts: {
    pending: number;
    dispatched: number;
    delivered: number;
    failed: number;
  };
  /** Cash a rider is still carrying — out of the shop until they return. */
  outstandingCod: number;
}

export type RateRuleType = "Scheme" | "PartyRate";
export type RateBasis = "Percent" | "FixedRate";

export interface PharmacyRateRule {
  id: string;
  ruleType: RateRuleType;
  name: string;
  medicineId: string | null;
  medicineName: string | null;
  manufacturer: string | null;
  category: string | null;
  supplierId: string | null;
  supplierName: string | null;
  patientId: string | null;
  buyQty: number | null;
  freeQty: number | null;
  rateBasis: RateBasis | null;
  discountPercent: number | null;
  fixedRate: number | null;
  validFrom: string;
  validTo: string;
  isActive: boolean;
  notes: string | null;
}

export interface RatePreview {
  medicineId: string;
  medicineName: string;
  quantity: number;
  listRate: number;
  effectiveRate: number;
  discountAmount: number;
  appliedPartyRate: PharmacyRateRule | null;
  appliedScheme: PharmacyRateRule | null;
  freeUnits: number;
  asOn: string;
}

const query = (filters: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(filters)) {
    if (rawValue === undefined || rawValue === null) continue;
    const value = String(rawValue).trim();
    if (!value || value === "all") continue;
    params.set(key, value);
  }
  const search = params.toString();
  return search ? `?${search}` : "";
};

const get = <T>(endpoint: string) =>
  clientApi<T>(endpoint, { cache: "no-store" });

const send = <T>(endpoint: string, method: string, body?: unknown) =>
  clientApi<T>(endpoint, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const pharmacyOperationsService = {
  // §1 Replacements
  listReplacements(
    filters: {
      direction?: ReplacementDirection;
      status?: ReplacementStatus;
      search?: string;
      from?: string;
      to?: string;
    } = {},
  ) {
    return get<PharmacyReplacement[]>(
      `${ApiEndpoints.Pharmacy.Replacements}${query(filters)}`,
    );
  },

  createReplacement(payload: {
    direction: ReplacementDirection;
    replacementDate: string;
    medicineId: string;
    quantity: number;
    reason: ReplacementReason;
    batchNo?: string;
    replacementMedicineId?: string;
    replacementBatchNo?: string;
    patientId?: string;
    supplierId?: string;
    counterpartyName?: string;
    againstReference?: string;
    notes?: string;
  }) {
    return send<PharmacyReplacement>(
      ApiEndpoints.Pharmacy.Replacements,
      "POST",
      payload,
    );
  },

  completeReplacement(
    id: string,
    payload: { replacementBatchNo?: string; notes?: string } = {},
  ) {
    return send<PharmacyReplacement>(
      ApiEndpoints.Pharmacy.ReplacementComplete(id),
      "POST",
      payload,
    );
  },

  cancelReplacement(id: string, reason: string) {
    return send<PharmacyReplacement>(
      ApiEndpoints.Pharmacy.ReplacementCancel(id),
      "POST",
      { reason },
    );
  },

  // §5 Home delivery
  listDeliveries(
    filters: {
      status?: DeliveryStatus;
      search?: string;
      from?: string;
      to?: string;
    } = {},
  ) {
    return get<PharmacyDeliveryLog>(
      `${ApiEndpoints.Pharmacy.Deliveries}${query(filters)}`,
    );
  },

  createDelivery(payload: {
    saleId: string;
    recipientName: string;
    address: string;
    recipientPhone?: string;
    pincode?: string;
    scheduledFor?: string;
    scheduledSlot?: string;
    assignedTo?: string;
    courier?: string;
    deliveryCharge?: number;
    codAmount?: number;
    notes?: string;
  }) {
    return send<PharmacyDelivery>(
      ApiEndpoints.Pharmacy.Deliveries,
      "POST",
      payload,
    );
  },

  updateDeliveryStatus(
    id: string,
    payload: {
      status: "Dispatched" | "Delivered" | "Failed" | "Cancelled";
      assignedTo?: string;
      courier?: string;
      trackingRef?: string;
      failureReason?: string;
      codCollected?: boolean;
    },
  ) {
    return send<PharmacyDelivery>(
      ApiEndpoints.Pharmacy.DeliveryStatus(id),
      "PATCH",
      payload,
    );
  },

  // §7 Rate & discount master
  listRateRules(
    filters: {
      ruleType?: RateRuleType;
      activeOn?: string;
      search?: string;
      includeInactive?: boolean;
    } = {},
  ) {
    return get<PharmacyRateRule[]>(
      `${ApiEndpoints.Pharmacy.RateRules}${query(filters)}`,
    );
  },

  createRateRule(payload: Partial<PharmacyRateRule>) {
    return send<PharmacyRateRule>(
      ApiEndpoints.Pharmacy.RateRules,
      "POST",
      payload,
    );
  },

  updateRateRule(id: string, payload: Partial<PharmacyRateRule>) {
    return send<PharmacyRateRule>(
      ApiEndpoints.Pharmacy.RateRuleById(id),
      "PATCH",
      payload,
    );
  },

  deleteRateRule(id: string) {
    return send<{ id: string; deleted: boolean }>(
      ApiEndpoints.Pharmacy.RateRuleById(id),
      "DELETE",
    );
  },

  previewRate(filters: {
    medicineId: string;
    quantity: number;
    on?: string;
    supplierId?: string;
    patientId?: string;
  }) {
    return get<RatePreview>(
      `${ApiEndpoints.Pharmacy.RateRulePreview}${query(filters)}`,
    );
  },
};
