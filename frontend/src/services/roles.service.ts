import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type RolesListResponse = ApiOperationPaginated<"TenantRolesController_listRoles">;
type RolePermissionsResponse = ApiOperationData<"TenantRolesController_listPermissions">;
export type PermissionOption = RolePermissionsResponse["permissions"][number];

export type RoleItem = ApiOperationData<"TenantRolesController_getRole">;

export interface ListRolesFilters {
  search?: string;
  isPrimary?: "all" | "primary" | "custom";
}

export interface ListRolesPagination {
  page?: number;
  pageSize?: number;
}

export interface ListRolesSort {
  field: "name" | "isPrimary" | "createdAt" | "updatedAt";
  direction: "ASC" | "DESC";
}

export type AvailablePermissionResponse = RolePermissionsResponse;

export type RolePayload = ApiOperationRequest<"TenantRolesController_createRole">;

export const rolesService = {
  getRoles: async (
    filters: ListRolesFilters = {},
    pagination: ListRolesPagination = {},
    sort?: ListRolesSort,
  ): Promise<RolesListResponse> => {
    const query = new URLSearchParams();
    if (filters.search?.trim()) {
      query.set("search", filters.search.trim());
    }
    if (filters.isPrimary === "primary") {
      query.set("filter.isPrimary", "$eq:1");
    } else if (filters.isPrimary === "custom") {
      query.set("filter.isPrimary", "$eq:0");
    }
    query.set("page", String(pagination.page ?? 1));
    query.set("limit", String(pagination.pageSize ?? 10));
    query.append("sortBy", `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`);
    const queryString = query.toString();
    return clientPaginatedApi<RoleItem>(
      `/roles${queryString ? `?${queryString}` : ""}`,
    ) as Promise<RolesListResponse>;
  },

  getRoleById: async (id: string): Promise<RoleItem> => {
    return clientApi<RoleItem>(`/roles/${id}`);
  },

  createRole: async (payload: RolePayload): Promise<RoleItem> => {
    return clientApi<RoleItem>("/roles", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateRole: async (
    id: string,
    payload: ApiOperationRequest<"TenantRolesController_updateRole">,
  ): Promise<RoleItem> => {
    return clientApi<RoleItem>(`/roles/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  deleteRole: async (
    id: string,
  ): Promise<ApiOperationData<"TenantRolesController_deleteRole">> => {
    return clientApi<ApiOperationData<"TenantRolesController_deleteRole">>(`/roles/${id}`, {
      method: "DELETE",
    });
  },

  getAvailablePermissions: async (): Promise<AvailablePermissionResponse> => {
    return clientApi<AvailablePermissionResponse>("/roles/permissions");
  },
};

