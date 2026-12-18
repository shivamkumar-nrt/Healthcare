/**
 * Communications - WhatsApp, SMS, email and in-app notifications.
 *
 * The menu links here as `/communications?channel=<key>`. One page, one tab
 * per channel. The three messaging tabs show the channel's state, the
 * pharmacy's message log for it and the wording it sends; the notifications
 * tab is the signed-in user's own in-app inbox.
 *
 * What each tab may ask for, from the routes' `@RequirePermission`:
 *  - `GET pharmacy/communications/log|summary` - dispensing:issue
 *    (pharmacy-communications.controller.ts)
 *  - `GET pharmacy/communications/channels` - settings.notifications:read OR
 *    dispensing:issue (same file)
 *  - `GET|PUT pharmacy/message-templates` - dispensing:issue
 *    (pharmacy.controller.ts)
 *  - `POST settings/notifications/test` - settings.notifications:update
 *    (notification-settings.controller.ts)
 *  - `GET notifications`, `PATCH :id/read`, `PATCH read-all`, `DELETE :id` -
 *    notification:read / :update / :delete (notifications.controller.ts)
 *
 * No JSX, so `node --test` can load it.
 */

import { toQueryString } from './http';

export const COMM_CHANNELS = ['whatsapp', 'sms', 'email', 'notifications'] as const;
export type CommChannel = (typeof COMM_CHANNELS)[number];

export const COMM_CHANNEL_LABELS: Record<CommChannel, string> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
  notifications: 'Notifications',
};

/** The tab in the URL, or WhatsApp for anything unknown. */
export function parseCommChannel(value: string | null | undefined): CommChannel {
  const normalised = String(value ?? '').trim().toLowerCase();
  return (COMM_CHANNELS as readonly string[]).includes(normalised)
    ? (normalised as CommChannel)
    : 'whatsapp';
}

/** A messaging tab - one with a log, templates and a provider behind it. */
export type MessagingChannel = Exclude<CommChannel, 'notifications'>;

