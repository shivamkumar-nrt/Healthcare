import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type AnnouncementListResponse =
  ApiOperationPaginated<"AnnouncementsController_listAnnouncements">;
export type AnnouncementItem =
  ApiOperationData<"AnnouncementsController_getAnnouncementById">;
type CreateAnnouncementPayloadGenerated =
  ApiOperationRequest<"AnnouncementsController_createAnnouncement">;
export type CreateAnnouncementPayload = Omit<
  CreateAnnouncementPayloadGenerated,
  "startAt" | "endAt"
> & {
  startAt?: string;
  endAt?: string;
};
export type UpdateAnnouncementPayload =
  ApiOperationRequest<"AnnouncementsController_updateAnnouncement">;
type AnnouncementDeleteResponse =
  ApiOperationData<"AnnouncementsController_deleteAnnouncement">;

export interface CrossTenantAnnouncementPayload {
  title: string;
  message: string;
  type: "info" | "warning" | "critical";
  status: "draft" | "scheduled" | "active" | "archived";
  audience: "all_users" | "admins" | "tenants";
  startAt?: string;
  endAt?: string;
  isPriority: boolean;
  showOnLogin: boolean;
  allowDismiss: boolean;
  deliveryScope: "all_tenants" | "selected_tenants";
  tenantIds?: string[];
}

export interface AnnouncementFilters {
  search?: string;
  type?: string;
  status?: string;
  audience?: string;
}

export interface AnnouncementPagination {
  page?: number;
  pageSize?: number;
}

export interface AnnouncementSort {
  field:
    | "title"
    | "type"
    | "status"
    | "audience"
    | "viewsCount"
    | "startAt"
    | "endAt"
    | "updatedAt"
    | "createdAt";
  direction: "ASC" | "DESC";
}

export const announcementsService = {
  getAnnouncements: async (
    filters: AnnouncementFilters = {},
    pagination: AnnouncementPagination = {},
    sort?: AnnouncementSort,
  ): Promise<AnnouncementListResponse> => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.type && filters.type !== "all") {
      params.set("filter.type", `$eq:${filters.type}`);
    }
    if (filters.status && filters.status !== "all") {
      params.set("filter.status", `$eq:${filters.status}`);
    }
    if (filters.audience && filters.audience !== "all") {
      params.set("filter.audience", `$eq:${filters.audience}`);
    }

    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    params.append(
      "sortBy",
      `${sort?.field ?? "updatedAt"}:${sort?.direction ?? "DESC"}`,
    );

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.Announcements.List}?${query}`
      : ApiEndpoints.Announcements.List;

    return clientPaginatedApi<AnnouncementItem>(
      endpoint,
    ) as Promise<AnnouncementListResponse>;
  },

  getAnnouncementById: async (id: string): Promise<AnnouncementItem> => {
    return clientApi<AnnouncementItem>(ApiEndpoints.Announcements.ById(id));
  },

  createAnnouncement: async (
    payload: CreateAnnouncementPayload,
  ): Promise<AnnouncementItem> => {
    return clientApi<AnnouncementItem>(ApiEndpoints.Announcements.List, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateAnnouncement: async (
    id: string,
    payload: UpdateAnnouncementPayload,
  ): Promise<AnnouncementItem> => {
    return clientApi<AnnouncementItem>(ApiEndpoints.Announcements.ById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  deleteAnnouncement: async (
    id: string,
  ): Promise<AnnouncementDeleteResponse> => {
    return clientApi<AnnouncementDeleteResponse>(
      ApiEndpoints.Announcements.ById(id),
      {
        method: "DELETE",
      },
    );
  },

  createCrossTenantAnnouncement: async (
    payload: CrossTenantAnnouncementPayload,
  ): Promise<{ createdCount: number; tenantIds: string[] }> => {
    return clientApi<{ createdCount: number; tenantIds: string[] }>(
      ApiEndpoints.Announcements.PlatformBroadcast,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },
};
