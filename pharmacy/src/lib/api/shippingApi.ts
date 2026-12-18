/**
 * Typed access for the Shipping screen: the courier master and courier
 * shipments on top of home delivery (backend pharmacy-shipping.controller.ts).
 *
 * Built on the same `http` helper as every other screen, so the URL, envelope
 * and active-branch header rules are shared. Reads throw rather than degrade
 * to empty: "could not load" must not look like "nothing shipped".
 */

import { apiDelete, apiGet, apiGetPaginated, apiPatch, apiPost, toQueryString, type Paginated } from '../http';

const P = '/pharmacy';

/** `PHARMACY_SHIPMENT_STATUSES` (backend entities/pharmacy-shipping.constants.ts). */
export const SHIPMENT_STATUSES = ['booked', 'in_transit', 'out_for_delivery', 'delivered', 'rto', 'lost'] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/** `PHARMACY_SHIPMENT_MOVES`: every status but `booked`, which is what shipping does. */
export type ShipmentMove = Exclude<ShipmentStatus, 'booked'>;

/** `CourierResponseDto`. */
export interface Courier {
  id: string;
  name: string;
  code: string;
  trackingUrlTemplate: string;
  contactPhone: string | null;
  supportsCod: boolean;
  active: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourierInput {
  name: string;
  code: string;
  trackingUrlTemplate: string;
  contactPhone?: string;
  supportsCod?: boolean;
  active?: boolean;
  notes?: string;
}

/** `ShipmentResponseDto`. */
export interface Shipment {
  id: string;
  code: string;
  branchId: string | null;
  saleId: string;
  patientId: string | null;
  recipientName: string;
  recipientPhone: string | null;
  address: string;
  pincode: string | null;
  status: 'Pending' | 'Dispatched' | 'Delivered' | 'Failed' | 'Cancelled';
  mode: 'rider' | 'courier';
  courierId: string | null;
  courierName: string | null;
  awbNumber: string | null;
  shipmentStatus: ShipmentStatus | null;
  shippedAt: string | null;
  shipmentUpdatedAt: string | null;
  expectedBy: string | null;
  deliveredAt: string | null;
  packageWeightGrams: number | null;
  packageCount: number | null;
  shippingCharge: number | null;
  codAmount: number;
  codCollected: boolean;
  failureReason: string | null;
  attemptCount: number;
  trackingUrl: string | null;
  overdue: boolean;
  createdAt: string;
  /** Last change to the record, for the Date modified column (not `shipmentUpdatedAt`). */
  updatedAt?: string;
}

export interface ShipmentList {
  rows: Shipment[];
  counts: Record<ShipmentStatus | 'overdue', number>;
  truncated: boolean;
}

/** `ShipmentNotificationDto`: what happened to the patient's message. */
export interface ShipmentNotification {
  status: 'SENT' | 'SKIPPED' | 'FAILED' | 'NOT_SENT';
  channel: string | null;
  reason: string | null;
}

export interface ShipmentResult {
  shipment: Shipment;
  notification: ShipmentNotification;
}

export interface ShipInput {
  courierId: string;
  awbNumber: string;
  expectedBy?: string;
  packageWeightGrams?: number;
  packageCount?: number;
  shippingCharge?: number;
}

export interface ShipmentStatusInput {
  status: ShipmentMove;
  note?: string;
  codCollected?: boolean;
}

export interface ShipmentQuery {
  shipmentStatus?: string;
  courierId?: string;
  overdue?: boolean;
  active?: boolean;
  search?: string;
  from?: string;
  to?: string;
  branchId?: string;
}

// ── Courier COD remittances (backend pharmacy-cod-remittance.controller.ts) ──

/** `PHARMACY_COD_REMITTANCE_MODES`: bank transfers only. */
export const COD_REMITTANCE_MODES = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque'] as const;
export type CodRemittanceMode = (typeof COD_REMITTANCE_MODES)[number];
export type CodRemittanceStatus = 'Settled' | 'Short';

/** `CodOutstandingSummaryRowDto`: unremitted COD per courier. */
export interface CodOutstandingSummaryRow {
  courierId: string;
  courierName: string;
  parcels: number;
  codTotal: number;
  oldestDeliveredAt: string | null;
}

/** `CodOutstandingRowDto`: one delivered parcel whose COD is still with the courier. */
export interface CodOutstandingRow {
  deliveryId: string;
  code: string;
  awbNumber: string | null;
  branchId: string | null;
  saleId: string;
  invoiceNumber: string | null;
  recipientName: string;
  deliveredAt: string | null;
  codAmount: number;
  saleDue: number;
  /** The most a remittance may credit: the lesser of COD and the bill's due. */
  remittable: number;
  ageDays: number;
}

export interface CodOutstanding {
  courierId: string;
  courierName: string;
  rows: CodOutstandingRow[];
  parcels: number;
  codTotal: number;
  remittableTotal: number;
  truncated: boolean;
}

export interface CodRemittanceLine {
  id: string;
  deliveryId: string;
  saleId: string;
  deliveryCode: string;
  awbNumber: string | null;
  invoiceNumber: string | null;
  codAmount: number;
  amountRemitted: number;
  shortfall: number;
}

/** `CodRemittanceResponseDto`. */
export interface CodRemittance {
  id: string;
  courierId: string;
  courierName: string;
  remittanceRef: string;
  remittedOn: string;
  mode: CodRemittanceMode;
  bankLedgerId: string | null;
  amount: number;
  codDueTotal: number;
  shortfallTotal: number;
  status: CodRemittanceStatus;
  notes: string | null;
  parcels: number;
  /** The Receipt it posted; null while accounting is not set up. */
  voucherNo: string | null;
  createdAt: string;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  lines?: CodRemittanceLine[];
}

export interface CodRemittanceInput {
  courierId: string;
  remittanceRef: string;
  remittedOn: string;
  mode?: CodRemittanceMode;
  bankLedgerId?: string;
  notes?: string;
  lines: Array<{ deliveryId: string; amountRemitted: number }>;
}

export interface CodRemittanceQuery {
  courierId?: string;
  status?: CodRemittanceStatus | '';
  search?: string;
  page: number;
  limit: number;
  /** nestjs-paginate `column:DIR`; newest remittance first when left out. */
  sortBy?: string;
}

export const shippingApi = {
  listCouriers(params: { includeInactive?: boolean; search?: string } = {}): Promise<Courier[]> {
    return apiGet<Courier[]>(
      `${P}/couriers${toQueryString({
        includeInactive: params.includeInactive ? 'true' : undefined,
        search: params.search || undefined,
      })}`,
    ).then((rows) => rows ?? []);
  },

  createCourier(payload: CourierInput): Promise<Courier> {
    return apiPost<Courier>(`${P}/couriers`, payload);
  },

  updateCourier(id: string, payload: Partial<CourierInput>): Promise<Courier> {
    return apiPatch<Courier>(`${P}/couriers/${id}`, payload);
  },

  deleteCourier(id: string): Promise<{ id: string }> {
    return apiDelete<{ id: string }>(`${P}/couriers/${id}`);
  },

  /** `overdue` and `active` are sent only when true (the API parses the literal string). */
  listShipments(params: ShipmentQuery): Promise<ShipmentList> {
    const { overdue, active, ...rest } = params;
    return apiGet<ShipmentList>(
      `${P}/shipments${toQueryString({
        ...rest,
        overdue: overdue ? 'true' : undefined,
        active: active ? 'true' : undefined,
      })}`,
    );
  },

  ship(deliveryId: string, payload: ShipInput): Promise<ShipmentResult> {
    return apiPost<ShipmentResult>(`${P}/deliveries/${deliveryId}/ship`, payload);
  },

  updateStatus(deliveryId: string, payload: ShipmentStatusInput): Promise<ShipmentResult> {
    return apiPatch<ShipmentResult>(`${P}/deliveries/${deliveryId}/shipment-status`, payload);
  },

  codOutstandingSummary(params: { branchId?: string } = {}): Promise<CodOutstandingSummaryRow[]> {
    return apiGet<CodOutstandingSummaryRow[]>(`${P}/cod-remittances/outstanding${toQueryString(params)}`).then(
      (rows) => rows ?? [],
    );
  },

  codOutstanding(courierId: string, params: { branchId?: string } = {}): Promise<CodOutstanding> {
    return apiGet<CodOutstanding>(`${P}/couriers/${courierId}/cod-outstanding${toQueryString(params)}`);
  },

  listRemittances(query: CodRemittanceQuery): Promise<Paginated<CodRemittance>> {
    return apiGetPaginated<CodRemittance>(
      `${P}/cod-remittances${toQueryString({
        courierId: query.courierId || undefined,
        status: query.status || undefined,
        search: query.search?.trim() || undefined,
        page: query.page,
        limit: Math.min(Math.max(query.limit, 1), 100),
        sortBy: query.sortBy || 'remittedOn:DESC',
      })}`,
    );
  },

  remittance(id: string): Promise<CodRemittance> {
    return apiGet<CodRemittance>(`${P}/cod-remittances/${id}`);
  },

  recordRemittance(payload: CodRemittanceInput): Promise<CodRemittance> {
    return apiPost<CodRemittance>(`${P}/cod-remittances`, payload);
  },

  trackingLink(deliveryId: string): Promise<{ deliveryId: string; awbNumber: string; courierName: string; trackingUrl: string }> {
    return apiGet(`${P}/deliveries/${deliveryId}/tracking-link`);
  },
};
