/**
 * Typed access for the Sales and Delivery & Online screens: invoices, the
 * day's collections, cash closures, home delivery and stock reservations.
 *
 * Kept apart from `pharmacyApi.ts` so these screens can type the shapes they
 * read exactly (the shared file types several of them as loose records), and
 * built on the same `http` helper so the URL, envelope and active-branch
 * header rules are the ones every other screen follows.
 *
 * Reads here throw rather than degrade to empty: each of these screens shows
 * an error state, and "could not load" must not look like "nothing today".
 */

import { apiGet, apiPatch, apiPost, apiPostForm, type QueryValue, toQueryString } from '../http';
import type { PosLineItemInput, PosPaymentMethod, PosSale } from '../pharmacyApi';
import type { ShipmentStatus } from './shippingApi';

const P = '/pharmacy';

type Query = Record<string, QueryValue>;

/** Postgres `numeric` columns arrive as strings on entity-shaped responses. */
type Numeric = number | string;

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

/** `INVOICE_DISPATCH_CHANNELS` in backend pharmacy.dispatch.ts. */
export type InvoiceChannel = 'whatsapp' | 'email';

/** `SendInvoiceResponseDto` (backend dto/gst.dto.ts). */
export interface SendInvoiceResult {
  saleId: string;
  invoiceNumber: string;
  sentChannel: InvoiceChannel | null;
  attempts: Array<{
    channel: InvoiceChannel;
    status: 'SENT' | 'SKIPPED' | 'FAILED';
    reason: string | null;
  }>;
}

/** The most bills `GET pharmacy/pos/sales` returns in one call (`@Max(500)`). */
export const SALES_LIST_LIMIT = 500;

// ---------------------------------------------------------------------------
// Day end and cash closures
// ---------------------------------------------------------------------------

