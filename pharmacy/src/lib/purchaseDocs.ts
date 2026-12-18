/**
 * The rules behind the purchase document screens — orders, receipts against
 * them, supplier bills, payments and the checks between them — kept out of
 * React so each is tested once and the form, the preview and the payload
 * cannot disagree.
 *
 * Every payload builder returns either the exact body the API's DTO declares
 * or a sentence saying what is wrong, so a form refuses in words before the
 * server refuses with a bare 400.
 */

import { lineFigures, parseExpiryInput, round2 } from './purchaseEntry';
import type { PurchaseOrder, PurchaseOrderItem } from './pharmacyApi';
import type {
  GoodsReceiptDetail,
  GoodsReceiptRow,
  PurchaseOrderPayload,
  PurchaseOrderStatus,
  ReceivePurchaseOrderPayload,
  SupplierBill,
  SupplierBillPayload,
  UnbilledReceipt,
  ImportResult,
} from './api/purchaseApi';

type Built<T> = { payload: T; error: null } | { payload: null; error: string };

function fail<T>(error: string): Built<T> {
  return { payload: null, error };
}

function ok<T>(payload: T): Built<T> {
  return { payload, error: null };
}

/** A typed field as a number; blank is `null`, not zero. */
export function readNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function isWholeNumber(value: number | null): value is number {
  return value !== null && Number.isInteger(value);
}

// ---------------------------------------------------------------------------
// Purchase order workflow
// ---------------------------------------------------------------------------

export interface StatusAction {
  status: PurchaseOrderStatus;
  label: string;
  /** Asked before the change; absent for a change that is easily undone. */
  confirm?: string;
  tone: 'primary' | 'danger' | 'secondary';
}

/**
 * What an order in this status may move to from the list.
 *
 * Narrower than what `PATCH purchase-orders/:id/status` accepts on purpose:
 *  - "Received" is only offered on a part-received order, as closing it
 *    short. Set on an order nothing was booked against, it would mark goods
 *    as arrived that never moved stock.
 *  - A cancelled order is not reopened. Editing it afterwards rewrites its
 *    lines with nothing received (`updatePurchaseOrder`), which would erase
 *    a part-receipt taken before the cancel.
 */
export function purchaseOrderActions(status: string): StatusAction[] {
  switch (status) {
    case 'Draft':
      return [
        { status: 'Ordered', label: 'Mark as ordered', tone: 'primary' },
        {
          status: 'Cancelled',
          label: 'Cancel order',
          tone: 'danger',
          confirm: 'Cancel this order? A cancelled order cannot be received or reopened.',
        },
      ];
    case 'Ordered':
      return [
        { status: 'Draft', label: 'Back to draft', tone: 'secondary' },
        {
          status: 'Cancelled',
          label: 'Cancel order',
          tone: 'danger',
          confirm: 'Cancel this order? A cancelled order cannot be received or reopened.',
        },
      ];
    case 'Partially Received':
      return [
        {
          status: 'Received',
          label: 'Close short',
          tone: 'secondary',
          confirm:
            'Close this order as received? What is still pending will not be expected any more, and the order cannot be received against again.',
        },
      ];
    default:
      return [];
  }
}

/** `updatePurchaseOrder` refuses anything past Ordered. */
export function canEditPurchaseOrder(status: string): boolean {
  return status === 'Draft' || status === 'Ordered';
}

/** `receivePurchaseOrder` refuses a cancelled or fully received order. */
export function canReceivePurchaseOrder(status: string): boolean {
  return status === 'Draft' || status === 'Ordered' || status === 'Partially Received';
}

export function pendingQty(item: Pick<PurchaseOrderItem, 'qty' | 'receivedQty'>): number {
  return Math.max(0, Number(item.qty ?? 0) - Number(item.receivedQty ?? 0));
}

// ---------------------------------------------------------------------------
// Purchase order list query (nestjs-paginate)
// ---------------------------------------------------------------------------

/** The list filter's own "still expected" choice, next to the real statuses. */
export const OPEN_ORDERS = 'OPEN';
const OPEN_STATUSES = ['Draft', 'Ordered', 'Partially Received'];

export interface PurchaseOrderListFilter {
  search?: string;
  status?: string;
  supplierId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
}

