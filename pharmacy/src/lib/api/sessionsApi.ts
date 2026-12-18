/**
 * Signed-in sessions - the backend's `auth/sessions` (your own) and
 * `users/:id/sessions` (a staff member's, for admins).
 *
 * Relative URLs through this app's proxy, which adds the session cookie and
 * tenant; nothing here sends a tenant or user of its own beyond the id in the
 * path, which the backend checks against the signed-in tenant. None of these
 * return or touch a token. Ending the session this page runs on is not here:
 * that is the app's normal sign-out (`rbacStore.logout`), which also has the
 * proxy clear the cookie.
 */

import { apiDelete, apiGetPaginated, apiPost, toQueryString, type Paginated } from '../http';
import type { SessionRow } from '../sessions';
import { staffApiBase } from '../staffRealm';

export interface SessionListQuery {
  page: number;
  limit: number;
  /** `column:DIR` from USER_SESSIONS_PAGINATION_CONFIG.sortableColumns; newest sign-in by default. */
  sortBy?: string;
}

/** USER_SESSIONS_PAGINATION_CONFIG: newest first unless asked, at most 100 a page. */
export function buildSessionsQuery(query: SessionListQuery): string {
  return toQueryString({
    page: query.page,
    limit: Math.min(100, Math.max(1, Math.trunc(query.limit))),
    sortBy: query.sortBy ?? 'createdAt:DESC',
  });
}

export interface RevokeResult {
  revokedCount: number;
}

const id = (value: string) => encodeURIComponent(value);

export const mySessionsApi = {
  list: (query: SessionListQuery): Promise<Paginated<SessionRow>> =>
    apiGetPaginated<SessionRow>(`/auth/sessions${buildSessionsQuery(query)}`),
  revoke: (sessionId: string) => apiDelete<RevokeResult>(`/auth/sessions/${id(sessionId)}`),
  revokeOthers: () => apiPost<RevokeResult>('/auth/sessions/revoke-others'),
};

export const staffSessionsApi = {
  list: (userId: string, query: SessionListQuery): Promise<Paginated<SessionRow>> =>
    apiGetPaginated<SessionRow>(`${staffApiBase()}/${id(userId)}/sessions${buildSessionsQuery(query)}`),
  revokeAll: (userId: string) => apiDelete<RevokeResult>(`${staffApiBase()}/${id(userId)}/sessions`),
  revoke: (userId: string, sessionId: string) =>
    apiDelete<RevokeResult>(`${staffApiBase()}/${id(userId)}/sessions/${id(sessionId)}`),
};
