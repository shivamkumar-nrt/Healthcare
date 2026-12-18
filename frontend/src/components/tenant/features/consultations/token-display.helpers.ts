/**
 * Pure helpers for the waiting-room token board (Queue & Tokens → Token
 * display). Kept apart from the page so they can be tested without a DOM.
 */

/** Visible path of the board; the proxy maps it onto the tenant app. */
export const TOKEN_DISPLAY_PATH = "/opd/queue/display";

/** How often the board re-reads the queue. A TV has nobody to press reload. */
export const TOKEN_DISPLAY_REFRESH_MS = 10_000;

/** How long a freshly called token stays highlighted. */
export const TOKEN_DISPLAY_HIGHLIGHT_MS = 12_000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The board's URL for one branch. The branch rides in the query string so the
 * TV's bookmark keeps showing the same waiting room whatever branch the person
 * who set it up later switches to.
 */
export function buildTokenDisplayUrl(branchId?: string | null): string {
  if (branchId && UUID_PATTERN.test(branchId)) {
    return `${TOKEN_DISPLAY_PATH}?branch=${encodeURIComponent(branchId)}`;
  }
  return TOKEN_DISPLAY_PATH;
}

/** Reads the branch back from the board's query string; junk is ignored. */
export function readTokenDisplayBranchId(
  search: string | URLSearchParams | null | undefined,
): string | null {
  if (!search) return null;
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  const value = params.get("branch")?.trim() ?? "";
  return UUID_PATTERN.test(value) ? value : null;
}

/**
 * Tokens that have just been called in — serving now, but not on the previous
 * read. The board highlights these so the waiting room notices the change.
 * Nothing is "new" on the first read, or every token would flash on load.
 */
export function findNewlyServingTokens(
  previous: Array<{ doctorId: string; nowServing: string[] }> | null,
  next: Array<{ doctorId: string; nowServing: string[] }>,
): Set<string> {
  const fresh = new Set<string>();
  if (!previous) return fresh;
  const before = new Set(
    previous.flatMap((doctor) =>
      doctor.nowServing.map((token) => `${doctor.doctorId}|${token}`),
    ),
  );
  for (const doctor of next) {
    for (const token of doctor.nowServing) {
      if (!before.has(`${doctor.doctorId}|${token}`)) {
        fresh.add(`${doctor.doctorId}|${token}`);
      }
    }
  }
  return fresh;
}

/** Grid columns for the number of doctor panels, so a TV is filled well. */
export function tokenDisplayGridClass(doctorCount: number): string {
  if (doctorCount <= 1) return "grid-cols-1";
  if (doctorCount === 2) return "grid-cols-1 md:grid-cols-2";
  if (doctorCount <= 4) return "grid-cols-1 md:grid-cols-2";
  if (doctorCount <= 6) return "grid-cols-1 md:grid-cols-2 xl:grid-cols-3";
  return "grid-cols-1 md:grid-cols-3 xl:grid-cols-4";
}
