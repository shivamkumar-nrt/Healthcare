/**
 * Purchase indents and supplier quotations — the front of the buying chain:
 * indent → quotations → the chosen offer per line → draft purchase orders.
 *
 * Typed against `pharmacy-purchase-indent.controller.ts` and
 * `dto/purchase-indent.dto.ts`. Every route takes
 * `tenant:pharmacy.inventory:purchase` (CAN_EDIT_PURCHASE_PTR), the same
 * grant as the purchase orders these lead to. Reads throw, so a screen can say
 * it failed rather than show an empty list.
 */

import {
  apiDelete,
  apiDownload,
  apiGet,
  apiGetPaginated,
  apiPost,
  apiPut,
  toQueryString,
  type Paginated,
  type QueryValue,
} from '../http';

const P = '/pharmacy';

export const PURCHASE_INDENT_STATUSES = ['Draft', 'Sent', 'Quoted', 'Ordered', 'Closed', 'Cancelled'] as const;
export type PurchaseIndentStatus = (typeof PURCHASE_INDENT_STATUSES)[number];

export const QUOTATION_STATUSES = ['Requested', 'Received', 'Declined'] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export type QuotationRequestChannel = 'whatsapp' | 'email' | 'manual';

export interface IndentActions {
  editItems: boolean;
  addSuppliers: boolean;
  recordQuotes: boolean;
  order: boolean;
  /** A purchase order straight from the indent, with no quotation. */
  directOrder: boolean;
  close: boolean;
  cancel: boolean;
}

export interface PurchaseIndentSummary {
  id: string;
  code: string;
  status: PurchaseIndentStatus;
  source: string;
  requiredBy: string | null;
  notes: string | null;
  closeReason: string | null;
  createdAt: string;
  sentAt: string | null;
  closedAt: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  itemCount: number;
  orderedCount: number;
  supplierCount: number;
  quotedCount: number;
  purchaseOrderCodes: string[];
}

export interface QuotationOffer {
  quotationItemId: string;
  quotationId: string;
  supplierId: string;
  supplierName: string;
  available: boolean;
  qty: number;
  freeQty: number;
  rate: number;
  discountPercent: number;
  gstPercent: number;
  netRate: number;
  landedUnitCost: number;
  total: number;
  deliveryDays: number | null;
  remarks: string | null;
}

export interface PurchaseIndentItem {
  id: string;
  medicineId: string;
  medicineName: string;
  /** What `qty` counts — the item's purchase unit, e.g. "Strip". */
  purchaseUnitLabel?: string | null;
  /** The loose unit in that pack ("Tablet"), and how many it holds. */
  salesUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  qty: number;
  notes: string | null;
  awardedQuotationItemId: string | null;
  awardReason: string | null;
  purchaseOrderId: string | null;
  purchaseOrderCode: string | null;
  lowestQuotationItemId: string | null;
  offers: QuotationOffer[];
}

export interface PurchaseQuotation {
  id: string;
  code: string;
  indentId: string;
  indentCode: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string | null;
  supplierEmail: string | null;
  status: QuotationStatus;
  supplierRef: string | null;
  quotedOn: string | null;
  validUntil: string | null;
  deliveryDays: number | null;
  paymentTerms: string | null;
  notes: string | null;
  sentAt: string | null;
  sentVia: string | null;
  receivedAt: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  quotedLines: number;
  amount: number;
  gstAmount: number;
  total: number;
}

export interface IndentPurchaseOrder {
  id: string;
  code: string;
  supplierName: string;
  status: string;
  totalAmount: number;
}

export interface PurchaseIndentDetail extends PurchaseIndentSummary {
  actions: IndentActions;
  items: PurchaseIndentItem[];
  quotations: PurchaseQuotation[];
  purchaseOrders: IndentPurchaseOrder[];
}

export interface IndentLinePayload {
  medicineId: string;
  qty: number;
  notes?: string;
}

export interface IndentPayload {
  requiredBy?: string;
  notes?: string;
  items: IndentLinePayload[];
}

export interface CreateIndentPayload extends IndentPayload {
  source?: 'Manual' | 'Reorder';
  supplierIds?: string[];
}

export interface QuotationLinePayload {
  indentItemId: string;
  available: boolean;
  qty: number;
  freeQty?: number;
  rate: number;
  discountPercent?: number;
  gstPercent?: number;
  remarks?: string;
}