/**
 * The query `GET purchase-orders` takes, in nestjs-paginate's wire format.
 * Only the filters `PHARMACY_PURCHASE_ORDER_PAGINATION_CONFIG` declares are
 * sent; a date range is two operators on one key.
 */
export function purchaseOrderQuery(
  filter: PurchaseOrderListFilter,
): Record<string, string | number | string[] | undefined> {
  const status = filter.status?.trim();
  const dates = [
    filter.dateFrom ? `$gte:${filter.dateFrom}` : '',
    filter.dateTo ? `$lte:${filter.dateTo}` : '',
  ].filter(Boolean);
  return {
    page: filter.page,
    limit: filter.limit,
    sortBy: filter.sortBy,
    search: filter.search?.trim() || undefined,
    'filter.status': !status
      ? undefined
      : status === OPEN_ORDERS
        ? `$in:${OPEN_STATUSES.join(',')}`
        : `$eq:${status}`,
    'filter.supplierId': filter.supplierId ? `$eq:${filter.supplierId}` : undefined,
    'filter.orderDate': dates.length ? dates : undefined,
  };
}

// ---------------------------------------------------------------------------
// Purchase order form
// ---------------------------------------------------------------------------

export interface PoDraftLine {
  key: string;
  medicineId: string;
  medicineName: string;
  /** What `qty` counts — the item's purchase unit, e.g. "Strip". */
  unitLabel?: string;
  qty: string;
  unitPrice: string;
  gstPercent: string;
}

export interface PoDraft {
  supplierId: string;
  orderDate: string;
  expectedDelivery: string;
  notes: string;
  lines: PoDraftLine[];
}

export interface PoTotals {
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
}

/**
 * How many packs "Order now" puts on the order for one item.
 *
 * Enough to bring stock back to twice its alert level — the same top-up a
 * warehouse requisition makes for an item with no maximum — rounded up to
 * whole packs. An item with no alert level, or already above that, starts
 * at one pack for the buyer to change.
 */
export function suggestedOrderPacks(item: {
  stockQty?: number | null;
  minStockLevel?: number | null;
  reorderLevel?: number | null;
  unitsPerPurchaseUnit?: number | null;
}): number {
  const perPack = Math.max(1, Math.trunc(Number(item.unitsPerPurchaseUnit)) || 1);
  const alertAt = Math.max(Number(item.minStockLevel) || 0, Number(item.reorderLevel) || 0);
  const shortfall = alertAt * 2 - Math.max(0, Number(item.stockQty) || 0);
  return alertAt > 0 && shortfall > 0 ? Math.max(1, Math.ceil(shortfall / perPack)) : 1;
}

/**
 * The same sums `computePurchaseOrderTotals` makes on the server: qty × rate
 * per line, GST on that, no discount. Rounded to paise the way the numeric
 * columns will store them.
 */
export function poDraftTotals(lines: ReadonlyArray<Pick<PoDraftLine, 'qty' | 'unitPrice' | 'gstPercent'>>): PoTotals {
  let subtotal = 0;
  let gstAmount = 0;
  for (const line of lines) {
    const amount = Math.max(0, readNumber(line.qty) ?? 0) * Math.max(0, readNumber(line.unitPrice) ?? 0);
    subtotal += amount;
    gstAmount += (amount * Math.max(0, readNumber(line.gstPercent) ?? 0)) / 100;
  }
  return {
    subtotal: round2(subtotal),
    gstAmount: round2(gstAmount),
    totalAmount: round2(subtotal + gstAmount),
  };
}

/** An order loaded back into the form, for editing. */
export function draftFromPurchaseOrder(order: PurchaseOrder): PoDraft {
  return {
    supplierId: order.supplierId,
    orderDate: String(order.orderDate ?? '').slice(0, 10),
    expectedDelivery: order.expectedDelivery ? String(order.expectedDelivery).slice(0, 10) : '',
    notes: order.notes ?? '',
    lines: (order.items ?? []).map((item) => ({
      key: item.id,
      medicineId: item.medicineId,
      medicineName: item.medicineName,
      unitLabel: item.purchaseUnitLabel ?? '',
      qty: String(item.qty),
      unitPrice: String(item.unitPrice),
      gstPercent: String(item.gstPercent ?? 0),
    })),
  };
}

