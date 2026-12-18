import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type UsersListResponse = ApiOperationPaginated<"UsersController_listUsers">;
export type UserListEntity = UsersListResponse["data"][number];
type UserBranchFields = {
  branchIds?: string[];
  primaryBranchId?: string | null;
  branches?: Array<{ id: string; name: string; isPrimary: boolean }>;
};
export type UserItem = ApiOperationData<"UsersController_getUser"> &
  UserBranchFields;
export type AssignableRole =
  ApiOperationData<"UsersController_listRoles">[number];
export type AssignableDepartment =
  ApiOperationData<"UsersController_listDepartments">[number];
export type AssignableBranch =
  ApiOperationData<"UsersController_listBranches">[number];

export interface ListUsersFilters {
  search?: string;
  roleId?: string;
  status?: "all" | "active" | "inactive";
  departmentId?: string;
  branchId?: string;
}

export interface ListUsersPagination {
  page?: number;
  pageSize?: number;
}

export interface ListUsersSort {
  field:
    | "email"
    | "isActive"
    | "createdAt"
    | "updatedAt"
    | "profile.firstName"
    | "profile.lastName"
    | "profile.designation"
    | "profile.specialization"
    | "profile.department"
    | "role.name";
  direction: "ASC" | "DESC";
}

type UserBranchPayloadFields = {
  branchIds?: string[];
  primaryBranchId?: string;
};
export type CreateUserPayload =
  ApiOperationRequest<"UsersController_createUser"> & UserBranchPayloadFields;
export type UpdateUserPayload =
  ApiOperationRequest<"UsersController_updateUser"> & UserBranchPayloadFields;

const buildListQuery = (
  filters: ListUsersFilters = {},
  pagination: ListUsersPagination = {},
  sort?: ListUsersSort,
) => {
  const query = new URLSearchParams();
  if (filters.search?.trim()) query.set("search", filters.search.trim());
  if (filters.roleId && filters.roleId !== "all") {
    query.set("filter.roleId", `$eq:${filters.roleId}`);
  }
  if (filters.departmentId && filters.departmentId !== "all") {
    query.set("filter.profile.departmentId", `$eq:${filters.departmentId}`);
  }
  if (filters.branchId && filters.branchId !== "all") {
    query.set("filter.profile.branchId", `$eq:${filters.branchId}`);
  }
  if (filters.status === "active") {
    query.set("filter.isActive", "$eq:true");
  } else if (filters.status === "inactive") {
    query.set("filter.isActive", "$eq:false");
  }
  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));
  query.append(
    "sortBy",
    `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`,
  );
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
};

export const usersService = {
  getUsers: async (
    filters: ListUsersFilters = {},
    pagination: ListUsersPagination = {},
    sort?: ListUsersSort,
  ): Promise<UsersListResponse> => {
    return clientPaginatedApi<UserListEntity>(
      `/users${buildListQuery(filters, pagination, sort)}`,
      { cache: "no-store" },
    ) as Promise<UsersListResponse>;
  },

  getUserById: async (id: string): Promise<UserItem> => {
    return clientApi<UserItem>(`/users/${id}`, { cache: "no-store" });
  },

  createUser: async (payload: CreateUserPayload): Promise<UserItem> => {
    return clientApi<UserItem>("/users", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateUser: async (
    id: string,
    payload: UpdateUserPayload,
  ): Promise<UserItem> => {
    return clientApi<UserItem>(`/users/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  updateUserStatus: async (
    id: string,
    isActive: boolean,
  ): Promise<UserItem> => {
    return clientApi<UserItem>(`/users/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ isActive }),
    });
  },

  deleteUser: async (
    id: string,
  ): Promise<ApiOperationData<"UsersController_deleteUser">> => {
    return clientApi<ApiOperationData<"UsersController_deleteUser">>(
      `/users/${id}`,
      {
        method: "DELETE",
      },
    );
  },

  getAssignableRoles: async (): Promise<AssignableRole[]> => {
    return clientApi<AssignableRole[]>("/users/meta/roles", {
      cache: "no-store",
    });
  },

  getAssignableDepartments: async (): Promise<AssignableDepartment[]> => {
    return clientApi<AssignableDepartment[]>("/users/meta/departments", {
      cache: "no-store",
    });
  },

  getAssignableBranches: async (): Promise<AssignableBranch[]> => {
    return clientApi<AssignableBranch[]>("/users/meta/branches", {
      cache: "no-store",
    });
  },

  /** Registers a member with the basics and emails them an onboarding link. */
  inviteStaff: async (
    payload: InviteStaffPayload,
  ): Promise<StaffInviteResult> => {
    return clientApi<StaffInviteResult>("/users/invite", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Corrects an invited member's basics. A changed email is sent a new link;
   * the old one stops working.
   */
  updateInvite: async (
    id: string,
    payload: InviteStaffPayload,
  ): Promise<{
    user: UserItem;
    emailChanged: boolean;
    emailSent: boolean;
    emailError: string | null;
  }> => {
    return clientApi(`/users/${id}/invite`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  /** Sends a fresh onboarding link; the previous one stops working. */
  resendInvite: async (
    id: string,
  ): Promise<Omit<StaffInviteResult, "user">> => {
    return clientApi<Omit<StaffInviteResult, "user">>(
      `/users/${id}/invite/resend`,
      { method: "POST" },
    );
  },

  /** Accepts a submitted onboarding and lets the member sign in. */
  approveOnboarding: async (id: string): Promise<UserItem> => {
    return clientApi<UserItem>(`/users/${id}/onboarding/approve`, {
      method: "POST",
    });
  },

  /**
   * Sends a submitted onboarding back with what to correct; the member gets a
   * new link with the note.
   */
  requestOnboardingCorrection: async (
    id: string,
    note: string,
  ): Promise<{ emailSent: boolean; emailError: string | null }> => {
    return clientApi(`/users/${id}/onboarding/request-correction`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
  },

  /** Turns a submitted onboarding down; the member is told why. */
  rejectOnboarding: async (
    id: string,
    note: string,
  ): Promise<{ emailSent: boolean; emailError: string | null }> => {
    return clientApi(`/users/${id}/onboarding/reject`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
  },
};

/**
 * Where a member is in onboarding. `invited`: link sent, nothing submitted
 * (or sent back for correction). `submitted`: waiting for an administrator.
 * `rejected`: turned down.
 */
export type StaffOnboardingStatus =
  "draft" | "invited" | "submitted" | "verified" | "rejected";

export interface InviteStaffPayload {
  fullName: string;
  email: string;
  roleId: string;
  designation?: string;
  primaryBranchId: string;
  /** Set by the clinic on the invite; the member's form does not ask. */
  departmentId?: string | null;
}

export interface StaffInviteResult {
  user: UserItem;
  inviteExpiresAt: string;
  emailSent: boolean;
  /** Why the email did not go out, when it did not. */
  emailError: string | null;
}