export interface RecordQuotationPayload {
  supplierRef?: string;
  quotedOn?: string;
  validUntil?: string;
  deliveryDays?: number;
  paymentTerms?: string;
  notes?: string;
  lines: QuotationLinePayload[];
}

export interface AwardPayload {
  indentItemId: string;
  quotationItemId: string;
  reason?: string;
}

export interface CreateOrdersPayload {
  orderDate: string;
  expectedDelivery?: string;
  awards: AwardPayload[];
}

export interface DirectOrderPayload {
  supplierId: string;
  orderDate: string;
  expectedDelivery?: string;
  notes?: string;
  lines: Array<{ indentItemId: string; qty: number; unitPrice: number; gstPercent?: number }>;
}

export interface SendAttempt {
  channel: string;
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  reason: string | null;
}

export interface SendResult {
  attempts: SendAttempt[];
  delivered: boolean;
  indent: PurchaseIndentDetail;
}

export interface CreateOrdersResult {
  created: IndentPurchaseOrder[];
  indent: PurchaseIndentDetail;
}

type Query = Record<string, QueryValue>;

const base = (id: string) => `${P}/purchase-indents/${encodeURIComponent(id)}`;
const quote = (id: string, quotationId: string) =>
  `${base(id)}/quotations/${encodeURIComponent(quotationId)}`;

export const purchaseIndentApi = {
  listIndents(params: Query = {}): Promise<Paginated<PurchaseIndentSummary>> {
    return apiGetPaginated<PurchaseIndentSummary>(`${P}/purchase-indents${toQueryString(params)}`);
  },

  listQuotations(params: Query = {}): Promise<Paginated<PurchaseQuotation>> {
    return apiGetPaginated<PurchaseQuotation>(`${P}/purchase-quotations${toQueryString(params)}`);
  },

  getIndent(id: string): Promise<PurchaseIndentDetail> {
    return apiGet<PurchaseIndentDetail>(base(id));
  },

  createIndent(payload: CreateIndentPayload): Promise<PurchaseIndentDetail> {
    return apiPost<PurchaseIndentDetail>(`${P}/purchase-indents`, payload);
  },

  updateIndent(id: string, payload: IndentPayload): Promise<PurchaseIndentDetail> {
    return apiPut<PurchaseIndentDetail>(base(id), payload);
  },

  closeIndent(id: string, reason?: string): Promise<PurchaseIndentDetail> {
    return apiPost<PurchaseIndentDetail>(`${base(id)}/close`, reason ? { reason } : {});
  },

  cancelIndent(id: string, reason: string): Promise<PurchaseIndentDetail> {
    return apiPost<PurchaseIndentDetail>(`${base(id)}/cancel`, { reason });
  },

  addSuppliers(id: string, supplierIds: string[]): Promise<PurchaseIndentDetail> {
    return apiPost<PurchaseIndentDetail>(`${base(id)}/quotations`, { supplierIds });
  },

  removeSupplier(id: string, quotationId: string): Promise<PurchaseIndentDetail> {
    return apiDelete<PurchaseIndentDetail>(quote(id, quotationId));
  },

  sendRequest(id: string, quotationId: string, channels: QuotationRequestChannel[]): Promise<SendResult> {
    return apiPost<SendResult>(`${quote(id, quotationId)}/send`, { channels });
  },

  recordQuotation(id: string, quotationId: string, payload: RecordQuotationPayload): Promise<PurchaseIndentDetail> {
    return apiPut<PurchaseIndentDetail>(quote(id, quotationId), payload);
  },

  declineQuotation(id: string, quotationId: string, reason?: string): Promise<PurchaseIndentDetail> {
    return apiPost<PurchaseIndentDetail>(`${quote(id, quotationId)}/decline`, reason ? { reason } : {});
  },

  createPurchaseOrders(id: string, payload: CreateOrdersPayload): Promise<CreateOrdersResult> {
    return apiPost<CreateOrdersResult>(`${base(id)}/purchase-orders`, payload);
  },

  /** One draft purchase order straight from the indent, skipping quotations. */
  createDirectOrder(id: string, payload: DirectOrderPayload): Promise<CreateOrdersResult> {
    return apiPost<CreateOrdersResult>(`${base(id)}/direct-order`, payload);
  },

  /** The request for quotation PDF, addressed to one supplier when given. */
  downloadRequest(id: string, reference: string, quotationId?: string): Promise<void> {
    return apiDownload(
      `${base(id)}/request-pdf${toQueryString(quotationId ? { quotationId } : {})}`,
      `rfq-${reference}.pdf`,
    );
  },
};
