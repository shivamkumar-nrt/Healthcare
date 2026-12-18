/**
 * Users, roles and login history - the EMR's own endpoints, called from the
 * pharmacy's Administration screens.
 *
 * One data set, two places to manage it: these are the routes the EMR's
 * Team → Staff, Team → Roles and Audit pages call (frontend
 * `services/users.service.ts`, `roles.service.ts`, `audit-log.service.ts`),
 * with the same query shapes, so a change made here is the change the EMR
 * shows. Every URL is relative and goes through this app's proxy, which adds
 * the session and tenant; nothing here sends a tenant, role or permission of
 * its own.
 */

import {
  apiDelete,
  apiDownload,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  apiPut,
  toQueryString,
  type Paginated,
} from '../http';
import type { PermissionManifest } from '../adminPermissions';
import type { LoginHistoryRow } from '../adminLoginHistory';
import type { UserPayload } from '../adminUserForm';
import { rolesApiBase, staffApiBase } from '../staffRealm';

// ---------------------------------------------------------------------------
// Shapes (backend user-response.dto.ts, role-response.dto.ts, audit-log.service.ts)
// ---------------------------------------------------------------------------

export interface AdminUserListItem {
  id: string;
  email: string;
  isActive: boolean;
  roleId: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  profile?: {
    firstName?: string | null;
    lastName?: string | null;
    phoneNumber?: string | null;
    designation?: string | null;
    specialization?: string | null;
    department?: string | null;
    branch?: string | null;
    jobRole?: string | null;
  } | null;
  role?: { id: string; name: string } | null;
}

