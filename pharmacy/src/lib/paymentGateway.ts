/**
 * The Payment Gateway screen and the "Send payment link" action: types that
 * mirror the API, and the small pure decisions the screens make.
 *
 * Typed against `backend/src/modules-tenant/pharmacy/dto/payment-gateway.dto.ts`
 * and `pharmacy-gateway.controller.ts`. No JSX, so `node --test` can load it.
 *
 * Gates (what the API enforces, so a button is never shown to a role that
 * would be refused):
 *  - The screen reads status, links and events with `tenant:pharmacy.billing:payment`
 *    or `tenant:settings.payment-gateway:read`.
 *  - Reconcile records money: `tenant:pharmacy.billing:payment` only.
 *  - Sending a link for a bill's due: `tenant:pharmacy.dispensing:issue`,
 *    the same as collecting that due at the counter.
 */

import { toQueryString } from './http';

export const GATEWAY_READ_SLUGS = [
  'tenant:pharmacy.billing:payment',
  'tenant:settings.payment-gateway:read',
] as const;
export const GATEWAY_RECONCILE_SLUG = 'tenant:pharmacy.billing:payment';
export const SEND_LINK_SLUG = 'tenant:pharmacy.dispensing:issue';

export const PAYMENT_LINK_STATUSES = ['created', 'paid', 'expired', 'cancelled', 'superseded'] as const;
export type PaymentLinkStatus = (typeof PAYMENT_LINK_STATUSES)[number];

export const GATEWAY_EVENT_STATUSES = ['received', 'processed', 'ignored', 'failed'] as const;
export type GatewayEventStatus = (typeof GATEWAY_EVENT_STATUSES)[number];

/** `PharmacyGatewayStatusResponseDto` — booleans and a URL, never a secret. */
export interface GatewayStatus {
  provider: string;
  enabled: boolean;
  testMode: boolean;
  keysConfigured: boolean;
  /** The keys in effect are the platform's defaults, not the clinic's own. */
  usingPlatformDefaultKeys: boolean;
  webhookSecretConfigured: boolean;
  ready: boolean;
  currency: string;
  webhookUrl: string | null;
  webhookPath: string;
  webhookEvents: string[];
}