/** The body `CreatePurchaseOrderDto` takes, or why it cannot be sent. */
export function buildPurchaseOrderPayload(draft: PoDraft): Built<PurchaseOrderPayload> {
  if (!draft.supplierId) return fail('Pick the supplier the order goes to.');
  if (!draft.orderDate) return fail('The order needs a date.');
  if (draft.expectedDelivery && draft.expectedDelivery < draft.orderDate) {
    return fail('Expected delivery is before the order date.');
  }
  if (draft.lines.length === 0) return fail('Add at least one item to the order.');

  const items: PurchaseOrderPayload['items'] = [];
  for (const line of draft.lines) {
    const qty = readNumber(line.qty);
    if (!isWholeNumber(qty) || qty < 1) {
      return fail(`${line.medicineName}: the quantity has to be a whole number of at least 1.`);
    }
    // Blank is "rate on the bill", sent as 0.
    const unitPrice = line.unitPrice.trim() === '' ? 0 : readNumber(line.unitPrice);
    if (unitPrice === null || unitPrice < 0) {
      return fail(`${line.medicineName}: enter a rate of zero or more.`);
    }
    const gstPercent = readNumber(line.gstPercent) ?? 0;
    if (gstPercent < 0 || gstPercent > 100) {
      return fail(`${line.medicineName}: GST has to be between 0 and 100%.`);
    }
    items.push({ medicineId: line.medicineId, qty, unitPrice: round2(unitPrice), gstPercent });
  }

  return ok({
    supplierId: draft.supplierId,
    orderDate: draft.orderDate,
    ...(draft.expectedDelivery ? { expectedDelivery: draft.expectedDelivery } : {}),
    ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
    items,
  });
}

// ---------------------------------------------------------------------------
// Receiving against an order
// ---------------------------------------------------------------------------

export interface ReceiveLineDraft {
  itemId: string;
  medicineName: string;
  /** What the received and free quantities count, e.g. "Strip". */
  unitLabel?: string;
  orderedQty: number;
  alreadyReceived: number;
  pending: number;
  orderedRate: number;
  receivedQty: string;
  freeQty: string;
  unitPrice: string;
  batchNo: string;
  /** As typed: `03/27`, `31/03/2027` or `2027-03-31`. */
  expiryText: string;
  /** MRP per pack, as printed on it; the batch keeps it per loose unit. */
  mrp: string;
  /** Loose units in one pack, to turn the pack MRP into a per-unit one. */
  unitsPerPack: number;
}

/** The free goods still owed on this line: promised less already received. */
function expectedFreeQty(item: PurchaseOrderItem): string {
  const owed = Number(item.freeQty ?? 0) - Number(item.receivedFreeQty ?? 0);
  return owed > 0 ? String(owed) : '';
}

/**
 * A goods receipt worked out the way its supplier bill was: gross, scheme,
 * trade and cash discounts, taxable, GST, round-off and the rupee total. The
 * taxable and GST are the receipt's own stored figures; the discounts are
 * rebuilt from the bill rate and percentages kept with each line. A line kept
 * before those existed (or from a purchase order) counts at its amount, with
 * no discount, so older receipts still add up.
 */
export function receiptBillFigures(receipt: {
  cashDiscountPercent?: number | string | null;
  items: ReadonlyArray<{
    chargedQty: number | string;
    unitPrice: number | string;
    amount: number | string;
    billRate?: number | string | null;
    discountPercent?: number | string | null;
    schemePercent?: number | string | null;
    gstAmount?: number | string | null;
  }>;
}) {
  const cashPercent = Number(receipt.cashDiscountPercent ?? 0) || 0;
  let gross = 0;
  let scheme = 0;
  let discount = 0;
  let cash = 0;
  let taxable = 0;
  let gst = 0;
  for (const line of receipt.items) {
    const amount = Number(line.amount) || 0;
    taxable += amount;
    gst += Number(line.gstAmount ?? 0) || 0;
    if (line.billRate === null || line.billRate === undefined) {
      gross += amount;
      continue;
    }
    const figures = lineFigures(
      {
        qty: Number(line.chargedQty) || 0,
        rate: Number(line.billRate) || 0,
        discountPercent: Number(line.discountPercent ?? 0) || 0,
        schemePercent: Number(line.schemePercent ?? 0) || 0,
        gstPercent: 0,
      },
      cashPercent,
    );
    gross += figures.gross;
    scheme += figures.scheme;
    discount += figures.discount;
    cash += figures.cash;
  }
  const net = round2(round2(taxable) + round2(gst));
  const payable = Math.round(net);
  return {
    hasBillFigures: receipt.items.some((line) => line.billRate !== null && line.billRate !== undefined),
    cashPercent,
    gross: round2(gross),
    scheme: round2(scheme),
    discount: round2(discount),
    cash: round2(cash),
    taxable: round2(taxable),
    gst: round2(gst),
    net,
    roundOff: round2(payable - net),
    payable,
  };
}

