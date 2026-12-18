/**
 * The rules behind the Sales and Delivery & Online screens, kept free of
 * React so they are tested once: what an invoice list adds up to, which bills
 * still owe money, what a drawer should hold, and which next step a delivery
 * or a stock hold may take.
 *
 * No JSX here, so `node --test` can load it.
 */

import { money, toNumber } from './format';
import type { PosSale } from './pharmacyApi';
import type { SortDirection, SortDirections, TableSort } from './tableSort';
import type {
  DayEndSettlement,
  Delivery,
  DeliveryStatus,
  Reservation,
  SendInvoiceResult,
} from './api/salesDeliveryApi';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Anything under half a paisa is rounding, not money owed. */
const PAISA = 0.005;

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

export const PAYMENT_STATUS_FILTERS = ['All', 'Paid', 'Partial', 'Pending'] as const;
export type PaymentStatusFilter = (typeof PAYMENT_STATUS_FILTERS)[number];

/** Chip classes per payment status, from the theme's own tones. */
export function paymentStatusTone(status: string | null | undefined): string {
  switch (status) {
    case 'Paid':
      return 'bg-success/15 text-success-emphasis border-success/40';
    case 'Partial':
      return 'bg-warning/15 text-warning-emphasis border-warning/40';
    case 'Pending':
      return 'bg-danger/15 text-danger-emphasis border-danger/40';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

/**
 * The small line under a returned bill's amount, or null when nothing came
 * back. Net takes off everything credited; the title says how much of that was
 * money paid back and how much only cancelled what was owed.
 */
export function saleReturnLine(
  sale: Pick<
    PosSale,
    | 'totalAmount'
    | 'returnedAmount'
    | 'returnRefundedAmount'
    | 'returnAdjustedAmount'
    | 'netAmount'
    | 'returnedItems'
  >,
): { text: string; title: string; items: string } | null {
  const returned = toNumber(sale.returnedAmount);
  if (returned <= 0) return null;
  const net = sale.netAmount ?? toNumber(sale.totalAmount) - returned;
  const refunded = toNumber(sale.returnRefundedAmount);
  const adjusted = toNumber(sale.returnAdjustedAmount);
  const settled = [
    refunded > 0 ? `Refunded ${money(refunded)}` : null,
    adjusted > 0 ? `Set off against due ${money(adjusted)}` : null,
    returned - refunded - adjusted >= 0.005 ? `Still to refund ${money(returned - refunded - adjusted)}` : null,
  ];
  return {
    text: `Returned ${money(returned)} · Net ${money(net)}`,
    title: settled.filter(Boolean).join(' · '),
    items: (sale.returnedItems ?? [])
      .map((item) => `${item.medicineName} × ${item.qty}`)
      .join(', '),
  };
}

/**
 * Only bills are invoices. An `Adjustment` row is the record of an edit to a
 * bill, not a second bill, and adding it in would count the same sale twice.
 */
export function invoicesOnly(sales: readonly PosSale[]): PosSale[] {
  return sales.filter((sale) => sale.kind !== 'Adjustment');
}

/**
 * Narrows by payment status. Done here rather than on the server because
 * `GET pos/sales` takes no payment-status filter.
 */
export function filterByPaymentStatus(
  sales: readonly PosSale[],
  status: PaymentStatusFilter,
): PosSale[] {
  if (status === 'All') return [...sales];
  return sales.filter((sale) => (sale.paymentStatus ?? 'Paid') === status);
}

export interface InvoiceTotals {
  count: number;
  billed: number;
  paid: number;
  due: number;
}

export function invoiceTotals(sales: readonly PosSale[]): InvoiceTotals {
  return sales.reduce<InvoiceTotals>(
    (totals, sale) => ({
      count: totals.count + 1,
      billed: round2(totals.billed + toNumber(sale.totalAmount)),
      paid: round2(totals.paid + toNumber(sale.paidAmount)),
      due: round2(totals.due + toNumber(sale.dueAmount)),
    }),
    { count: 0, billed: 0, paid: 0, due: 0 },
  );
}

/** The number the customer's copy carries, falling back to the bill code. */
export function invoiceNumberOf(sale: Pick<PosSale, 'invoiceNumber' | 'code'>): string {
  return sale.invoiceNumber?.trim() || sale.code;
}

export type InvoiceSortColumn = 'date' | 'invoice' | 'customer' | 'amount' | 'paid' | 'due' | 'updated';

export const INVOICE_SORT_DIRECTIONS: SortDirections<InvoiceSortColumn> = {
  date: 'DESC',
  invoice: 'ASC',
  customer: 'ASC',
  amount: 'DESC',
  paid: 'DESC',
  due: 'DESC',
  updated: 'DESC',
};

function compareText(a: string, b: string, direction: SortDirection): number {
  const result = a.localeCompare(b, 'en-IN', { numeric: true, sensitivity: 'base' });
  return direction === 'ASC' ? result : -result;
}

function compareNumber(a: number, b: number, direction: SortDirection): number {
  return direction === 'ASC' ? a - b : b - a;
}

/** A sorted copy; ties keep the server's newest-first order. */
export function sortInvoices(
  sales: readonly PosSale[],
  sort: TableSort<InvoiceSortColumn>,
): PosSale[] {
  const { column, direction } = sort;
  return sales
    .map((sale, index) => ({ sale, index }))
    .sort((left, right) => {
      const a = left.sale;
      const b = right.sale;
      let result = 0;
      switch (column) {
        case 'date':
          result = compareNumber(Date.parse(a.createdAt) || 0, Date.parse(b.createdAt) || 0, direction);
          break;
        case 'invoice':
          result = compareText(invoiceNumberOf(a), invoiceNumberOf(b), direction);
          break;
        case 'customer':
          result = compareText(a.customerName ?? '', b.customerName ?? '', direction);
          break;
        case 'amount':
          result = compareNumber(toNumber(a.totalAmount), toNumber(b.totalAmount), direction);
          break;
        case 'paid':
          result = compareNumber(toNumber(a.paidAmount), toNumber(b.paidAmount), direction);
          break;
        case 'due':
          result = compareNumber(toNumber(a.dueAmount), toNumber(b.dueAmount), direction);
          break;
        case 'updated':
          result = compareNumber(
            Date.parse(a.updatedAt ?? a.createdAt) || 0,
            Date.parse(b.updatedAt ?? b.createdAt) || 0,
            direction,
          );
          break;
      }
      return result || left.index - right.index;
    })
    .map(({ sale }) => sale);
}

/**
 * One line for the counter after a send: which channel it went out on, or
 * why each one was not used. "Did not send" and "could not send" read
 * differently on purpose.
 */
export function describeSendResult(result: SendInvoiceResult | null): string {
  if (!result) return 'The invoice was not sent.';
  const label = (channel: string) => (channel === 'whatsapp' ? 'WhatsApp' : 'email');
  if (result.sentChannel) {
    return `Invoice ${result.invoiceNumber} sent on ${label(result.sentChannel)}.`;
  }
  const reasons = result.attempts
    .map((attempt) => `${label(attempt.channel)}: ${(attempt.reason ?? attempt.status.toLowerCase()).replace(/_/g, ' ')}`)
    .join('; ');
  return reasons ? `Not sent - ${reasons}.` : 'Not sent - no channel is available for this customer.';
}

// ---------------------------------------------------------------------------
// Dues
// ---------------------------------------------------------------------------

/** Whole days since a bill was raised, never negative. */
export function ageInDays(createdAt: string, now: Date = new Date()): number {
  const raised = Date.parse(createdAt);
  if (!Number.isFinite(raised)) return 0;
  return Math.max(0, Math.floor((now.getTime() - raised) / 86_400_000));
}

/**
 * Bills that still owe money, oldest first - the order a person chasing dues
 * works in. `GET pos/sales` has no due filter, so this runs over what it
 * returned.
 */
export function outstandingDues(sales: readonly PosSale[]): PosSale[] {
  return invoicesOnly(sales)
    .filter((sale) => toNumber(sale.dueAmount) > PAISA)
    .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
}

/** Ageing buckets for the dues tiles: 0-30, 31-60, over 60 days. */
export function dueAgeing(
  dues: readonly PosSale[],
  now: Date = new Date(),
): { upTo30: number; upTo60: number; over60: number } {
  return dues.reduce(
    (buckets, sale) => {
      const age = ageInDays(sale.createdAt, now);
      const due = toNumber(sale.dueAmount);
      if (age <= 30) buckets.upTo30 = round2(buckets.upTo30 + due);
      else if (age <= 60) buckets.upTo60 = round2(buckets.upTo60 + due);
      else buckets.over60 = round2(buckets.over60 + due);
      return buckets;
    },
    { upTo30: 0, upTo60: 0, over60: 0 },
  );
}

// ---------------------------------------------------------------------------
// Day end and cash closure
// ---------------------------------------------------------------------------

/** Column totals for the tender table: collected, refunded and net. */
export function tenderTotals(report: Pick<DayEndSettlement, 'methods'> | null): {
  collected: number;
  refunded: number;
  net: number;
} {
  return (report?.methods ?? []).reduce(
    (totals, row) => ({
      collected: round2(totals.collected + toNumber(row.collected)),
      refunded: round2(totals.refunded + toNumber(row.refunded)),
      net: round2(totals.net + toNumber(row.net)),
    }),
    { collected: 0, refunded: 0, net: 0 },
  );
}

/** `CASH_DENOMINATIONS` in backend pharmacy.cash-closure.ts. */
export const CASH_DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

/**
 * The drawer total from a note count, the way the server works it out: a
 * negative or fractional count of notes is not a thing, so it counts as its
 * whole non-negative part.
 */
export function denominationTotal(counts: Readonly<Record<string, unknown>>): number {
  return round2(
    CASH_DENOMINATIONS.reduce((sum, note) => {
      const pieces = Math.trunc(toNumber(counts[String(note)]));
      return sum + Math.max(0, pieces) * note;
    }, 0),
  );
}

/** Only the notes actually counted, as the API's `denominations` body. */
export function denominationPayload(counts: Readonly<Record<string, unknown>>): Record<string, number> {
  const payload: Record<string, number> = {};
  for (const note of CASH_DENOMINATIONS) {
    const pieces = Math.max(0, Math.trunc(toNumber(counts[String(note)])));
    if (pieces > 0) payload[String(note)] = pieces;
  }
  return payload;
}

/**
 * What the drawer should hold and how far the count is off - float plus cash
 * taken, less cash refunded and cash banked, as `computeCashClosure` does.
 * Shown before saving; the server works it out again and its answer stands.
 */
export function closureVariance(
  preview: { openingFloat: number; cashCollected: number; cashRefunded: number },
  cashBanked: number,
  countedCash: number,
): { expectedCash: number; varianceAmount: number } {
  const expectedCash = round2(
    toNumber(preview.openingFloat) +
      toNumber(preview.cashCollected) -
      toNumber(preview.cashRefunded) -
      toNumber(cashBanked),
  );
  return { expectedCash, varianceAmount: round2(toNumber(countedCash) - expectedCash) };
}

/**
 * Whether the closer must type the opening float: only when no closure exists
 * for the previous day. Otherwise the float is that closure's count, and the
 * server refuses (400) a different one.
 */
export function needsOpeningFloat(preview: {
  openingFloatIsAssumed?: boolean;
  openingFloatEntered?: boolean;
}): boolean {
  return Boolean(preview.openingFloatIsAssumed || preview.openingFloatEntered);
}

/**
 * The float the expected figure starts from: the typed one (blank or bad as
 * nothing) when there is no previous closure, the carried one otherwise.
 */
export function effectiveOpeningFloat(
  preview: { openingFloat: number; openingFloatIsAssumed?: boolean; openingFloatEntered?: boolean },
  entered: string,
): number {
  if (!needsOpeningFloat(preview)) return round2(toNumber(preview.openingFloat));
  return round2(Math.max(0, toNumber(entered)));
}

/** Past the clinic's tolerance, the server refuses a closure with no reason. */
export function varianceNeedsReason(varianceAmount: number, tolerance: number): boolean {
  return Math.abs(toNumber(varianceAmount)) > Math.max(0, toNumber(tolerance));
}

export function varianceLabel(varianceAmount: unknown): { label: string; tone: string } {
  const amount = round2(toNumber(varianceAmount));
  if (amount === 0) return { label: 'Balanced', tone: 'text-success-emphasis' };
  return amount < 0
    ? { label: 'Short', tone: 'text-danger-emphasis' }
    : { label: 'Over', tone: 'text-warning-emphasis' };
}

// ---------------------------------------------------------------------------
// Home delivery
// ---------------------------------------------------------------------------

export type DeliveryMove = Exclude<DeliveryStatus, 'Pending'>;

/**
 * The moves `updateDeliveryStatus` accepts from each status. Delivered and
 * Cancelled are final; Delivered needs a dispatch first (so the log has a
 * dispatch time); a failed parcel can go out again.
 */
export function nextDeliveryMoves(status: DeliveryStatus): DeliveryMove[] {
  switch (status) {
    case 'Pending':
      return ['Dispatched', 'Failed', 'Cancelled'];
    case 'Dispatched':
      return ['Delivered', 'Failed', 'Cancelled'];
    case 'Failed':
      return ['Dispatched', 'Cancelled'];
    default:
      return [];
  }
}

export function deliveryStatusTone(status: DeliveryStatus): string {
  switch (status) {
    case 'Pending':
      return 'bg-info/15 text-info-emphasis border-info/40';
    case 'Dispatched':
      return 'bg-warning/15 text-warning-emphasis border-warning/40';
    case 'Delivered':
      return 'bg-success/15 text-success-emphasis border-success/40';
    case 'Failed':
      return 'bg-danger/15 text-danger-emphasis border-danger/40';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

// ---------------------------------------------------------------------------
// Stock reservations
// ---------------------------------------------------------------------------

/** Held and Paid both keep stock off the shelf (`PHARMACY_RESERVATION_HOLDING_STATUSES`). */
export function isHolding(reservation: Pick<Reservation, 'status'>): boolean {
  return reservation.status === 'Held' || reservation.status === 'Paid';
}

/**
 * Which actions a hold offers, mirroring the service's refusals so a button
 * is not offered only to be turned down.
 */
export function reservationActions(
  reservation: Pick<Reservation, 'status' | 'paymentStatus' | 'totalAmount'>,
): { paymentLink: boolean; markPaid: boolean; collect: boolean; release: boolean } {
  const live = isHolding(reservation);
  const unpaid = reservation.paymentStatus !== 'paid';
  return {
    paymentLink: live && unpaid && toNumber(reservation.totalAmount) > 0,
    markPaid: live && unpaid,
    collect: live,
    release: live,
  };
}

/**
 * What the customer pays for a hold: goods plus a storefront order's delivery
 * charge. The same sum the payment link is raised for and the bill totals.
 */
export function reservationAmountDue(
  reservation: Pick<Reservation, 'totalAmount' | 'deliveryCharge'>,
): number {
  return round2(toNumber(reservation.totalAmount) + Math.max(0, toNumber(reservation.deliveryCharge)));
}

/** "5h left", "2d left", or "lapsed" - for a live hold's deadline. */
export function holdTimeLeft(expiresAt: string, now: Date = new Date()): string {
  const ms = Date.parse(expiresAt) - now.getTime();
  if (!Number.isFinite(ms)) return '—';
  if (ms <= 0) return 'lapsed';
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return `${Math.max(1, Math.floor(ms / 60_000))}m left`;
  if (hours < 48) return `${hours}h left`;
  return `${Math.floor(hours / 24)}d left`;
}

export function reservationStatusTone(status: Reservation['status']): string {
  switch (status) {
    case 'Held':
      return 'bg-info/15 text-info-emphasis border-info/40';
    case 'Paid':
      return 'bg-success/15 text-success-emphasis border-success/40';
    case 'Collected':
      return 'bg-primary/15 text-primary-emphasis border-primary/40';
    case 'Expired':
      return 'bg-danger/15 text-danger-emphasis border-danger/40';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

/** Holds that match a search over code, name, mobile and the medicines held. */
export function searchReservations(rows: readonly Reservation[], term: string): Reservation[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) =>
    [row.code, row.customerName, row.customerMobile, ...(row.items ?? []).map((item) => item.medicineName)]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle)),
  );
}

/** A new hold's lines: one per medicine, quantities merged, blanks dropped. */
export function reservationLines(
  lines: ReadonlyArray<{ medicineId: string; qty: unknown }>,
): Array<{ medicineId: string; qty: number }> {
  const merged = new Map<string, number>();
  for (const line of lines) {
    const qty = Math.trunc(toNumber(line.qty));
    if (!line.medicineId || qty < 1) continue;
    merged.set(line.medicineId, (merged.get(line.medicineId) ?? 0) + qty);
  }
  return [...merged].map(([medicineId, qty]) => ({ medicineId, qty }));
}

// ---------------------------------------------------------------------------
// Sorting the delivery log and the hold list
// ---------------------------------------------------------------------------

/** Missing values sort last whichever way the column runs. */
function compareOptional(a: number | null, b: number | null, direction: SortDirection): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return compareNumber(a, b, direction);
}

function timeOf(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** A stable sorted copy: equal rows keep the order the server sent. */
function stableSort<T>(rows: readonly T[], compare: (a: T, b: T) => number): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => compare(left.row, right.row) || left.index - right.index)
    .map(({ row }) => row);
}

