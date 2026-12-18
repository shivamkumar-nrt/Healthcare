/**
 * The purchase indent screens' arithmetic and checks, kept out of the JSX so
 * `node --test` can load them.
 *
 * The landed-cost sum is the backend's (`pharmacy.purchase-indent.ts`): the
 * rate after discount, GST on top, spread over the charged and the free units.
 * A form previews exactly what the server will store and compare on.
 */

import type {
  AwardPayload,
  CreateIndentPayload,
  CreateOrdersPayload,
  DirectOrderPayload,
  PurchaseIndentDetail,
  PurchaseIndentItem,
  PurchaseQuotation,
  QuotationLinePayload,
  RecordQuotationPayload,
  SendResult,
} from './api/purchaseIndentApi';

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const round4 = (value: number) => Math.round((value + Number.EPSILON) * 10000) / 10000;

const wholeNumber = (raw: string): number | null => {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
};

const decimal = (raw: string): number | null => {
  const text = raw.trim();
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
};

// ---------------------------------------------------------------------------
// The indent
// ---------------------------------------------------------------------------

export interface IndentDraftLine {
  key: string;
  medicineId: string;
  medicineName: string;
  /** What `qty` counts — the item's purchase unit, e.g. "Strip". */
  unitLabel?: string;
  qty: string;
  notes: string;
}

export interface IndentDraft {
  requiredBy: string;
  notes: string;
  lines: IndentDraftLine[];
  supplierIds: string[];
}

export type Built<T> = { payload: T; error: null } | { payload: null; error: string };