/** One line per order line still expected, filled with what is still to come. */
export function receiveDraftLines(order: PurchaseOrder): ReceiveLineDraft[] {
  return (order.items ?? [])
    .filter((item) => pendingQty(item) > 0)
    .map((item) => ({
      itemId: item.id,
      medicineName: item.medicineName,
      unitLabel: item.purchaseUnitLabel ?? '',
      orderedQty: Number(item.qty),
      alreadyReceived: Number(item.receivedQty),
      pending: pendingQty(item),
      orderedRate: Number(item.unitPrice),
      receivedQty: String(pendingQty(item)),
      freeQty: expectedFreeQty(item),
      // Ordered at 0 ("on the bill"): left blank, so the bill's rate is typed.
      unitPrice: Number(item.unitPrice) > 0 ? String(item.unitPrice) : '',
      batchNo: '',
      expiryText: '',
      mrp: '',
      unitsPerPack: Math.max(1, Math.trunc(Number(item.unitsPerPurchaseUnit)) || 1),
    }));
}

export interface ReceiveHeader {
  receivedDate: string;
  supplierInvoiceNo: string;
  supplierInvoiceDate: string;
  warehouseId: string;
  /** Receive into this pharmacy instead of a godown. */
  pharmacyId?: string;
  notes: string;
}

/**
 * The body `ReceivePurchaseOrderDto` takes. A line left at 0 or blank is not
 * part of this delivery. Batch and expiry are required on every line received:
 * the API lets a batch be omitted only for an item that has exactly one, and
 * which batch arrived is not knowable until the box is open.
 */
export function buildReceivePayload(
  lines: readonly ReceiveLineDraft[],
  header: ReceiveHeader,
): Built<ReceivePurchaseOrderPayload> {
  const items: ReceivePurchaseOrderPayload['items'] = [];
  for (const line of lines) {
    const qty = readNumber(line.receivedQty);
    if (qty === null || qty === 0) continue;
    if (!isWholeNumber(qty) || qty < 0) {
      return fail(`${line.medicineName}: the received quantity has to be a whole number.`);
    }
    if (qty > line.pending) {
      return fail(`${line.medicineName}: only ${line.pending} still pending on the order.`);
    }
    const free = readNumber(line.freeQty) ?? 0;
    if (!isWholeNumber(free) || free < 0) {
      return fail(`${line.medicineName}: free quantity has to be a whole number.`);
    }
    const batchNo = line.batchNo.trim();
    if (!batchNo) return fail(`${line.medicineName}: enter the batch number printed on the pack.`);
    const expiryDate = parseExpiryInput(line.expiryText);
    if (!expiryDate) return fail(`${line.medicineName}: enter the expiry as MM/YY or a full date.`);
    const unitPrice = readNumber(line.unitPrice);
    if (unitPrice === null || unitPrice < 0) {
      return fail(`${line.medicineName}: enter the rate on the invoice.`);
    }
    const mrp = readNumber(line.mrp);
    if (mrp !== null && mrp < 0) return fail(`${line.medicineName}: MRP cannot be negative.`);

    items.push({
      itemId: line.itemId,
      receivedQty: qty,
      unitPrice: round2(unitPrice),
      batchNo,
      expiryDate,
      ...(free > 0 ? { freeQty: free } : {}),
      // Typed per pack; the batch is priced per loose unit, as the counter sells.
      ...(mrp !== null ? { mrp: round2(mrp / Math.max(1, line.unitsPerPack || 1)) } : {}),
    });
  }

  if (items.length === 0) return fail('Enter a received quantity on at least one line.');
  if (header.supplierInvoiceDate && header.receivedDate && header.supplierInvoiceDate > header.receivedDate) {
    return fail('The invoice is dated after the goods were received.');
  }

  return ok({
    items,
    ...(header.receivedDate ? { receivedDate: header.receivedDate } : {}),
    ...(header.warehouseId ? { warehouseId: header.warehouseId } : {}),
    ...(header.pharmacyId ? { pharmacyId: header.pharmacyId } : {}),
    ...(header.supplierInvoiceNo.trim() ? { supplierInvoiceNo: header.supplierInvoiceNo.trim() } : {}),
    ...(header.supplierInvoiceDate ? { supplierInvoiceDate: header.supplierInvoiceDate } : {}),
    ...(header.notes.trim() ? { notes: header.notes.trim() } : {}),
  });
}