/** `DayEndSettlementReport` (backend dto/ops-report.dto.ts). */
export interface DayEndSettlement {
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

/** A `PharmacyCashClosure` row, as the entity is returned. */
export interface CashClosure {
  id: string;
  branchId: string | null;
  pharmacyId: string | null;
  businessDate: string;
  openingFloat: Numeric;
  cashCollected: Numeric;
  cashRefunded: Numeric;
  cashBanked: Numeric;
  expectedCash: Numeric;
  countedCash: Numeric;
  varianceAmount: Numeric;
  denominations: Record<string, number> | null;
  varianceReason: string | null;
  closedByUserId: string;
  closedAt: string;
  reopenedAt: string | null;
  reopenReason: string | null;
  notes: string | null;
  /** Set on register rows: `true` for a count that was reopened (listed only with `includeReopened`). */
  reopened?: boolean;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface CashClosurePreview {
  businessDate: string;
  openingFloat: number;
  /** No closure for the previous day and no float entered: the float is taken as nothing. */
  openingFloatIsAssumed: boolean;
  /** No closure for the previous day, so the `openingFloat` sent was used. */
  openingFloatEntered?: boolean;
  cashCollected: number;
  cashRefunded: number;
  cashBanked: number;
  expectedCash: number;
  varianceTolerance: number;
  existing: CashClosure | null;
  note: string;
}

export interface CashClosureRegister {
  rows: CashClosure[];
  /** Over the standing closures only; reopened counts are listed but not totalled. */
  totals: { shortDays: number; overDays: number; netVariance: number; reopenedCount?: number };
  note: string;
}

export interface CashClosureInput {
  date: string;
  branchId?: string;
  pharmacyId?: string;
  countedCash?: number;
  denominations?: Record<string, number>;
  cashBanked?: number;
  /** Only when no closure exists for the previous day; a 400 if it differs from a carried float. */
  openingFloat?: number;
  varianceReason?: string;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Home delivery
// ---------------------------------------------------------------------------

/** `PHARMACY_DELIVERY_STATUSES` (backend PharmacyDelivery.entity.ts). */
export const DELIVERY_STATUSES = ['Pending', 'Dispatched', 'Delivered', 'Failed', 'Cancelled'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** `presentDelivery` in backend pharmacy.operations.service.ts. */
export interface Delivery {
  id: string;
  code: string;
  saleId: string;
  patientId: string | null;
  /** The bill's clinic branch; `null` on parcels booked before branches. */
  branchId?: string | null;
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
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  /** Courier shipping (see `shippingApi.ts`); absent from older servers. */
  mode?: 'rider' | 'courier';
  courierId?: string | null;
  awbNumber?: string | null;
  shipmentStatus?: ShipmentStatus | null;
  expectedBy?: string | null;
  /** The portal refill request this parcel fills (26 Nov on). */
  reorderRequestId?: string | null;
  /** What the bill carried; only on the list (26 Nov on). */
  items?: DeliveryItem[];
}

export interface DeliveryItem {
  medicineName: string;
  qty: number;
}

/** "ITRATUF 200 × 30, Montek LC × 10" — the list's tooltip and search line. */
export function deliveryItemsText(items: readonly DeliveryItem[] | undefined): string {
  return (items ?? []).map((item) => `${item.medicineName} × ${item.qty}`).join(', ');
}

export interface DeliveryLog {
  rows: Delivery[];
  counts: { pending: number; dispatched: number; delivered: number; failed: number };
  outstandingCod: number;
}

export interface DeliveryInput {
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
}

export interface DeliveryStatusInput {
  status: Exclude<DeliveryStatus, 'Pending'>;
  assignedTo?: string;
  courier?: string;
  trackingRef?: string;
  failureReason?: string;
  codCollected?: boolean;
}

// ---------------------------------------------------------------------------
// Stock reservations (online and phone orders)
// ---------------------------------------------------------------------------

/** `PHARMACY_RESERVATION_STATUSES` (backend PharmacyStockReservation.entity.ts). */
export const RESERVATION_STATUSES = ['Held', 'Paid', 'Collected', 'Released', 'Expired'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export type ReservationPaymentStatus = 'not_requested' | 'pending' | 'paid';

export interface ReservationItem {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  batchId: string | null;
  batchNo: string | null;
  expiryDate: string | null;
  /** What `qty` counts — the item's loose unit, e.g. "Tablet". */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  qty: Numeric;
  unitPrice: Numeric;
  amount: Numeric;
}

/** A `PharmacyStockReservation` row with its items, as the entity is returned. */
export interface Reservation {
  id: string;
  code: string;
  branchId: string | null;
  pharmacyId: string | null;
  patientId: string | null;
  customerName: string | null;
  customerMobile: string | null;
  status: ReservationStatus;
  expiresAt: string;
  /** Goods only, at the prices held. */
  totalAmount: Numeric;
  /**
   * A storefront order's delivery charge (0 for a counter hold). Part of what
   * the patient pays - by link or at collection - and billed after tax.
   */
  deliveryCharge?: Numeric;
  paymentStatus: ReservationPaymentStatus;
  paymentLinkUrl: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  saleId: string | null;
  releasedAt: string | null;
  releaseReason: string | null;
  notes: string | null;
  /** `online` for a patient's own order from the portal storefront; null for staff holds. */
  source?: string | null;
  createdAt: string;
  items?: ReservationItem[];
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface ReservationInput {
  branchId?: string;
  pharmacyId?: string;
  customerName?: string;
  customerMobile?: string;
  holdForHours?: number;
  items: Array<Pick<PosLineItemInput, 'medicineId' | 'qty'>>;
  notes?: string;
}

export interface ReservationCollectInput {
  branchId?: string;
  pharmacyId?: string;
  paymentMethod: PosPaymentMethod;
  paidAmount?: number;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

export const salesDeliveryApi = {
  /**
   * Bills, newest first. Filters: dateFrom, dateTo, search, paymentMethod,
   * customerType, kind, paymentStatus, dueOnly (bills with `dueAmount > 0`),
   * patientId, branchId, pharmacyId, limit (max 500).
   */
  listSales(params: Query = {}): Promise<PosSale[]> {
    return apiGet<PosSale[]>(`${P}/pos/sales${toQueryString(params)}`).then((rows) => rows ?? []);
  },

  /**
   * Send the bill. With `pdf` (the bill as the counter prints it, in the
   * clinic's template) an e-mail carries it as an attachment; WhatsApp goes
   * as text either way.
   */
  sendInvoice(
    saleId: string,
    channels?: InvoiceChannel[],
    pdf?: { blob: Blob; fileName: string },
  ): Promise<SendInvoiceResult> {
    if (pdf) {
      const form = new FormData();
      if (channels?.length) form.append('channels', channels.join(','));
      form.append('file', pdf.blob, pdf.fileName);
      return apiPostForm<SendInvoiceResult>(`${P}/pos/sales/${saleId}/invoice/send-pdf`, form);
    }
    return apiPost<SendInvoiceResult>(
      `${P}/pos/sales/${saleId}/invoice/send`,
      channels?.length ? { channels } : {},
    );
  },

  dayEnd(params: { date: string; pharmacyId?: string }): Promise<DayEndSettlement> {
    return apiGet<DayEndSettlement>(`${P}/reports/day-end${toQueryString(params)}`);
  },

  cashClosurePreview(params: {
    date: string;
    branchId?: string;
    pharmacyId?: string;
    cashBanked?: number;
    openingFloat?: number;
  }): Promise<CashClosurePreview> {
    return apiGet<CashClosurePreview>(`${P}/cash-closures/preview${toQueryString(params)}`);
  },

  /** `includeReopened` is sent only when true (the API parses the literal string). */
  listCashClosures(params: {
    dateFrom?: string;
    dateTo?: string;
    branchId?: string;
    includeReopened?: boolean;
  }): Promise<CashClosureRegister> {
    const { includeReopened, ...rest } = params;
    return apiGet<CashClosureRegister>(
      `${P}/cash-closures${toQueryString({ ...rest, includeReopened: includeReopened ? 'true' : undefined })}`,
    );
  },

  closeDay(payload: CashClosureInput): Promise<CashClosure> {
    return apiPost<CashClosure>(`${P}/cash-closures`, payload);
  },

  reopenDay(id: string, reason: string): Promise<CashClosure> {
    return apiPost<CashClosure>(`${P}/cash-closures/${id}/reopen`, { reason });
  },

  listDeliveries(params: {
    status?: string;
    search?: string;
    from?: string;
    to?: string;
    branchId?: string;
  }): Promise<DeliveryLog> {
    return apiGet<DeliveryLog>(`${P}/deliveries${toQueryString(params)}`);
  },

  createDelivery(payload: DeliveryInput): Promise<Delivery> {
    return apiPost<Delivery>(`${P}/deliveries`, payload);
  },

  updateDeliveryStatus(id: string, payload: DeliveryStatusInput): Promise<Delivery> {
    return apiPatch<Delivery>(`${P}/deliveries/${id}/status`, payload);
  },

  listReservations(params: { status?: string; pharmacyId?: string }): Promise<Reservation[]> {
    return apiGet<Reservation[]>(`${P}/reservations${toQueryString(params)}`).then((rows) => rows ?? []);
  },

  createReservation(payload: ReservationInput): Promise<Reservation> {
    return apiPost<Reservation>(`${P}/reservations`, payload);
  },

  reservationPaymentLink(id: string): Promise<Reservation> {
    return apiPost<Reservation>(`${P}/reservations/${id}/payment-link`, {});
  },

  markReservationPaid(id: string, reference?: string): Promise<Reservation> {
    return apiPost<Reservation>(`${P}/reservations/${id}/paid`, reference ? { reference } : {});
  },

  /** Raises the bill; the answer is the sale entity (`id` and `code` are what the print needs). */
  collectReservation(id: string, payload: ReservationCollectInput): Promise<PosSale> {
    return apiPost<PosSale>(`${P}/reservations/${id}/collect`, payload);
  },

  releaseReservation(id: string, reason: string): Promise<Reservation> {
    return apiPost<Reservation>(`${P}/reservations/${id}/release`, { reason });
  },
};