/** `PharmacyPaymentLinkResponseDto`. */
export interface PaymentLinkRow {
  id: string;
  subjectType: 'sale' | 'reservation';
  subjectId: string;
  subjectLabel: string | null;
  branchId: string | null;
  provider: string;
  providerLinkId: string;
  shortUrl: string | null;
  amount: number;
  currency: string;
  status: PaymentLinkStatus;
  testMode: boolean;
  amountPaid: number | null;
  paidAt: string | null;
  expiresAt: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** `PharmacyGatewayEventResponseDto` — ids arrive masked. */
export interface GatewayEventRow {
  id: string;
  provider: string;
  eventRef: string;
  eventType: string;
  entityRef: string | null;
  status: GatewayEventStatus;
  reason: string | null;
  attempts: number;
  receivedAt: string;
  processedAt: string | null;
}

export interface SalePaymentLinkResult {
  link: PaymentLinkRow;
  reused: boolean;
}

export type ReconcileOutcome =
  | 'recorded'
  | 'already_recorded'
  | 'still_open'
  | 'expired'
  | 'cancelled'
  | 'needs_review';

export interface ReconcileResult {
  link: PaymentLinkRow;
  outcome: ReconcileOutcome;
  message: string;
}

export interface GatewayAccess {
  canRead: boolean;
  canReconcile: boolean;
}

export function gatewayAccess(hasSlug: (slug: string) => boolean): GatewayAccess {
  return {
    canRead: GATEWAY_READ_SLUGS.some((slug) => hasSlug(slug)),
    canReconcile: hasSlug(GATEWAY_RECONCILE_SLUG),
  };
}

export interface ReadinessCheck {
  key: 'enabled' | 'keys' | 'webhookSecret';
  label: string;
  ok: boolean;
  hint: string;
}

/**
 * The three things that must be true before a link can be raised and its
 * payment recorded unattended, in the order somebody would fix them.
 */
export function readinessChecks(status: GatewayStatus): ReadinessCheck[] {
  return [
    {
      key: 'enabled',
      label: 'Razorpay switched on',
      ok: status.enabled,
      hint: 'Settings → Payment Gateway → enable Razorpay.',
    },
    {
      key: 'keys',
      label: 'API keys saved',
      ok: status.keysConfigured,
      hint: 'Paste the Key ID and Key Secret from the Razorpay dashboard into Settings → Payment Gateway.',
    },
    {
      key: 'webhookSecret',
      label: 'Webhook secret saved',
      ok: status.webhookSecretConfigured,
      hint: 'Without it, links still work but payments are only recorded when someone presses Reconcile.',
    },
  ];
}

/**
 * The warning shown while links are raised on the platform's default Razorpay
 * keys: the money reaches the platform's account, not the clinic's.
 */
export function platformKeysWarning(status: GatewayStatus): string | null {
  return status.usingPlatformDefaultKeys
    ? "Payments go to the platform's default Razorpay account until you enter your own keys in Settings → Payment Gateway."
    : null;
}

const LINK_STATUS_LABELS: Record<PaymentLinkStatus, string> = {
  created: 'Awaiting payment',
  paid: 'Paid',
  expired: 'Expired',
  cancelled: 'Cancelled',
  superseded: 'Replaced',
};

export function linkStatusLabel(status: string): string {
  return LINK_STATUS_LABELS[status as PaymentLinkStatus] ?? status;
}

export function linkStatusTone(status: string): string {
  switch (status) {
    case 'paid':
      return 'border-success/40 bg-success/10 text-success-emphasis';
    case 'created':
      return 'border-warning/40 bg-warning/10 text-warning-emphasis';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function eventStatusTone(status: string): string {
  switch (status) {
    case 'processed':
      return 'border-success/40 bg-success/10 text-success-emphasis';
    case 'failed':
      return 'border-danger/40 bg-danger/10 text-danger-emphasis';
    case 'received':
      return 'border-info/40 bg-info/10 text-info';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

/** The backend's reason codes, in words. Unknown codes are shown as they are. */
const REASON_LABELS: Record<string, string> = {
  recorded: 'Recorded against the bill',
  recorded_with_excess_review: 'Recorded; paid more than was owed — check for a refund',
  reservation_paid: 'Reservation marked paid',
  already_paid: 'Already recorded',
  amount_mismatch: 'Amount did not match the link — needs review',
  unknown_link: 'Not a link this pharmacy raised',
  notes_do_not_match_link: 'Link details did not match — needs review',
  nothing_due_review_refund: 'Bill was already settled — check for a refund',
  reservation_closed_review_refund: 'Hold was already released — check for a refund',
  sale_missing: 'Bill not found — needs review',
  link_expired: 'Link expired',
  link_cancelled: 'Link cancelled',
  link_not_open: 'Link was already closed',
  event_not_handled: 'Event type not used',
  no_link_in_event: 'Event had no link',
  processing_error: 'Failed — Razorpay will retry',
  rejected: 'Failed — Razorpay will retry',
};

export function gatewayReasonLabel(reason: string | null | undefined): string {
  if (!reason) return '—';
  return REASON_LABELS[reason] ?? reason;
}

/** A reason that means a person should look, not just the system. */
export function needsReview(reason: string | null | undefined): boolean {
  return Boolean(reason && /review|mismatch|missing/.test(reason));
}

/** Reconcile is offered for links that could still turn out to be paid. */
export function canReconcileLink(link: Pick<PaymentLinkRow, 'status'>): boolean {
  return link.status === 'created' || link.status === 'expired' || link.status === 'superseded';
}

/** "Send payment link" is offered on an invoice that still owes money. */
export function canSendPaymentLink(sale: { dueAmount?: number | string | null; kind?: string | null }): boolean {
  const due = Number(sale.dueAmount ?? 0);
  return (sale.kind ?? 'Sale') === 'Sale' && Number.isFinite(due) && due > 0.005;
}

export interface PaymentLinkFilters {
  status: PaymentLinkStatus | '';
  subjectType: 'sale' | 'reservation' | '';
  search: string;
}

export function buildLinksQuery(
  filters: PaymentLinkFilters,
  page: number,
  limit: number,
  sortBy = 'createdAt:DESC',
): string {
  return toQueryString({
    status: filters.status || undefined,
    subjectType: filters.subjectType || undefined,
    search: filters.search.trim() || undefined,
    page,
    limit: Math.min(Math.max(limit, 1), 100),
    sortBy,
  });
}

export function buildEventsQuery(status: GatewayEventStatus | '', page: number, limit: number): string {
  return toQueryString({
    status: status || undefined,
    page,
    limit: Math.min(Math.max(limit, 1), 100),
    sortBy: 'receivedAt:DESC',
  });
}

/** A WhatsApp share of a payment link, with the amount and the bill number. */
export function paymentLinkMessage(link: Pick<PaymentLinkRow, 'shortUrl' | 'amount' | 'subjectLabel'>): string {
  const amount = `₹${Number(link.amount ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const bill = link.subjectLabel ? ` for bill ${link.subjectLabel}` : '';
  return `Please pay ${amount}${bill} using this secure link: ${link.shortUrl ?? ''}`.trim();
}