// ---------------------------------------------------------------------------
// Purchase checking: an order against the receipts written for it
// ---------------------------------------------------------------------------

/** A received rate this far from the ordered one is flagged — the backend's receipt check uses 2%. */
export const RATE_TOLERANCE_PERCENT = 2;

export type QtyCheck = 'not-received' | 'short' | 'complete' | 'over' | 'not-ordered';

export interface PoGrnCheckRow {
  medicineId: string;
  medicineName: string;
  /** What the quantities count — the item's purchase unit, e.g. "Strip". */
  unitLabel: string;
  orderedQty: number;
  /** What the order line says has arrived — the figure stock was moved by. */
  orderReceivedQty: number;
  /** What the goods receipts for this order add up to. */
  receiptQty: number;
  receiptFreeQty: number;
  /** The rate on the order line now; see the note on `comparePurchaseOrderWithReceipts`. */
  orderRate: number;
  /** Charged-quantity weighted rate across the receipts; null when none. */
  receiptRate: number | null;
  rateDiffPercent: number | null;
  rateFlag: boolean;
  qtyCheck: QtyCheck;
  /** The order and the receipt register disagree on how much arrived. */
  registerGap: boolean;
  batches: string[];
}

export interface PoGrnCheck {
  rows: PoGrnCheckRow[];
  summary: {
    lineCount: number;
    receiptCount: number;
    orderedValue: number;
    receivedValue: number;
    shortLines: number;
    overLines: number;
    rateFlags: number;
    registerGaps: number;
  };
}

/** Which of the register's receipts belong to this order. */
export function receiptsForOrder(rows: readonly GoodsReceiptRow[], orderId: string): GoodsReceiptRow[] {
  return rows.filter((row) => row.purchaseOrderId === orderId);
}

function qtyCheckFor(ordered: number, received: number): QtyCheck {
  if (ordered <= 0) return 'not-ordered';
  if (received <= 0) return 'not-received';
  if (received < ordered) return 'short';
  if (received > ordered) return 'over';
  return 'complete';
}

/**
 * Ordered against received, per item, for one order.
 *
 * The server's three-way match (`GET reports/purchase-checking`) covers bills;
 * this stays for what that does not check: the order line's own `receivedQty`
 * against its receipts, and the batches that arrived. The order line keeps
 * the agreed rate (receiving records the charged rate on the receipt only).
 * Receipts taken before the GRN register existed moved the order line's
 * `receivedQty` but wrote no receipt; those show as a register gap.
 */
