import { GST_STATES } from './invoiceLayout';

/**
 * What the settings screen decides without React: the invoice number a
 * prefix produces, which cap and PIN thresholds make sense together, and
 * what a billing identity needs before it can go on a tax invoice.
 */

/** April to March, as the server numbers invoices: 2026-27. */
export function financialYearOf(isoDate: string): string {
  const [year, month] = isoDate.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The first invoice number a prefix gives this year: PSL/2026-27/000001. */
export function invoiceNumberPreview(prefix: string, isoDate: string): string {
  const clean = prefix.trim().toUpperCase() || 'INV';
  return `${clean}/${financialYearOf(isoDate)}/000001`;
}

/** Return windows offered as one tap; anything else can still be typed. */
export const RETURN_WINDOW_CHOICES = [7, 15, 30, 60] as const;

export interface CapDraft {
  max: string;
  pinAbove: string;
}

/**
 * What is wrong with one role's cap, if anything. Blank "PIN above" means no
 * PIN is ever asked below the cap; a threshold above the cap would never be
 * reached, since nothing past the cap is allowed at all.
 */
export function capProblems(draft: CapDraft): Partial<Record<keyof CapDraft, string>> {
  const problems: Partial<Record<keyof CapDraft, string>> = {};
  const max = Number(draft.max);
  if (draft.max.trim() === '' || !(max >= 0 && max <= 100)) {
    problems.max = 'Between 0 and 100.';
  }
  if (draft.pinAbove.trim() !== '') {
    const pin = Number(draft.pinAbove);
    if (!(pin >= 0 && pin <= 100)) problems.pinAbove = 'Between 0 and 100.';
    else if (!problems.max && pin > max) {
      problems.pinAbove = 'Must be at or below the cap — nothing past the cap is allowed anyway.';
    }
  }
  return problems;
}

/** "Up to 10% · PIN above 5%", for the row that is not being edited. */
export function describeCap(max: number | null, pinAbove: number | null): string {
  if (max === null) return 'No cap';
  const pin = pinAbove === null ? 'no PIN needed' : `PIN above ${pinAbove}%`;
  return `Up to ${max}% · ${pin}`;
}

const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

/** The state a GSTIN is registered in: its first two digits, when it is well formed. */
export function stateFromGstin(gstin: string): { code: string; name: string } | null {
  const value = gstin.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(value)) return null;
  const code = value.slice(0, 2);
  const name = GST_STATES[code];
  return name ? { code, name } : null;
}

/**
 * A profile saved with a GSTIN but no state (an outside operator's, which is
 * made from the operator form) takes the state the GSTIN carries.
 */
export function withStateFromGstin<T extends { gstin?: string | null; stateCode?: string | null; state?: string | null }>(
  profile: T,
): T {
  if (profile.stateCode) return profile;
  const derived = stateFromGstin(profile.gstin ?? '');
  if (!derived) return profile;
  return { ...profile, stateCode: derived.code, state: profile.state || derived.name };
}

export interface IdentityDraft {
  legalName: string;
  gstin: string;
  stateCode: string;
  pincode: string;
  invoicePrefix: string;
}

export function identityProblems(draft: IdentityDraft): Partial<Record<keyof IdentityDraft, string>> {
  const problems: Partial<Record<keyof IdentityDraft, string>> = {};
  if (!draft.legalName.trim()) problems.legalName = 'The registered name is printed on every invoice.';
  const gstin = draft.gstin.trim().toUpperCase();
  if (gstin && !GSTIN_PATTERN.test(gstin)) problems.gstin = '15 characters, like 24AADCS3124K1ZN.';
  const state = draft.stateCode.trim();
  if (state && !GST_STATES[state]) problems.stateCode = 'Pick the state.';
  else if (gstin && !problems.gstin && state && gstin.slice(0, 2) !== state) {
    problems.stateCode = `The GSTIN is registered in ${GST_STATES[gstin.slice(0, 2)] ?? gstin.slice(0, 2)}.`;
  }
  if (draft.pincode.trim() && !/^[1-9]\d{5}$/.test(draft.pincode.trim())) problems.pincode = '6 digits.';
  const prefix = draft.invoicePrefix.trim();
  if (!prefix) problems.invoicePrefix = 'Bills need a prefix, e.g. INV.';
  else if (!/^[A-Za-z0-9-]{1,12}$/.test(prefix)) {
    problems.invoicePrefix = 'Up to 12 letters, digits or hyphens.';
  }
  return problems;
}
