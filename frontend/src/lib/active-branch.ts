/**
 * The branch the user has selected in the app.
 *
 * Kept here rather than inside the dashboard context so that `clientApi` can
 * read it without importing React state: the selection has to travel on every
 * request, and threading it through ~70 services by hand is what made branch
 * switching cosmetic in the first place — it changed the label in the header
 * and almost nothing else.
 *
 * Sent as `x-active-branch-id`, where the server treats it as a default and not
 * a permission: it can only narrow a request to a branch the user already
 * reaches, never widen one.
 */
export const ACTIVE_BRANCH_STORAGE_KEY = "kv-active-branch-id";

export const ACTIVE_BRANCH_HEADER = "x-active-branch-id";

/**
 * Reads the stored selection, or `null` when there is none.
 *
 * Every access is guarded: `localStorage` throws outright in a few contexts
 * (private windows, thumbnailing, browsers set to block site data), and a
 * request that cannot be built is worse than one sent without a branch.
 */
export function readActiveBranchId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY);
  } catch {
    return null;
  }
}