export function comparePurchaseOrderWithReceipts(
  order: PurchaseOrder,
  receipts: readonly GoodsReceiptDetail[],
): PoGrnCheck {
  interface Acc {
    medicineId: string;
    medicineName: string;
    unitLabel: string;
    orderedQty: number;
    orderReceivedQty: number;
    orderValue: number;
    receiptQty: number;
    receiptFreeQty: number;
    receiptValue: number;
    batches: Set<string>;
  }
  const byMedicine = new Map<string, Acc>();
  const entry = (medicineId: string, medicineName: string, unitLabel?: string | null): Acc => {
    const existing = byMedicine.get(medicineId);
    if (existing) {
      if (!existing.unitLabel && unitLabel) existing.unitLabel = unitLabel;
      return existing;
    }
    const created: Acc = {
      medicineId,
      medicineName,
      unitLabel: unitLabel ?? '',
      orderedQty: 0,
      orderReceivedQty: 0,
      orderValue: 0,
      receiptQty: 0,
      receiptFreeQty: 0,
      receiptValue: 0,
      batches: new Set(),
    };
    byMedicine.set(medicineId, created);
    return created;
  };

  for (const item of order.items ?? []) {
    const acc = entry(item.medicineId, item.medicineName, item.purchaseUnitLabel);
    acc.orderedQty += Number(item.qty ?? 0);
    acc.orderReceivedQty += Number(item.receivedQty ?? 0);
    acc.orderValue += Number(item.qty ?? 0) * Number(item.unitPrice ?? 0);
  }

  for (const receipt of receipts) {
    for (const line of receipt.items ?? []) {
      const acc = entry(line.medicineId, line.medicineName, line.purchaseUnitLabel);
      const charged = Number(line.chargedQty ?? 0);
      acc.receiptQty += charged;
      acc.receiptFreeQty += Number(line.freeQty ?? 0);
      acc.receiptValue += charged * Number(line.unitPrice ?? 0);
      if (line.batchNo) acc.batches.add(line.batchNo);
    }
  }

  const rows: PoGrnCheckRow[] = [...byMedicine.values()].map((acc) => {
    const orderRate = acc.orderedQty > 0 ? acc.orderValue / acc.orderedQty : 0;
    const receiptRate = acc.receiptQty > 0 ? acc.receiptValue / acc.receiptQty : null;
    const rateDiffPercent =
      receiptRate !== null && orderRate > 0 ? round2(((receiptRate - orderRate) / orderRate) * 100) : null;
    return {
      medicineId: acc.medicineId,
      medicineName: acc.medicineName,
      unitLabel: acc.unitLabel,
      orderedQty: acc.orderedQty,
      orderReceivedQty: acc.orderReceivedQty,
      receiptQty: acc.receiptQty,
      receiptFreeQty: acc.receiptFreeQty,
      orderRate: round2(orderRate),
      receiptRate: receiptRate === null ? null : round2(receiptRate),
      rateDiffPercent,
      rateFlag: rateDiffPercent !== null && Math.abs(rateDiffPercent) > RATE_TOLERANCE_PERCENT,
      qtyCheck:
        acc.orderedQty > 0 ? qtyCheckFor(acc.orderedQty, acc.orderReceivedQty) : 'not-ordered',
      registerGap: acc.orderReceivedQty !== acc.receiptQty,
      batches: [...acc.batches],
    };
  });

  return {
    rows,
    summary: {
      lineCount: rows.length,
      receiptCount: receipts.length,
      orderedValue: round2([...byMedicine.values()].reduce((sum, acc) => sum + acc.orderValue, 0)),
      receivedValue: round2([...byMedicine.values()].reduce((sum, acc) => sum + acc.receiptValue, 0)),
      shortLines: rows.filter((row) => row.qtyCheck === 'short' || row.qtyCheck === 'not-received').length,
      overLines: rows.filter((row) => row.qtyCheck === 'over' || row.qtyCheck === 'not-ordered').length,
      rateFlags: rows.filter((row) => row.rateFlag).length,
      registerGaps: rows.filter((row) => row.registerGap).length,
    },
  };
}

// ---------------------------------------------------------------------------
// Supplier bills
// ---------------------------------------------------------------------------

export interface BillDraft {
  supplierId: string;
  supplierBillNo: string;
  billDate: string;
  dueDate: string;
  purchaseOrderId: string;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  freightAmount: string;
  otherCharges: string;
  roundOffAmount: string;
  notes: string;
}

export function emptyBillDraft(billDate: string): BillDraft {
  return {
    supplierId: '',
    supplierBillNo: '',
    billDate,
    dueDate: '',
    purchaseOrderId: '',
    subtotal: '',
    discountAmount: '',
    cgstAmount: '',
    sgstAmount: '',
    igstAmount: '',
    cessAmount: '',
    freightAmount: '',
    otherCharges: '',
    roundOffAmount: '',
    notes: '',
  };
}

/** The amounts on a bill that are added to its taxable value. */
const BILL_ADDITIONS = [
  'cgstAmount',
  'sgstAmount',
  'igstAmount',
  'cessAmount',
  'freightAmount',
  'otherCharges',
  'roundOffAmount',
] as const;

/** The total `createSupplierBill` will compute, each part rounded as it rounds them. */
export function billDraftTotals(draft: BillDraft): { taxableValue: number; totalAmount: number } {
  const taxableValue = round2(round2(readNumber(draft.subtotal) ?? 0) - round2(readNumber(draft.discountAmount) ?? 0));
  const additions = BILL_ADDITIONS.reduce((sum, key) => sum + round2(readNumber(draft[key]) ?? 0), 0);
  return { taxableValue, totalAmount: round2(taxableValue + additions) };
}