export function buildIndentPayload(
  draft: IndentDraft,
  source: 'Manual' | 'Reorder' = 'Manual',
): Built<CreateIndentPayload> {
  if (draft.lines.length === 0) {
    return { payload: null, error: 'Add at least one item to the indent.' };
  }
  const items = [];
  for (const line of draft.lines) {
    const qty = wholeNumber(line.qty);
    if (qty === null || qty < 1) {
      return { payload: null, error: `${line.medicineName}: the quantity must be a whole number of at least 1.` };
    }
    items.push({ medicineId: line.medicineId, qty, ...(line.notes.trim() ? { notes: line.notes.trim() } : {}) });
  }
  return {
    payload: {
      source,
      items,
      ...(draft.requiredBy ? { requiredBy: draft.requiredBy } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      ...(draft.supplierIds.length ? { supplierIds: draft.supplierIds } : {}),
    },
    error: null,
  };
}

/**
 * Ticked purchase suggestions, as indent lines at the suggested quantity.
 * Suggestions count loose units; an indent counts packs, so the line takes the
 * whole packs (rounded up) the server worked out, or works them out itself.
 */
export function linesFromSuggestions(
  rows: Array<{
    medicineId: string;
    medicineName: string;
    suggestedQty: number;
    suggestedPacks?: number;
    unitsPerPurchaseUnit?: number;
    purchaseUnitLabel?: string | null;
  }>,
): IndentDraftLine[] {
  return rows
    .filter((row) => row.suggestedQty > 0)
    .map((row) => ({
      key: row.medicineId,
      medicineId: row.medicineId,
      medicineName: row.medicineName,
      unitLabel: row.purchaseUnitLabel ?? '',
      qty: String(
        row.suggestedPacks ??
          Math.ceil(row.suggestedQty / Math.max(1, Math.trunc(row.unitsPerPurchaseUnit ?? 1) || 1)),
      ),
      notes: '',
    }));
}

export function draftFromIndent(indent: PurchaseIndentDetail): IndentDraft {
  return {
    requiredBy: indent.requiredBy ?? '',
    notes: indent.notes ?? '',
    supplierIds: [],
    lines: indent.items.map((item) => ({
      key: item.id,
      medicineId: item.medicineId,
      medicineName: item.medicineName,
      unitLabel: item.purchaseUnitLabel ?? '',
      qty: String(item.qty),
      notes: item.notes ?? '',
    })),
  };
}

// ---------------------------------------------------------------------------
// A supplier's quotation
// ---------------------------------------------------------------------------

export interface QuoteDraftLine {
  indentItemId: string;
  medicineName: string;
  /** What the quoted and free quantities count, e.g. "Strip". */
  unitLabel?: string;
  askedQty: number;
  available: boolean;
  qty: string;
  freeQty: string;
  rate: string;
  discountPercent: string;
  gstPercent: string;
  remarks: string;
}

export interface QuoteDraft {
  supplierRef: string;
  quotedOn: string;
  validUntil: string;
  deliveryDays: string;
  paymentTerms: string;
  notes: string;
  lines: QuoteDraftLine[];
}

/** A blank sheet for a new quotation, or the one already recorded to correct. */
export function quoteDraftFor(
  indent: PurchaseIndentDetail,
  quotation: PurchaseQuotation,
  today: string,
): QuoteDraft {
  return {
    supplierRef: quotation.supplierRef ?? '',
    quotedOn: quotation.quotedOn ?? today,
    validUntil: quotation.validUntil ?? '',
    deliveryDays: quotation.deliveryDays === null ? '' : String(quotation.deliveryDays),
    paymentTerms: quotation.paymentTerms ?? '',
    notes: quotation.status === 'Received' ? (quotation.notes ?? '') : '',
    lines: indent.items.map((item) => {
      const offer = item.offers.find((entry) => entry.quotationId === quotation.id);
      if (offer) {
        return {
          indentItemId: item.id,
          medicineName: item.medicineName,
          unitLabel: item.purchaseUnitLabel ?? '',
          askedQty: item.qty,
          available: offer.available,
          qty: String(offer.available ? offer.qty : item.qty),
          freeQty: offer.freeQty ? String(offer.freeQty) : '',
          rate: offer.available ? String(offer.rate) : '',
          discountPercent: offer.discountPercent ? String(offer.discountPercent) : '',
          gstPercent: offer.available ? String(offer.gstPercent) : '',
          remarks: offer.remarks ?? '',
        };
      }
      return {
        indentItemId: item.id,
        medicineName: item.medicineName,
        unitLabel: item.purchaseUnitLabel ?? '',
        askedQty: item.qty,
        available: true,
        qty: String(item.qty),
        freeQty: '',
        rate: '',
        discountPercent: '',
        gstPercent: '',
        remarks: '',
      };
    }),
  };
}

export interface LinePreview {
  netRate: number;
  amount: number;
  gstAmount: number;
  total: number;
  landedUnitCost: number;
}

/** The same sum the server stores, from what is typed so far. */
export function previewQuoteLine(line: QuoteDraftLine): LinePreview {
  if (!line.available) return { netRate: 0, amount: 0, gstAmount: 0, total: 0, landedUnitCost: 0 };
  const qty = Math.max(0, Math.trunc(decimal(line.qty) ?? 0));
  const freeQty = Math.max(0, Math.trunc(decimal(line.freeQty) ?? 0));
  const rate = Math.max(0, decimal(line.rate) ?? 0);
  const discount = Math.min(100, Math.max(0, decimal(line.discountPercent) ?? 0));
  const gst = Math.max(0, decimal(line.gstPercent) ?? 0);
  const netRate = round2(rate * (1 - discount / 100));
  const amount = round2(qty * netRate);
  const gstAmount = round2((amount * gst) / 100);
  const total = round2(amount + gstAmount);
  const units = qty + freeQty;
  return {
    netRate,
    amount,
    gstAmount,
    total,
    landedUnitCost: units > 0 ? round4(total / units) : round4(netRate * (1 + gst / 100)),
  };
}

export function quoteTotals(lines: QuoteDraftLine[]): { amount: number; gstAmount: number; total: number } {
  return lines.reduce(
    (sum, line) => {
      const preview = previewQuoteLine(line);
      return {
        amount: round2(sum.amount + preview.amount),
        gstAmount: round2(sum.gstAmount + preview.gstAmount),
        total: round2(sum.total + preview.total),
      };
    },
    { amount: 0, gstAmount: 0, total: 0 },
  );
}

export function buildQuotationPayload(draft: QuoteDraft): Built<RecordQuotationPayload> {
  const lines: QuotationLinePayload[] = [];
  for (const line of draft.lines) {
    if (!line.available) {
      lines.push({ indentItemId: line.indentItemId, available: false, qty: 0, rate: 0 });
      continue;
    }
    const qty = wholeNumber(line.qty);
    const rate = decimal(line.rate);
    if (qty === null || qty < 1 || rate === null || rate <= 0) {
      return {
        payload: null,
        error: `${line.medicineName}: enter the quantity and rate, or mark it not available.`,
      };
    }
    const freeQty = line.freeQty.trim() === '' ? 0 : wholeNumber(line.freeQty);
    if (freeQty === null) {
      return { payload: null, error: `${line.medicineName}: the free quantity must be a whole number.` };
    }
    const discount = line.discountPercent.trim() === '' ? 0 : decimal(line.discountPercent);
    if (discount === null || discount < 0 || discount > 100) {
      return { payload: null, error: `${line.medicineName}: the discount must be between 0 and 100 %.` };
    }
    const gst = line.gstPercent.trim() === '' ? 0 : decimal(line.gstPercent);
    if (gst === null || gst < 0 || gst > 100) {
      return { payload: null, error: `${line.medicineName}: GST must be between 0 and 100 %.` };
    }
    lines.push({
      indentItemId: line.indentItemId,
      available: true,
      qty,
      freeQty,
      rate: round2(rate),
      discountPercent: round2(discount),
      gstPercent: round2(gst),
      ...(line.remarks.trim() ? { remarks: line.remarks.trim() } : {}),
    });
  }
  if (!lines.some((line) => line.available)) {
    return {
      payload: null,
      error: 'Every item is marked not available. Mark the quotation declined instead.',
    };
  }
  let deliveryDays: number | undefined;
  if (draft.deliveryDays.trim() !== '') {
    const days = wholeNumber(draft.deliveryDays);
    if (days === null || days > 365) {
      return { payload: null, error: 'Delivery time is a whole number of days, up to 365.' };
    }
    deliveryDays = days;
  }
  if (draft.validUntil && draft.quotedOn && draft.validUntil < draft.quotedOn) {
    return { payload: null, error: 'The quotation cannot be valid until a date before it was given.' };
  }
  return {
    payload: {
      lines,
      ...(draft.supplierRef.trim() ? { supplierRef: draft.supplierRef.trim() } : {}),
      ...(draft.quotedOn ? { quotedOn: draft.quotedOn } : {}),
      ...(draft.validUntil ? { validUntil: draft.validUntil } : {}),
      ...(deliveryDays !== undefined ? { deliveryDays } : {}),
      ...(draft.paymentTerms.trim() ? { paymentTerms: draft.paymentTerms.trim() } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Comparing and ordering
// ---------------------------------------------------------------------------

/** One line's choice: the offer picked (or none, to leave it for later) and why. */
export interface AwardChoice {
  quotationItemId: string | null;
  reason: string;
}

export type AwardChoices = Record<string, AwardChoice>;

export function orderableOffers(item: PurchaseIndentItem) {
  return item.offers.filter((offer) => offer.available && offer.qty > 0 && offer.landedUnitCost > 0);
}

/** Every open line starts on its lowest offer, as the server ranks them. */
export function initialAwards(indent: PurchaseIndentDetail): AwardChoices {
  const choices: AwardChoices = {};
  for (const item of indent.items) {
    if (item.purchaseOrderId) continue;
    choices[item.id] = { quotationItemId: item.lowestQuotationItemId, reason: '' };
  }
  return choices;
}

/** True when the pick costs more than the lowest offer, so it needs a reason. */
export function needsReason(item: PurchaseIndentItem, quotationItemId: string | null): boolean {
  if (!quotationItemId || !item.lowestQuotationItemId || quotationItemId === item.lowestQuotationItemId) {
    return false;
  }
  const lowest = item.offers.find((offer) => offer.quotationItemId === item.lowestQuotationItemId);
  const chosen = item.offers.find((offer) => offer.quotationItemId === quotationItemId);
  return Boolean(lowest && chosen && chosen.landedUnitCost > lowest.landedUnitCost);
}

export interface OrderPreview {
  supplierName: string;
  quotationId: string;
  lines: number;
  total: number;
}

/** The draft orders the current choices would raise, one per supplier. */
export function previewOrders(indent: PurchaseIndentDetail, choices: AwardChoices): OrderPreview[] {
  const bySupplier = new Map<string, OrderPreview>();
  for (const item of indent.items) {
    const choice = choices[item.id];
    if (item.purchaseOrderId || !choice?.quotationItemId) continue;
    const offer = item.offers.find((entry) => entry.quotationItemId === choice.quotationItemId);
    if (!offer) continue;
    const current = bySupplier.get(offer.quotationId) ?? {
      supplierName: offer.supplierName,
      quotationId: offer.quotationId,
      lines: 0,
      total: 0,
    };
    current.lines += 1;
    current.total = round2(current.total + offer.total);
    bySupplier.set(offer.quotationId, current);
  }
  return [...bySupplier.values()];
}

export function buildOrdersPayload(
  indent: PurchaseIndentDetail,
  choices: AwardChoices,
  orderDate: string,
  expectedDelivery: string,
): Built<CreateOrdersPayload> {
  if (!orderDate) return { payload: null, error: 'Enter the order date.' };
  if (expectedDelivery && expectedDelivery < orderDate) {
    return { payload: null, error: 'Expected delivery cannot be before the order date.' };
  }
  const awards: AwardPayload[] = [];
  for (const item of indent.items) {
    const choice = choices[item.id];
    if (item.purchaseOrderId || !choice?.quotationItemId) continue;
    if (needsReason(item, choice.quotationItemId) && !choice.reason.trim()) {
      return {
        payload: null,
        error: `${item.medicineName}: say why this supplier was chosen over the lowest offer.`,
      };
    }
    awards.push({
      indentItemId: item.id,
      quotationItemId: choice.quotationItemId,
      ...(choice.reason.trim() ? { reason: choice.reason.trim() } : {}),
    });
  }
  if (awards.length === 0) {
    return { payload: null, error: 'Choose a supplier for at least one item.' };
  }
  return {
    payload: { orderDate, awards, ...(expectedDelivery ? { expectedDelivery } : {}) },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Ordering straight from the indent
// ---------------------------------------------------------------------------

export interface DirectOrderLine {
  indentItemId: string;
  medicineName: string;
  /** What `qty` counts — the item's purchase unit, e.g. "Strip". */
  unitLabel?: string;
  include: boolean;
  qty: string;
  unitPrice: string;
  gstPercent: string;
}

export interface DirectOrderDraft {
  supplierId: string;
  orderDate: string;
  expectedDelivery: string;
  notes: string;
  lines: DirectOrderLine[];
}

/** The open lines of an indent, each ticked at the quantity asked for. */
export function directOrderLines(indent: PurchaseIndentDetail): DirectOrderLine[] {
  return indent.items
    .filter((item) => !item.purchaseOrderId)
    .map((item) => ({
      indentItemId: item.id,
      medicineName: item.medicineName,
      unitLabel: item.purchaseUnitLabel ?? '',
      include: true,
      qty: String(item.qty),
      unitPrice: '',
      gstPercent: '',
    }));
}

export function directOrderTotals(lines: DirectOrderLine[]): { subtotal: number; gstAmount: number; total: number } {
  let subtotal = 0;
  let gstAmount = 0;
  for (const line of lines) {
    if (!line.include) continue;
    const amount = round2(Math.max(0, decimal(line.qty) ?? 0) * Math.max(0, decimal(line.unitPrice) ?? 0));
    subtotal = round2(subtotal + amount);
    gstAmount = round2(gstAmount + round2((amount * Math.max(0, decimal(line.gstPercent) ?? 0)) / 100));
  }
  return { subtotal, gstAmount, total: round2(subtotal + gstAmount) };
}

export function buildDirectOrderPayload(draft: DirectOrderDraft): Built<DirectOrderPayload> {
  if (!draft.supplierId) return { payload: null, error: 'Pick the supplier to order from.' };
  if (!draft.orderDate) return { payload: null, error: 'Enter the order date.' };
  if (draft.expectedDelivery && draft.expectedDelivery < draft.orderDate) {
    return { payload: null, error: 'Expected delivery cannot be before the order date.' };
  }
  const lines: DirectOrderPayload['lines'] = [];
  for (const line of draft.lines) {
    if (!line.include) continue;
    const qty = wholeNumber(line.qty);
    if (qty === null || qty < 1) {
      return { payload: null, error: `${line.medicineName}: the quantity must be a whole number of at least 1.` };
    }
    const rate = decimal(line.unitPrice);
    if (rate === null || rate <= 0) {
      return {
        payload: null,
        error: `${line.medicineName}: enter the rate agreed with the supplier. A paid line cannot be at 0.`,
      };
    }
    const gst = line.gstPercent.trim() === '' ? 0 : decimal(line.gstPercent);
    if (gst === null || gst < 0 || gst > 100) {
      return { payload: null, error: `${line.medicineName}: GST must be between 0 and 100 %.` };
    }
    lines.push({ indentItemId: line.indentItemId, qty, unitPrice: round2(rate), gstPercent: round2(gst) });
  }
  if (lines.length === 0) return { payload: null, error: 'Tick at least one item to order.' };
  return {
    payload: {
      supplierId: draft.supplierId,
      orderDate: draft.orderDate,
      lines,
      ...(draft.expectedDelivery ? { expectedDelivery: draft.expectedDelivery } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
    },
    error: null,
  };
}

/**
 * The supplier to suggest: the items' preferred supplier, when every ticked
 * item that names one names the same one.
 */
export function commonSupplier(supplierIds: Array<string | null | undefined>): string {
  const named = [...new Set(supplierIds.filter((value): value is string => Boolean(value)))];
  return named.length === 1 ? named[0] : '';
}

/**
 * The supplier a direct order starts with: the one every open item prefers,
 * unless this indent already heard that supplier cannot fill it — they
 * declined to quote, or quoted an open item as not available. Suggesting them
 * would order from the one party known to say no.
 */
export function directOrderSupplier(
  indent: PurchaseIndentDetail,
  preferredSupplierIds: Array<string | null | undefined>,
): string {
  const preferred = commonSupplier(preferredSupplierIds);
  if (!preferred) return '';
  const declined = indent.quotations.some(
    (quotation) => quotation.supplierId === preferred && quotation.status === 'Declined',
  );
  const cannotSupply = indent.items
    .filter((item) => !item.purchaseOrderId)
    .some((item) => item.offers.some((offer) => offer.supplierId === preferred && !offer.available));
  return declined || cannotSupply ? '' : preferred;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const INDENT_STATUS_TONES: Record<string, string> = {
  Draft: 'bg-muted text-muted-foreground border-border',
  Sent: 'bg-info/15 text-info-emphasis border-info/40',
  Quoted: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Ordered: 'bg-success/20 text-success-emphasis border-success/40',
  Closed: 'bg-muted text-foreground border-border',
  Cancelled: 'bg-danger/15 text-danger-emphasis border-danger/40',
  Requested: 'bg-info/15 text-info-emphasis border-info/40',
  Received: 'bg-success/20 text-success-emphasis border-success/40',
  Declined: 'bg-danger/15 text-danger-emphasis border-danger/40',
};

const CHANNEL_NAMES: Record<string, string> = {
  whatsapp: 'WhatsApp',
  email: 'email',
  manual: 'marked as handed over',
};

/**
 * What a send did, in one sentence per outcome. `describeReason` turns a
 * dispatch reason ("missing_email_recipient") into words.
 */
export function describeSend(
  result: Pick<SendResult, 'attempts'>,
  describeReason: (reason: string | null) => string,
): { sent: string | null; notSent: string | null } {
  const sent = result.attempts.filter((attempt) => attempt.status === 'SENT');
  const missed = result.attempts.filter((attempt) => attempt.status !== 'SENT');
  return {
    sent: sent.length
      ? `Request ${sent.map((attempt) => (attempt.channel === 'manual' ? CHANNEL_NAMES.manual : `sent by ${CHANNEL_NAMES[attempt.channel] ?? attempt.channel}`)).join(' and ')}.`
      : null,
    notSent: missed.length
      ? missed
          .map((attempt) => `Not sent by ${CHANNEL_NAMES[attempt.channel] ?? attempt.channel}: ${describeReason(attempt.reason)}.`)
          .join(' ')
      : null,
  };
}

/** "3 of 4 quoted", the indent list's one-glance progress. */
export function quoteProgress(indent: { supplierCount: number; quotedCount: number }): string {
  if (indent.supplierCount === 0) return 'No suppliers yet';
  return `${indent.quotedCount} of ${indent.supplierCount} quoted`;
}
