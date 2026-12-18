import type { PharmacyBranch } from './rbacStore';

/**
 * The clinic branch the pharmacy is working in, chosen the way the EMR
 * chooses it.
 *
 * The EMR keeps the selected branch in `localStorage` under
 * `kv-active-branch-id` and sends it on every request as
 * `x-active-branch-id`; the backend lets that narrow what comes back and never
 * widen it. The pharmacy uses the same key and the same header. In production
 * both apps are one origin, so a branch picked in the EMR is the branch the
 * counter opens in, and the reverse.
 *
 * Inside the branch the pharmacy still has counters. Those are picked second,
 * from the counters that belong to the branch, and there is no "all counters"
 * choice: a counter screen with no counter falls back to reading every
 * branch's stock, which is the thing being made branch-based.
 *
 * No JSX here, so `node --test` can load it.
 */

/** Shared with the EMR - see frontend/src/lib/active-branch.ts. */
export const ACTIVE_CLINIC_BRANCH_STORAGE_KEY = 'kv-active-branch-id';
export const ACTIVE_BRANCH_HEADER = 'x-active-branch-id';

/** The last counter used, per browser. */
export const ACTIVE_COUNTER_STORAGE_KEY = 'twacha_pharmacy_active_location';

/** A clinic branch, as `GET /branches/meta/options` returns it. */
export interface ClinicBranch {
  id: string;
  name: string;
  code: string | null;
  isPrimary: boolean;
}

/**
 * The branch to open in: the saved one if the user may still use it, then
 * their primary branch, then the first. `null` only when they have none.
 */
export function pickClinicBranch(
  branches: readonly ClinicBranch[],
  savedId: string | null | undefined,
): ClinicBranch | null {
  return (
    (savedId ? branches.find((branch) => branch.id === savedId) : undefined) ??
    branches.find((branch) => branch.isPrimary) ??
    branches[0] ??
    null
  );
}

/** The counters that belong to one clinic branch. */
export function countersInBranch(
  counters: readonly PharmacyBranch[],
  branchId: string | null,
): PharmacyBranch[] {
  if (!branchId) return [];
  return counters.filter((counter) => counter.branchId === branchId);
}

/**
 * The counter to open at, from those in the branch: the last one used if it is
 * here, then the clinic's default counter, then the first.
 */
export function pickCounter(
  counters: readonly PharmacyBranch[],
  savedId: string | null | undefined,
): PharmacyBranch | null {
  return (
    (savedId ? counters.find((counter) => counter.id === savedId) : undefined) ??
    counters.find((counter) => counter.isDefault) ??
    counters[0] ??
    null
  );
}

/** The id `activeBranch` carries when the branch has no counter. */
export const NO_COUNTER_ID = 'NONE';

/**
 * What `activeBranch` is when the branch has no counter: the branch itself.
 *
 * Its `branchId` is still the clinic branch, so the screens that work by
 * branch - books, GST, expenses - keep working; `activePharmacyId` is
 * undefined, and the counter screens say there is no counter here.
 */
export function branchWithoutCounter(branch: ClinicBranch | null, fallbackName: string): PharmacyBranch {
  return {
    id: NO_COUNTER_ID,
    name: branch?.name ?? fallbackName,
    city: branch?.code?.trim() || '',
    branchId: branch?.id ?? null,
    warehouseId: null,
    isDefault: false,
  };
}

/** Storage that may be missing or locked down; the preference is lost, nothing else. */
export function readStored(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // A locked-down browser profile loses the preference, nothing else.
  }
}