/**
 * A draft started from a delivery nobody has billed.
 *
 * The API has no field linking a bill to a receipt: a receipt counts as billed
 * when a bill from the same supplier carries its invoice number
 * (`findUnbilledReceipts`). So the invoice number is carried across as the
 * bill number, and the value as a starting subtotal to be corrected from the
 * paper — a receipt's value is goods only, an order's includes estimated tax.
 */
export function billDraftFromUnbilled(
  row: UnbilledReceipt,
  options: { purchaseOrderId?: string | null } = {},
): BillDraft {
  return {
    ...emptyBillDraft(row.receivedOn),
    supplierId: row.supplierId,
    supplierBillNo: row.supplierInvoiceNo ?? '',
    purchaseOrderId:
      row.source === 'purchase-order' ? row.id : (options.purchaseOrderId ?? ''),
    subtotal: row.value > 0 ? String(row.value) : '',
    // The tax the delivery's lines carry, so the bill is not saved without
    // its GST; still checked against the supplier's paper before saving.
    cgstAmount: row.cgst > 0 ? String(row.cgst) : '',
    sgstAmount: row.sgst > 0 ? String(row.sgst) : '',
    igstAmount: row.igst > 0 ? String(row.igst) : '',
    notes: `Against ${row.source === 'receipt' ? 'goods receipt' : 'purchase order'} ${row.code}`,
  };
}

/** The body `CreateSupplierBillDto` takes, or why it cannot be sent. */
export function buildSupplierBillPayload(draft: BillDraft): Built<SupplierBillPayload> {
  if (!draft.supplierId) return fail('Pick the supplier the bill is from.');
  const billNo = draft.supplierBillNo.trim();
  if (!billNo) return fail("Enter the supplier's own bill number.");
  if (!draft.billDate) return fail('The bill needs a date.');
  if (draft.dueDate && draft.dueDate < draft.billDate) {
    return fail('A bill cannot fall due before it was raised.');
  }
  const subtotal = readNumber(draft.subtotal);
  if (subtotal === null || subtotal < 0) return fail('Enter the goods value before discount and tax.');

  const optional: Partial<SupplierBillPayload> = {};
  for (const key of ['discountAmount', ...BILL_ADDITIONS] as const) {
    const raw = draft[key];
    if (!String(raw).trim()) continue;
    const value = readNumber(raw);
    if (value === null) return fail('One of the amounts is not a number.');
    if (key !== 'roundOffAmount' && value < 0) return fail('Amounts other than round-off cannot be negative.');
    optional[key] = round2(value);
  }
  if ((optional.discountAmount ?? 0) > subtotal) {
    return fail('Discount cannot exceed the value of the goods.');
  }
  if (billDraftTotals(draft).totalAmount <= 0) return fail('A bill must be worth something.');

  return ok({
    supplierId: draft.supplierId,
    supplierBillNo: billNo,
    billDate: draft.billDate,
    ...(draft.dueDate ? { dueDate: draft.dueDate } : {}),
    ...(draft.purchaseOrderId ? { purchaseOrderId: draft.purchaseOrderId } : {}),
    subtotal: round2(subtotal),
    ...optional,
    ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
  });
}

// ---------------------------------------------------------------------------
// Paying bills
// ---------------------------------------------------------------------------

export interface PaymentPlan {
  supplierId: string | null;
  supplierName: string | null;
  outstanding: number;
  allocations: Array<{ billId: string; billNo: string; amount: number }>;
  /** Paid beyond what the chosen bills owe: stays with the supplier on account. */
  unallocated: number;
  error: string | null;
}

/**
 * How a payment spreads over the bills picked for it: oldest due first, each
 * bill up to what it still owes. The API would do the same with no
 * allocations at all, but across every open bill of the supplier — naming the
 * bills is what makes "pay these three" pay these three.
 */
