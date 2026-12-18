/**
 * The rules behind the Shipping screen, kept free of React so `node --test`
 * can load them: which move a shipment may take next, which delivery may be
 * handed to a courier, what a courier's tracking template must look like,
 * and how a shipment status reads.
 *
 * The server is the authority for every one of these (backend
 * pharmacy.shipping.ts); these mirror it so the screen offers only the moves
 * the server will accept and explains a refusal before the round trip.
 */

import type { Courier, Shipment, ShipmentMove, ShipmentStatus, ShipmentNotification } from './api/shippingApi';

/** `SHIPMENT_TRANSITIONS` in backend pharmacy.shipping.ts. */
export const SHIPMENT_TRANSITIONS: Readonly<Record<ShipmentStatus, readonly ShipmentMove[]>> = {
  booked: ['in_transit', 'out_for_delivery', 'delivered', 'rto', 'lost'],
  in_transit: ['out_for_delivery', 'delivered', 'rto', 'lost'],
  out_for_delivery: ['in_transit', 'delivered', 'rto', 'lost'],
  delivered: [],
  rto: [],
  lost: [],
};

export const ACTIVE_SHIPMENT_STATUSES: readonly ShipmentStatus[] = ['booked', 'in_transit', 'out_for_delivery'];

export const SHIPMENT_STATUS_LABEL: Readonly<Record<ShipmentStatus, string>> = {
  booked: 'Booked',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  rto: 'Returned (RTO)',
  lost: 'Lost',
};

/** The label on the button that makes each move. */
export const SHIPMENT_MOVE_LABEL: Readonly<Record<ShipmentMove, string>> = {
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  rto: 'Mark RTO',
  lost: 'Lost',
};

export function nextShipmentMoves(status: ShipmentStatus | null | undefined): readonly ShipmentMove[] {
  if (!status) return [];
  return SHIPMENT_TRANSITIONS[status] ?? [];
}

/** RTO and lost need a note, as they do on the server. */
export function moveNeedsNote(move: ShipmentMove): boolean {
  return move === 'rto' || move === 'lost';
}

export function isActiveShipment(status: ShipmentStatus | null | undefined): boolean {
  return Boolean(status && ACTIVE_SHIPMENT_STATUSES.includes(status));
}

/** Chip classes per shipment status, from the theme's own tones. */
export function shipmentStatusTone(status: ShipmentStatus | null | undefined): string {
  switch (status) {
    case 'booked':
      return 'bg-info/15 text-info-emphasis border-info/40';
    case 'in_transit':
    case 'out_for_delivery':
      return 'bg-warning/15 text-warning-emphasis border-warning/40';
    case 'delivered':
      return 'bg-success/15 text-success-emphasis border-success/40';
    case 'rto':
    case 'lost':
      return 'bg-danger/15 text-danger-emphasis border-danger/40';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

/**
 * Past its expected day and still with the courier. `today` is YYYY-MM-DD; a
 * parcel expected today is not late yet. The server sends `overdue` too; this
 * is for rows the screen has just changed.
 */
export function isOverdue(row: Pick<Shipment, 'expectedBy' | 'shipmentStatus'>, today: string): boolean {
  if (!row.expectedBy || !isActiveShipment(row.shipmentStatus)) return false;
  return row.expectedBy.slice(0, 10) < today;
}

/** The delivery-log fields that decide whether a courier can take the parcel. */
export interface ShippableDelivery {
  status: string;
  mode?: 'rider' | 'courier' | null;
  shipmentStatus?: ShipmentStatus | null;
}

/**
 * Whether "Ship by courier" belongs on this delivery row: waiting, or back
 * after a failed attempt (`SHIPPABLE_DELIVERY_STATUSES`). Whether the bill's
 * items may go by courier is only known to the server, which says why not.
 */
export function canShipByCourier(delivery: ShippableDelivery): boolean {
  return delivery.status === 'Pending' || delivery.status === 'Failed';
}

/** A courier holds it: the rider moves on the delivery log would be refused. */
export function isCourierHeld(delivery: ShippableDelivery): boolean {
  return delivery.mode === 'courier' && isActiveShipment(delivery.shipmentStatus ?? null);
}

// ---------------------------------------------------------------------------
// Courier master
// ---------------------------------------------------------------------------

const PROBE = 'AWBPROBE0123456789';

/**
 * `validateTrackingUrlTemplate` in backend pharmacy.shipping.ts: https only,
 * `{awb}` present and in the path or query, no other placeholders, no
 * credentials. Returns the problem, or null.
 */
export function trackingTemplateProblem(template: string): string | null {
  const value = template.trim();
  if (!value) return 'Enter the tracking URL template.';
  if (value.length > 500) return 'The tracking URL template is too long (500 characters at most).';
  if (!value.includes('{awb}')) return 'Put {awb} where the AWB number goes, e.g. https://courier.example/track?awb={awb}.';
  const others = (value.match(/\{[^}]*\}/g) ?? []).filter((token) => token !== '{awb}');
  if (others.length) return `Only {awb} can be filled in; remove ${[...new Set(others)].join(', ')}.`;
  let parsed: URL;
  try {
    parsed = new URL(value.split('{awb}').join(PROBE));
  } catch {
    return 'The tracking URL template is not a valid web address.';
  }
  if (parsed.protocol !== 'https:') return 'The tracking URL must start with https://.';
  if (parsed.username || parsed.password) return 'The tracking URL must not contain a user name or password.';
  if (!parsed.hostname.includes('.')) return 'The tracking URL needs a full site name, e.g. www.courier.com.';
  if (parsed.hostname.toUpperCase().includes(PROBE)) return '{awb} cannot be part of the site name; put it in the path or after ?.';
  return null;
}

/** What a template turns an AWB into - the preview under the field. */
export function previewTrackingUrl(template: string, awb: string): string | null {
  if (trackingTemplateProblem(template) || !awb.trim()) return null;
  return template.trim().split('{awb}').join(encodeURIComponent(awb.trim()));
}

export interface CourierFormValues {
  name: string;
  code: string;
  trackingUrlTemplate: string;
  contactPhone: string;
  supportsCod: boolean;
  active: boolean;
  notes: string;
}

export const EMPTY_COURIER_FORM: CourierFormValues = {
  name: '',
  code: '',
  trackingUrlTemplate: '',
  contactPhone: '',
  supportsCod: false,
  active: true,
  notes: '',
};

export function courierFormValues(courier: Courier | null): CourierFormValues {
  if (!courier) return { ...EMPTY_COURIER_FORM };
  return {
    name: courier.name,
    code: courier.code,
    trackingUrlTemplate: courier.trackingUrlTemplate,
    contactPhone: courier.contactPhone ?? '',
    supportsCod: courier.supportsCod,
    active: courier.active,
    notes: courier.notes ?? '',
  };
}

/** Field → problem, empty when the form can be saved. */
export function courierFormErrors(values: CourierFormValues): Partial<Record<keyof CourierFormValues, string>> {
  const errors: Partial<Record<keyof CourierFormValues, string>> = {};
  if (values.name.trim().length < 2) errors.name = 'Enter the courier’s name.';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(values.code.trim())) {
    errors.code = 'Letters, digits, - or _ (up to 40).';
  }
  const template = trackingTemplateProblem(values.trackingUrlTemplate);
  if (template) errors.trackingUrlTemplate = template;
  if (values.contactPhone.trim().length > 20) errors.contactPhone = 'At most 20 characters.';
  return errors;
}