export type DeliverySortColumn = 'scheduled' | 'code' | 'recipient' | 'cod' | 'status' | 'updated';

export const DELIVERY_SORT_DIRECTIONS: SortDirections<DeliverySortColumn> = {
  scheduled: 'ASC',
  code: 'DESC',
  recipient: 'ASC',
  cod: 'DESC',
  status: 'ASC',
  updated: 'DESC',
};

/** The order a rider's day runs in: waiting first, finished last. */
const DELIVERY_STATUS_ORDER: Record<DeliveryStatus, number> = {
  Pending: 0,
  Dispatched: 1,
  Failed: 2,
  Delivered: 3,
  Cancelled: 4,
};

export function sortDeliveries<
  T extends Pick<Delivery, 'scheduledFor' | 'code' | 'recipientName' | 'codAmount' | 'status' | 'updatedAt'>,
>(rows: readonly T[], sort: TableSort<DeliverySortColumn>): T[] {
  const { column, direction } = sort;
  return stableSort(rows, (a, b) => {
    switch (column) {
      case 'scheduled':
        return compareOptional(timeOf(a.scheduledFor), timeOf(b.scheduledFor), direction);
      case 'code':
        return compareText(a.code, b.code, direction);
      case 'recipient':
        return compareText(a.recipientName ?? '', b.recipientName ?? '', direction);
      case 'cod':
        return compareNumber(toNumber(a.codAmount), toNumber(b.codAmount), direction);
      case 'status':
        return compareNumber(DELIVERY_STATUS_ORDER[a.status] ?? 9, DELIVERY_STATUS_ORDER[b.status] ?? 9, direction);
      case 'updated':
        return compareOptional(timeOf(a.updatedAt), timeOf(b.updatedAt), direction);
    }
  });
}