export function isMessagingChannel(channel: CommChannel): channel is MessagingChannel {
  return channel !== 'notifications';
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export const COMM_SLUGS = {
  dispensing: 'tenant:pharmacy.dispensing:issue',
  settingsRead: 'tenant:settings.notifications:read',
  settingsUpdate: 'tenant:settings.notifications:update',
  notificationRead: 'tenant:notification:read',
  notificationUpdate: 'tenant:notification:update',
  notificationDelete: 'tenant:notification:delete',
} as const;

export interface CommAccess {
  canReadLog: boolean;
  canReadChannels: boolean;
  canEditTemplates: boolean;
  canSendTest: boolean;
  canReadNotifications: boolean;
  canMarkNotifications: boolean;
  canDeleteNotifications: boolean;
}

export function commAccess(hasSlug: (slug: string) => boolean): CommAccess {
  return {
    canReadLog: hasSlug(COMM_SLUGS.dispensing),
    canReadChannels: hasSlug(COMM_SLUGS.dispensing) || hasSlug(COMM_SLUGS.settingsRead),
    canEditTemplates: hasSlug(COMM_SLUGS.dispensing),
    canSendTest: hasSlug(COMM_SLUGS.settingsUpdate),
    canReadNotifications: hasSlug(COMM_SLUGS.notificationRead),
    canMarkNotifications: hasSlug(COMM_SLUGS.notificationUpdate),
    canDeleteNotifications: hasSlug(COMM_SLUGS.notificationDelete),
  };
}

/** Whether a tab has anything this role may see. */
export function canOpenCommTab(channel: CommChannel, access: CommAccess): boolean {
  if (channel === 'notifications') return access.canReadNotifications;
  return access.canReadLog || access.canReadChannels;
}

/** Every slug that opens at least one tab, for the "an admin can allow it" line. */
export const COMM_ANY_OF_SLUGS: readonly string[] = [
  COMM_SLUGS.dispensing,
  COMM_SLUGS.settingsRead,
  COMM_SLUGS.notificationRead,
];

// ---------------------------------------------------------------------------
// API shapes (pharmacy-communications.controller.ts, dto/communications.dto.ts)
// ---------------------------------------------------------------------------

export type MessageStatus = 'SENT' | 'SKIPPED' | 'FAILED';
export const MESSAGE_STATUSES: readonly MessageStatus[] = ['SENT', 'SKIPPED', 'FAILED'];

export interface MessageLogRow {
  id: string;
  createdAt: string;
  eventId: string;
  templateKey: string;
  channel: string;
  status: MessageStatus;
  reason: string | null;
  recipientMasked: string | null;
  entityType: string;
  entityId: string | null;
  triggeredBy: 'user' | 'scheduler';
  branchId: string | null;
  staffUserId: string | null;
}

export interface MessageChannelCount {
  channel: string;
  sent: number;
  skipped: number;
  failed: number;
  total: number;
}

export interface MessageSummary {
  dateFrom: string;
  dateTo: string;
  total: number;
  sent: number;
  skipped: number;
  failed: number;
  byChannel: MessageChannelCount[];
}

export interface ChannelEventState {
  eventId: string;
  on: boolean;
}

export interface ChannelState {
  channel: 'whatsapp' | 'sms' | 'email' | 'in_app';
  enabled: boolean;
  configured: boolean;
  provider: string | null;
  pharmacySends: boolean;
  events: ChannelEventState[];
}

export interface ChannelStatus {
  settingsSaved: boolean;
  channels: ChannelState[];
}

/** The status entry behind a tab: the notifications tab is `in_app`. */
export function channelStateFor(
  status: ChannelStatus | null,
  channel: CommChannel,
): ChannelState | null {
  const key = channel === 'notifications' ? 'in_app' : channel;
  return status?.channels.find((row) => row.channel === key) ?? null;
}

export interface MessageLogFilters {
  status: MessageStatus | '';
  eventId: string;
  dateFrom: string;
  dateTo: string;
}

/**
 * The log query. Filters are plain query fields the API's DTO declares - not
 * nestjs-paginate `filter.*` keys, which that route refuses.
 */
export function buildMessageLogQuery(
  channel: MessagingChannel,
  filters: MessageLogFilters,
  page: number,
  limit: number,
): string {
  return toQueryString({
    channel,
    status: filters.status || undefined,
    eventId: filters.eventId || undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    page,
    limit: Math.min(Math.max(limit, 1), 100),
    sortBy: 'createdAt:DESC',
  });
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const PHARMACY_EVENT_LABELS: Readonly<Record<string, string>> = {
  pharmacy_invoice_sent: 'Invoice',
  pharmacy_refill_reminder: 'Refill reminder',
  pharmacy_course_review: 'Course review',
  pharmacy_order_ready: 'Order ready',
  pharmacy_batch_recall: 'Batch recall',
  pharmacy_owner_digest: 'Day-end digest',
  pharmacy_low_stock: 'Stock watch',
  pharmacy_out_of_stock: 'Out of stock',
  pharmacy_near_expiry: 'Near-expiry digest',
  pharmacy_expired: 'Expired stock',
  pharmacy_shipment_update: 'Shipment update',
  pharmacy_rfq_sent: 'Request for quotation',
};

export function eventLabel(eventId: string): string {
  return (
    PHARMACY_EVENT_LABELS[eventId] ??
    eventId.replace(/^pharmacy_/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
  );
}

/** The events the message log records, for its event filter. */
export const LOG_EVENT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  'pharmacy_invoice_sent',
  'pharmacy_refill_reminder',
  'pharmacy_course_review',
  'pharmacy_order_ready',
  'pharmacy_batch_recall',
  'pharmacy_shipment_update',
  'pharmacy_rfq_sent',
].map((value) => ({ value, label: eventLabel(value) }));

const REASON_LABELS: Readonly<Record<string, string>> = {
  notification_settings_missing: 'Notification settings never saved',
  messaging_not_configured: 'Messaging is not set up on this deployment',
  channel_disabled: 'Channel or event switched off',
  missing_email_recipient: 'No email address',
  missing_phone_recipient: 'No mobile number',
  missing_push_recipient: 'No device registered',
  whatsapp_not_configured: 'WhatsApp not set up',
  sms_not_configured: 'SMS not set up',
  email_not_configured: 'Email not set up',
  webhook_not_configured: 'Webhook not set up',
  push_not_configured: 'Push not set up',
  provider_rejected: 'Provider rejected it',
  provider_error: 'Provider error',
  dispatch_error: 'Could not be sent',
};

export function reasonLabel(reason: string | null | undefined): string {
  if (!reason) return '';
  return REASON_LABELS[reason] ?? reason.replace(/_/g, ' ');
}

export const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  meta: 'Meta WhatsApp Cloud API',
  twilio: 'Twilio',
  msg91: 'MSG91',
  textlocal: 'Textlocal',
  smtp: 'SMTP',
  klinivate: 'Klinivate in-app',
  other: 'Other provider',
};

export function providerLabel(provider: string | null | undefined): string {
  if (!provider) return '—';
  return PROVIDER_LABELS[provider] ?? provider;
}

export type ChannelTone = 'success' | 'warning' | 'danger' | 'muted';

/**
 * One line that says whether the channel can carry a pharmacy message, and
 * what is in the way if not - most to least fundamental, so the admin fixes
 * the first thing first.
 */
export function channelHeadline(
  status: ChannelStatus | null,
  channel: CommChannel,
): { tone: ChannelTone; text: string } {
  const label = COMM_CHANNEL_LABELS[channel];
  if (!status) return { tone: 'muted', text: `${label} status could not be read.` };
  if (!status.settingsSaved) {
    return {
      tone: 'danger',
      text: 'Notification settings have never been saved for this clinic, so no message is sent on any channel.',
    };
  }
  const state = channelStateFor(status, channel);
  if (!state) return { tone: 'muted', text: `${label} is not a channel this clinic reports on.` };
  if (!state.enabled) return { tone: 'danger', text: `${label} is switched off for the whole clinic.` };
  if (!state.configured) {
    return { tone: 'warning', text: `${label} is switched on but not set up, so every send is skipped.` };
  }
  if (!state.pharmacySends) {
    return {
      tone: 'muted',
      text: `${label} is set up, but pharmacy messages do not use it - they go by WhatsApp and email.`,
    };
  }
  const on = state.events.filter((event) => event.on).length;
  if (on === 0) {
    return { tone: 'warning', text: `${label} is ready, but no pharmacy event is switched on for it.` };
  }
  return { tone: 'success', text: `${label} is ready - on for ${on} pharmacy event${on === 1 ? '' : 's'}.` };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/** The row `GET pharmacy/message-templates` returns. */
export interface MessageTemplateRow {
  templateKey: string;
  language: string;
  label?: string;
  title: string;
  body: string;
  isCustom?: boolean;
  isActive?: boolean;
  placeholders?: readonly string[];
}

/** Which notification event each editable wording is sent under. */
export const TEMPLATE_EVENTS: Readonly<Record<string, string>> = {
  invoice: 'pharmacy_invoice_sent',
  refill_reminder: 'pharmacy_refill_reminder',
  batch_recall: 'pharmacy_batch_recall',
  course_review: 'pharmacy_course_review',
  shipment_update: 'pharmacy_shipment_update',
};

/**
 * The channels a pharmacy wording is actually sent on. Patient messages are
 * planned by `planInvoiceDispatch`, which only offers WhatsApp and email.
 */
const TEMPLATE_CHANNELS: readonly CommChannel[] = ['whatsapp', 'email'];

export interface ChannelTemplate extends MessageTemplateRow {
  eventId: string;
  /** Whether the event is on for this channel; null when status is unknown. */
  eventOn: boolean | null;
}

/** The wordings this tab's channel carries, with whether each is switched on. */
export function templatesForChannel(
  templates: readonly MessageTemplateRow[],
  channel: CommChannel,
  status: ChannelStatus | null,
): ChannelTemplate[] {
  if (!TEMPLATE_CHANNELS.includes(channel)) return [];
  const state = channelStateFor(status, channel);
  return templates
    .filter((template) => TEMPLATE_EVENTS[template.templateKey])
    .map((template) => {
      const eventId = TEMPLATE_EVENTS[template.templateKey];
      const event = state?.events.find((row) => row.eventId === eventId);
      return { ...template, eventId, eventOn: event ? event.on : null };
    });
}

/** `GET pharmacy/message-templates` has answered both as an array and wrapped. */
export function templateRows(data: unknown): MessageTemplateRow[] {
  if (Array.isArray(data)) return data as MessageTemplateRow[];
  const wrapped = (data as { templates?: unknown } | null)?.templates;
  return Array.isArray(wrapped) ? (wrapped as MessageTemplateRow[]) : [];
}

// ---------------------------------------------------------------------------
// Test send
// ---------------------------------------------------------------------------

const PHONE_PATTERN = /^\+?[0-9][0-9 -]{7,18}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * What is wrong with a test recipient, or null. Blank is allowed: the API
 * then sends to the clinic's own sender address or number.
 */
export function testRecipientError(channel: MessagingChannel, recipient: string): string | null {
  const value = recipient.trim();
  if (!value) return null;
  if (value.length > 320) return 'That is too long.';
  if (channel === 'email') return EMAIL_PATTERN.test(value) ? null : 'Enter an email address.';
  return PHONE_PATTERN.test(value) ? null : 'Enter a mobile number with country code, e.g. +91 98765 43210.';
}

// ---------------------------------------------------------------------------
// In-app notifications
// ---------------------------------------------------------------------------

/** The row `GET notifications` returns (NotificationResponseDto). */
export interface NotificationRow {
  id: string;
  title: string;
  message: string;
  type: string;
  entityType: string | null;
  entityId: string | null;
  actionLabel: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

/**
 * Whether a notification is about the pharmacy.
 *
 * `GET notifications` filters only on type and read state, so this is
 * decided here from what each row says about itself.
 */
export function isPharmacyNotification(row: Pick<NotificationRow, 'entityType' | 'actionUrl'>): boolean {
  const entityType = String(row.entityType ?? '').toLowerCase();
  const actionUrl = String(row.actionUrl ?? '').toLowerCase();
  return entityType.startsWith('pharmacy') || actionUrl.startsWith('/pharmacy');
}

export type NotificationScope = 'pharmacy' | 'all';
export type NotificationReadFilter = 'all' | 'unread';

/**
 * The notifications page query. `filter.readAt=$null` is nestjs-paginate's
 * "unread", as the route's pagination config allows.
 */
export function buildNotificationsQuery(read: NotificationReadFilter, page: number, limit: number): string {
  return toQueryString({
    page,
    limit: Math.min(Math.max(limit, 1), 100),
    sortBy: 'createdAt:DESC',
    'filter.readAt': read === 'unread' ? '$null' : undefined,
  });
}

/**
 * Said on `window` when notifications are read or deleted anywhere in the
 * app, so the bell's unread count follows at once instead of on its next
 * minute's refresh.
 */
export const NOTIFICATIONS_CHANGED_EVENT = 'pharmacy:notifications-changed';

export function announceNotificationsChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
}

/**
 * The tray's rows with one notification read, and whether it was unread.
 *
 * Worked out from the rows in hand rather than inside a state updater: React
 * runs an updater later, so a flag set inside one was still false when the
 * badge was decremented and the count stayed put after a read (QA Pharmacy #8).
 */
export function markNotificationRead<T extends Pick<NotificationRow, 'id' | 'isRead' | 'readAt'>>(
  rows: readonly T[] | null,
  id: string,
  readAt: string = new Date().toISOString(),
): { rows: T[]; wasUnread: boolean } {
  const list = rows ?? [];
  const wasUnread = list.some((row) => row.id === id && !row.isRead);
  if (!wasUnread) return { rows: [...list], wasUnread };
  return {
    rows: list.map((row) => (row.id === id ? { ...row, isRead: true, readAt } : row)),
    wasUnread,
  };
}