export interface AdminUserDetail {
  id: string;
  fullName: string;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  username: string | null;
  roleId: string | null;
  roleName: string | null;
  isActive: boolean;
  departmentId: string | null;
  departmentName: string | null;
  branchId: string | null;
  branchName: string | null;
  branchIds: string[];
  primaryBranchId: string | null;
  branches: Array<{ id: string; name: string; isPrimary: boolean }>;
  designation: string | null;
  specialization: string | null;
  licenseNo: string | null;
  qualification: string | null;
  experience: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AssignableRole {
  id: string;
  name: string;
  description: string | null;
  isPrimary: number;
  /** `pharmacy` roles work in the pharmacy app only. */
  scope?: 'emr' | 'pharmacy';
}

export interface AssignableDepartment {
  id: string;
  name: string;
  code: string | null;
  type: string;
}

export interface AssignableBranch {
  id: string;
  name: string;
  code: string | null;
  isPrimary: boolean;
}

export interface RolePermission {
  id: string;
  slug: string;
  user: string;
  feature: string;
  permission: string;
  description?: string | null;
}

export interface AdminRole {
  id: string;
  name: string;
  description: string | null;
  isPrimary: number;
  scope?: 'emr' | 'pharmacy';
  tenantId: string | null;
  createdAt: string;
  updatedAt: string;
  userCount: number;
  permissions: RolePermission[];
}

export interface PermissionCatalogue {
  namespace: 'admin' | 'tenant';
  permissions: RolePermission[];
}

/** `CreateRoleDto` / `UpdateRoleDto`. */
export interface RolePayload {
  name?: string;
  description?: string;
  permissionSlugs?: string[];
}

export interface LoginHistoryResponse {
  rows: LoginHistoryRow[];
  stats: { total: number; today: number; critical: number; failed: number; uniqueUsers: number };
  filterOptions: { modules: string[]; users: Array<{ id: string; name: string }> };
}

// ---------------------------------------------------------------------------
// Query builders - the EMR services' exact shapes (nestjs-paginate filters)
// ---------------------------------------------------------------------------

export type UserStatusFilter = 'all' | 'active' | 'inactive';

export interface UserListQuery {
  search?: string;
  roleId?: string;
  status?: UserStatusFilter;
  page: number;
  limit: number;
  /** `column:DIRECTION`, one of USERS_PAGINATION_CONFIG.sortableColumns. */
  sortBy: string;
}

export function buildUsersQuery(query: UserListQuery): string {
  return toQueryString({
    search: query.search?.trim(),
    'filter.roleId': query.roleId && query.roleId !== 'all' ? `$eq:${query.roleId}` : undefined,
    'filter.isActive':
      query.status === 'active' ? '$eq:true' : query.status === 'inactive' ? '$eq:false' : undefined,
    page: query.page,
    limit: query.limit,
    sortBy: query.sortBy,
  });
}

export type RoleKindFilter = 'all' | 'primary' | 'custom';

export interface RoleListQuery {
  search?: string;
  kind?: RoleKindFilter;
  page: number;
  limit: number;
  sortBy: string;
}

export function buildRolesQuery(query: RoleListQuery): string {
  return toQueryString({
    search: query.search?.trim(),
    'filter.isPrimary':
      query.kind === 'primary' ? '$eq:1' : query.kind === 'custom' ? '$eq:0' : undefined,
    page: query.page,
    limit: query.limit,
    sortBy: query.sortBy,
  });
}

/** `AuditLogQueryDto`: `view` and `search` are all the endpoint reads. */
export function buildLoginHistoryQuery(search?: string): string {
  return toQueryString({ view: 'login-history', search: search?.trim() });
}

/** Both list endpoints cap a page at 100 (`maxLimit`). */
const MAX_PAGE = 100;

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

/**
 * The hospital's `/users`, or the pharmacy's own `/pharmacy/admin/users` for a
 * Pharmacy Admin - see `staffRealm.ts`. The shapes are the same.
 */
export const adminUsersApi = {
  list: (query: UserListQuery): Promise<Paginated<AdminUserListItem>> =>
    apiGetPaginated<AdminUserListItem>(`${staffApiBase()}${buildUsersQuery(query)}`),
  get: (id: string) => apiGet<AdminUserDetail>(`${staffApiBase()}/${encodeURIComponent(id)}`),
  create: (payload: UserPayload) => apiPost<AdminUserDetail>(staffApiBase(), payload),
  update: (id: string, payload: UserPayload) =>
    apiPut<AdminUserDetail>(`${staffApiBase()}/${encodeURIComponent(id)}`, payload),
  setStatus: (id: string, isActive: boolean) =>
    apiPatch<AdminUserDetail>(`${staffApiBase()}/${encodeURIComponent(id)}/status`, { isActive }),
  remove: (id: string) => apiDelete<{ deleted: boolean }>(`${staffApiBase()}/${encodeURIComponent(id)}`),
  assignableRoles: () => apiGet<AssignableRole[]>(`${staffApiBase()}/meta/roles`),
  assignableDepartments: () => apiGet<AssignableDepartment[]>(`${staffApiBase()}/meta/departments`),
  assignableBranches: () => apiGet<AssignableBranch[]>(`${staffApiBase()}/meta/branches`),
};

/** The pharmacies and counters a pharmacy staff member is posted at. */
export interface StaffPostings {
  userId: string;
  pharmacyIds: string[];
}

/**
 * Postings belong to pharmacy staff alone (a pharmacy-scope role), so these
 * always use the pharmacy's endpoints whoever is asking.
 */
export const staffPostingsApi = {
  get: (userId: string) =>
    apiGet<StaffPostings>(`/pharmacy/admin/users/${encodeURIComponent(userId)}/locations`),
  set: (userId: string, pharmacyIds: string[]) =>
    apiPut<StaffPostings>(`/pharmacy/admin/users/${encodeURIComponent(userId)}/locations`, {
      pharmacyIds,
    }),
};

export const adminRolesApi = {
  list: (query: RoleListQuery): Promise<Paginated<AdminRole>> =>
    apiGetPaginated<AdminRole>(`${rolesApiBase()}${buildRolesQuery(query)}`),
  /** Every role, for the permission matrix: page one says how many pages follow. */
  listAll: async (): Promise<AdminRole[]> => {
    const query = (page: number) =>
      buildRolesQuery({ page, limit: MAX_PAGE, sortBy: 'name:ASC' });
    const first = await apiGetPaginated<AdminRole>(`${rolesApiBase()}${query(1)}`);
    const totalPages = Math.max(1, Math.trunc(Number(first.meta.totalPages) || 1));
    const rest = await Promise.all(
      Array.from({ length: Math.min(totalPages, 50) - 1 }, (_, index) =>
        apiGetPaginated<AdminRole>(`${rolesApiBase()}${query(index + 2)}`),
      ),
    );
    return [...first.data, ...rest.flatMap((page) => page.data)];
  },
  get: (id: string) => apiGet<AdminRole>(`${rolesApiBase()}/${encodeURIComponent(id)}`),
  create: (payload: RolePayload) => apiPost<AdminRole>(rolesApiBase(), payload),
  update: (id: string, payload: RolePayload) =>
    apiPut<AdminRole>(`${rolesApiBase()}/${encodeURIComponent(id)}`, payload),
  remove: (id: string) => apiDelete<{ deleted: boolean }>(`${rolesApiBase()}/${encodeURIComponent(id)}`),
  permissions: () => apiGet<PermissionCatalogue>(`${rolesApiBase()}/permissions`),
};

export const adminAuditApi = {
  loginHistory: (search?: string) =>
    apiGet<LoginHistoryResponse>(`/audit/logs${buildLoginHistoryQuery(search)}`),
  /** Streams the CSV the server writes (`audit-login-history.csv`). */
  exportLoginHistory: (search?: string) =>
    apiDownload(`/audit/logs/export${buildLoginHistoryQuery(search)}`, 'audit-login-history.csv'),
};

/**
 * The EMR's navigation manifest - carries no permission of its own
 * (navigation.controller.ts), and is what groups the permission catalogue
 * into the modules the EMR's role editor shows.
 */
export const adminNavigationApi = {
  manifest: () => apiGet<PermissionManifest>('/navigation/tenant-manifest'),
};