export type ReservationSortColumn = 'created' | 'expires' | 'customer' | 'amount' | 'updated';

export const RESERVATION_SORT_DIRECTIONS: SortDirections<ReservationSortColumn> = {
  created: 'DESC',
  expires: 'ASC',
  customer: 'ASC',
  amount: 'DESC',
  updated: 'DESC',
};

export function sortReservations<
  T extends Pick<Reservation, 'createdAt' | 'expiresAt' | 'customerName' | 'totalAmount'> & {
    updatedAt?: string | null;
  },
>(rows: readonly T[], sort: TableSort<ReservationSortColumn>): T[] {
  const { column, direction } = sort;
  return stableSort(rows, (a, b) => {
    switch (column) {
      case 'created':
        return compareOptional(timeOf(a.createdAt), timeOf(b.createdAt), direction);
      case 'expires':
        return compareOptional(timeOf(a.expiresAt), timeOf(b.expiresAt), direction);
      case 'customer':
        return compareText(a.customerName ?? '', b.customerName ?? '', direction);
      case 'amount':
        return compareNumber(toNumber(a.totalAmount), toNumber(b.totalAmount), direction);
      case 'updated':
        return compareOptional(
          timeOf(a.updatedAt ?? a.createdAt),
          timeOf(b.updatedAt ?? b.createdAt),
          direction,
        );
    }
  });
}

/** Live holds, their value, those paid and waiting, and those lapsing within `withinHours`. */
export function holdSummary(
  rows: readonly Reservation[],
  now: Date = new Date(),
  withinHours = 24,
): { live: number; paidWaiting: number; value: number; lapsingSoon: number } {
  const limit = now.getTime() + withinHours * 3_600_000;
  return rows.filter(isHolding).reduce(
    (summary, row) => {
      const expires = Date.parse(row.expiresAt);
      return {
        live: summary.live + 1,
        paidWaiting: summary.paidWaiting + (row.status === 'Paid' ? 1 : 0),
        value: round2(summary.value + toNumber(row.totalAmount)),
        lapsingSoon: summary.lapsingSoon + (Number.isFinite(expires) && expires <= limit ? 1 : 0),
      };
    },
    { live: 0, paidWaiting: 0, value: 0, lapsingSoon: 0 },
  );
}