export function planPayment(selected: readonly SupplierBill[], amount: number | null): PaymentPlan {
  const empty: PaymentPlan = {
    supplierId: null,
    supplierName: null,
    outstanding: 0,
    allocations: [],
    unallocated: 0,
    error: null,
  };
  if (selected.length === 0) return { ...empty, error: 'Pick at least one bill to pay.' };

  const supplierIds = new Set(selected.map((bill) => bill.supplierId));
  if (supplierIds.size > 1) {
    return { ...empty, error: 'A payment goes to one supplier. Pick bills from one supplier only.' };
  }
  const open = selected.filter((bill) => bill.status !== 'Cancelled' && bill.outstandingAmount > 0);
  const outstanding = round2(open.reduce((sum, bill) => sum + bill.outstandingAmount, 0));
  const base = {
    ...empty,
    supplierId: selected[0].supplierId,
    supplierName: selected[0].supplierName,
    outstanding,
  };
  if (open.length === 0) return { ...base, error: 'Nothing is outstanding on the bills picked.' };
  if (amount === null || !(amount > 0)) return { ...base, error: 'Enter the amount paid.' };

  const ordered = [...open].sort((a, b) =>
    (a.dueDate ?? a.billDate).localeCompare(b.dueDate ?? b.billDate) ||
    a.billDate.localeCompare(b.billDate) ||
    // Same dates: the bill recorded first (SBL-000001 before SBL-000002).
    a.code.localeCompare(b.code),
  );
  let remaining = round2(amount);
  const allocations: PaymentPlan['allocations'] = [];
  for (const bill of ordered) {
    if (remaining <= 0) break;
    const share = round2(Math.min(remaining, bill.outstandingAmount));
    allocations.push({ billId: bill.id, billNo: bill.supplierBillNo, amount: share });
    remaining = round2(remaining - share);
  }
  return { ...base, allocations, unallocated: remaining };
}

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

/** `MEDICINE_IMPORT_SUPPORTED_EXTENSIONS`, which every importer's parser checks. */
export const IMPORT_EXTENSIONS = ['csv', 'xlsx', 'xls'] as const;

export function isImportableFile(name: string): boolean {
  const extension = name.toLowerCase().split('.').pop() ?? '';
  return (IMPORT_EXTENSIONS as readonly string[]).includes(extension);
}

/** One line on what an import did, for the toast and the result card. */
export function describeImportResult(result: ImportResult | null, noun: string): string {
  if (!result) return 'The import returned nothing.';
  const parts: string[] = [];
  if (result.receipts?.length) {
    parts.push(
      `${result.receipts.length} goods receipt${result.receipts.length === 1 ? '' : 's'} created (${result.receipts.join(', ')})`,
    );
  } else if (result.createdCount || result.updatedCount) {
    if (result.createdCount) parts.push(`${result.createdCount} ${noun} added`);
    if (result.updatedCount) parts.push(`${result.updatedCount} updated`);
  }
  parts.push(`${result.successCount} row${result.successCount === 1 ? '' : 's'} read`);
  if (result.failureCount) {
    parts.push(`${result.failureCount} row${result.failureCount === 1 ? '' : 's'} refused`);
  }
  const skipped = result.skippedRows?.length ?? 0;
  if (skipped) {
    parts.push(`${skipped} skipped`);
  }
  return `${parts.join(', ')}.`;
}

// ---------------------------------------------------------------------------
// Sorting a list the browser holds in full
// ---------------------------------------------------------------------------

/**
 * Rows ordered by one value, stable, blanks last whichever way. Numbers
 * compare as numbers; everything else as text, so ISO dates sort by date.
 */
export function sortRows<T>(
  rows: readonly T[],
  value: (row: T) => string | number | null | undefined,
  direction: 'ASC' | 'DESC',
): T[] {
  const sign = direction === 'ASC' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, key: value(row) }))
    .sort((a, b) => {
      const aBlank = a.key === null || a.key === undefined || a.key === '';
      const bBlank = b.key === null || b.key === undefined || b.key === '';
      if (aBlank || bBlank) return aBlank === bBlank ? a.index - b.index : aBlank ? 1 : -1;
      const diff =
        typeof a.key === 'number' && typeof b.key === 'number'
          ? a.key - b.key
          : String(a.key).localeCompare(String(b.key), 'en', { numeric: true, sensitivity: 'base' });
      return diff !== 0 ? diff * sign : a.index - b.index;
    })
    .map((entry) => entry.row);
}

/**
 * A receipt that changed the expiry or MRP of a batch already on the shelf.
 * The goods are in either way; this is the line that tells whoever booked them
 * to check the pack. Null when nothing changed.
 */
export function describeBatchWarnings(result: { batchWarnings?: string[] } | null): string | null {
  const warnings = result?.batchWarnings ?? [];
  return warnings.length ? warnings.join(' ') : null;
}
