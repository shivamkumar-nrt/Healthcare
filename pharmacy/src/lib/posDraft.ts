/**
 * The bill on the counter, kept across a page reload.
 *
 * A reload (F5 in the browser menu, a crash, a deploy) used to throw away the
 * cart the counter was building with a customer waiting. It is kept in the
 * tab's sessionStorage: it survives a reload, dies with the tab, and never
 * reaches another tab or another device. A hard reload (Ctrl+Shift+R,
 * Ctrl+F5) is the way to start clean: the proxy sees the browser's
 * `Cache-Control: no-cache` on that load and leaves a cookie that tells the
 * counter to drop the saved bill.
 *
 * The discount approver's PIN is never saved; an approval is asked for again.
 */

import type { FefoOverrideReason, PosSale } from './pharmacyApi';
import type { PaymentMode } from './tender';
import type { BilledItem, CustomerInfo } from './posTypes';

export const POS_DRAFT_STORAGE_KEY = 'kv-pos-draft';
/** Set by the proxy on a hard reload of the counter; read once and cleared. */
export const POS_FRESH_COOKIE = 'kv-pos-fresh';

const VERSION = 1;

export interface PosDraft {
  items: BilledItem[];
  customer: CustomerInfo;
  isPatientPicked: boolean;
  fefoReasons: Record<string, FefoOverrideReason>;
  substitutedFor: Record<string, string>;
  remark: string;
  /** Left out by saves from before the bill discount. */
  billDiscount?: number;
  paymentMode: PaymentMode;
  linkedRx: { prescriptionId?: string; consultationId?: string } | null;
  rxAlerts: {
    allergies: string[];
    pregnancyStatus: string | null;
    flagsByMedicine: Record<string, string[]>;
  } | null;
  editing: PosSale | null;
}

/** Whose bill it is: a draft never opens for another user or at another counter. */
export interface DraftOwner {
  userId: string;
  pharmacyId: string | null;
}

interface StoredDraft extends DraftOwner {
  version: number;
  draft: PosDraft;
}

/** Nothing worth keeping: an empty cart with no customer typed. */
export function isEmptyDraft(draft: PosDraft): boolean {
  const { customer } = draft;
  return (
    draft.items.length === 0 &&
    !draft.editing &&
    !draft.remark.trim() &&
    !draft.billDiscount &&
    !customer.patientId &&
    !customer.name.trim() &&
    !customer.phone.trim() &&
    !customer.doctorName.trim()
  );
}

/** The stored text for a draft, or null when it should be removed instead. */
export function serializeDraft(draft: PosDraft, owner: DraftOwner): string | null {
  if (isEmptyDraft(draft)) return null;
  const stored: StoredDraft = { version: VERSION, ...owner, draft };
  return JSON.stringify(stored);
}

/** The saved draft, if it is this owner's and readable; anything else is ignored. */
export function parseDraft(text: string | null, owner: DraftOwner): PosDraft | null {
  if (!text) return null;
  try {
    const stored = JSON.parse(text) as Partial<StoredDraft>;
    if (stored.version !== VERSION) return null;
    if (stored.userId !== owner.userId || (stored.pharmacyId ?? null) !== owner.pharmacyId) return null;
    const draft = stored.draft;
    if (!draft || !Array.isArray(draft.items) || !draft.customer) return null;
    return draft;
  } catch {
    return null;
  }
}

/** Whether a page request is the browser's hard reload (it asks to bypass every cache). */
export function isHardReload(headers: { get(name: string): string | null }): boolean {
  if (headers.get('sec-fetch-dest') !== 'document') return false;
  const cacheControl = headers.get('cache-control') ?? '';
  const pragma = headers.get('pragma') ?? '';
  return /no-cache/i.test(cacheControl) || /no-cache/i.test(pragma);
}

/**
 * Whether a key press is the browser's hard reload: Ctrl+Shift+R, Ctrl+F5 or
 * Shift+F5 (Cmd on a Mac). Caught on the page as well as by the proxy, so the
 * saved bill is gone before the reload even if the request headers say
 * nothing.
 */
export function isHardReloadKey(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): boolean {
  if (event.altKey) return false;
  const modifier = Boolean(event.ctrlKey || event.metaKey);
  if (modifier && event.shiftKey && event.key.toLowerCase() === 'r') return true;
  return event.key === 'F5' && (modifier || Boolean(event.shiftKey));
}

/** Whether the hard-reload cookie is in a `document.cookie` string. */
export function hasFreshCookie(cookieHeader: string): boolean {
  return cookieHeader.split(';').some((part) => part.trim().startsWith(`${POS_FRESH_COOKIE}=`));
}