// ---------------------------------------------------------------------------
// Shipping a parcel
// ---------------------------------------------------------------------------

/** `AWB_PATTERN` in backend pharmacy.shipping.ts. */
export const AWB_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-_/.]{2,59}$/;

export function awbProblem(awb: string): string | null {
  const value = awb.trim().replace(/\s+/g, '');
  if (!value) return 'Enter the AWB from the courier’s label.';
  if (!AWB_PATTERN.test(value)) return '3 to 60 letters or digits (- _ / . allowed).';
  return null;
}

/**
 * Cash on delivery needs a courier that collects it - the same check the
 * server makes, said before the round trip.
 */
export function codProblem(codAmount: number, courier: Pick<Courier, 'name' | 'supportsCod'> | null): string | null {
  if (!courier || codAmount <= 0 || courier.supportsCod) return null;
  return `${courier.name} does not collect cash on delivery, and this parcel has cash to collect.`;
}

const NOTICE_REASON: Readonly<Record<string, string>> = {
  walk_in: 'a walk-in customer is not messaged automatically',
  no_consent: 'the patient has not agreed to WhatsApp',
  missing_recipient: 'no mobile or email on file',
  not_notified_status: 'this step is not one patients are told about',
  messaging_unavailable: 'messaging is not set up',
  patient_not_found: 'the patient record could not be read',
  channel_disabled: 'the shipment message is switched off in notification settings',
  notification_settings_missing: 'notification settings have never been saved',
};

/** One line for the toast after a ship or a move: did the patient hear? */
export function describeNotice(notice: ShipmentNotification | null | undefined): string {
  if (!notice) return '';
  if (notice.status === 'SENT') return `Patient told by ${notice.channel === 'whatsapp' ? 'WhatsApp' : 'email'}.`;
  if (notice.status === 'NOT_SENT' && notice.reason === 'not_notified_status') return '';
  const why = (notice.reason && NOTICE_REASON[notice.reason]) || 'the message could not be sent';
  return `Patient not messaged: ${why}.`;
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export type ShipmentFilter = 'all' | 'active' | 'overdue' | ShipmentStatus;

export const SHIPMENT_FILTERS: ReadonlyArray<{ value: ShipmentFilter; label: string }> = [
  { value: 'active', label: 'With courier' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'booked', label: 'Booked' },
  { value: 'in_transit', label: 'In transit' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'rto', label: 'Returned (RTO)' },
  { value: 'lost', label: 'Lost' },
  { value: 'all', label: 'All' },
];

/** What a filter asks the server for. */
export function shipmentQueryFor(filter: ShipmentFilter): {
  shipmentStatus?: ShipmentStatus;
  overdue?: boolean;
  active?: boolean;
} {
  if (filter === 'overdue') return { overdue: true };
  if (filter === 'active') return { active: true };
  if (filter === 'all') return {};
  return { shipmentStatus: filter };
}
