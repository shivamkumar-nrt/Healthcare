/**
 * The rules behind Administration → Sessions, kept free of React so they are
 * tested once.
 *
 * Mirrors the backend: `GET/DELETE auth/sessions*` are open to any signed-in
 * user for their own sessions; `GET users/:id/sessions` needs
 * `tenant:staff:read` and the two `DELETE users/:id/sessions*` need
 * `tenant:staff:update` (users.controller.ts). Nothing here is a security
 * boundary - the backend re-checks ownership and tenant on every call.
 */

/** GET /auth/sessions and GET /users/:id/sessions (UserSessionResponseDto). */
export interface SessionRow {
  id: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  ipAddress: string | null;
  deviceLabel: string;
  /** The session this very page was loaded with. */
  current: boolean;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export const SESSION_SLUGS = {
  /** users.controller.ts GET /users/:id/sessions */
  staffRead: 'tenant:staff:read',
  /** users.controller.ts DELETE /users/:id/sessions and /:sessionId */
  staffUpdate: 'tenant:staff:update',
  /** pharmacy-admin-users.controller.ts, the same for pharmacy staff */
  pharmacyStaffRead: 'tenant:pharmacy.staff:read',
  pharmacyStaffUpdate: 'tenant:pharmacy.staff:update',
} as const;

export interface SessionGates {
  /** May pick another staff member and see their sessions. */
  canViewStaff: boolean;
  /** May sign another staff member out. */
  canRevokeStaff: boolean;
}

export function sessionGates(hasSlug: (slug: string) => boolean): SessionGates {
  // A Pharmacy Admin reaches the same lists through the pharmacy's own
  // staff endpoints, on the pharmacy's own grants.
  const canViewStaff =
    hasSlug(SESSION_SLUGS.staffRead) || hasSlug(SESSION_SLUGS.pharmacyStaffRead);
  return {
    canViewStaff,
    // Revoking is offered only on a list the role can see in the first place.
    canRevokeStaff:
      canViewStaff &&
      (hasSlug(SESSION_SLUGS.staffUpdate) || hasSlug(SESSION_SLUGS.pharmacyStaffUpdate)),
  };
}

/**
 * "just now", "12 min ago", "3 h ago", "2 days ago" - for "last active".
 * Null for a missing or unreadable time; a time in the future (clock skew)
 * reads as "just now" rather than as a negative age.
 */
export function relativeAge(iso: string | null | undefined, now: number = Date.now()): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * Which rows get a "Sign out" button on My sessions. The current session is
 * never one of them: ending it is the app's normal sign-out, which also clears
 * the cookie - the API refuses it here for the same reason.
 */
export function canRevokeOwnRow(row: Pick<SessionRow, 'current'>): boolean {
  return !row.current;
}

/** Whether "Sign out other devices" has anything to do. */
export function hasOtherSessions(rows: readonly Pick<SessionRow, 'current'>[], total: number): boolean {
  const currentShown = rows.some((row) => row.current);
  return total > (currentShown ? 1 : 0);
}

/** The `user` query parameter the Users page links with, if it looks like an id. */
export function userIdFromQuery(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed) ? trimmed : null;
}
