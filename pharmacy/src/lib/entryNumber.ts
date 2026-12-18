/**
 * The purchase entry (GRN) number as the settings build it, for the settings
 * screen to show before saving. Mirrors the server's `pharmacy.entry-number.ts`:
 * prefix, branch code (per-branch series), financial year (yearly series),
 * six digits, never below the start number.
 */

export interface EntryNumberDraft {
  grnPrefix: string;
  grnStartNumber: number;
  grnYearlySeries: boolean;
  grnBranchSeries: boolean;
}

export const ENTRY_PREFIX_PATTERN = /^[A-Za-z0-9/-]{1,20}$/;

/** "2026-27" for a date in April 2026 to March 2027. */
export function financialYearOf(isoDate: string): string {
  const [year, month] = isoDate.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function entryNumberPreview(draft: EntryNumberDraft, today: string, branchCode = 'BRANCH'): string {
  const prefix = draft.grnPrefix.trim() || 'GRN-';
  const branch = draft.grnBranchSeries ? `${branchCode.toUpperCase()}/` : '';
  const year = draft.grnYearlySeries ? `${financialYearOf(today)}/` : '';
  const first = Math.max(1, Math.trunc(Number(draft.grnStartNumber)) || 1);
  return `${prefix}${branch}${year}${String(first).padStart(6, '0')}`;
}

/** Why the prefix cannot be saved, or null. */
export function entryPrefixError(prefix: string): string | null {
  return ENTRY_PREFIX_PATTERN.test(prefix.trim()) ? null : 'Letters, digits, "/" and "-", up to 20.';
}
