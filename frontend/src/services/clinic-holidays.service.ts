import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

/**
 * Annual recurrence, until the API types are regenerated.
 *
 * The generated types come from the running backend's Swagger, so they pick up
 * `repeatsAnnually` only after the next `generate:api-types` against a backend
 * carrying it. Intersected in rather than hand-writing the whole shape, so the
 * rest of each type stays generated and the extras disappear cleanly on the
 * next regeneration.
 */
interface ClinicHolidayRecurrence {
  /**
   * The same calendar days close the clinic every year from startDate onward.
   * The stored dates remain the first occurrence and are never rewritten.
   */
  repeatsAnnually: boolean;
}

export type ClinicHolidayItem =
  ApiOperationData<"TenantClinicHolidaysController_getHoliday"> &
    ClinicHolidayRecurrence;
type ClinicHolidaysListResponse = Omit<
  ApiOperationPaginated<"TenantClinicHolidaysController_listHolidays">,
  "data"
> & {
  data: Array<
    ApiOperationPaginated<"TenantClinicHolidaysController_listHolidays">["data"][number] &
      ClinicHolidayRecurrence
  >;
};
export type ClinicHolidayDetail =
  ApiOperationData<"TenantClinicHolidaysController_createHoliday"> &
    ClinicHolidayRecurrence;
export type ClinicHolidayPayload =
  ApiOperationRequest<"TenantClinicHolidaysController_createHoliday"> &
    Partial<ClinicHolidayRecurrence>;
export type ClinicHolidayImpact =
  ApiOperationData<"TenantClinicHolidaysController_getImpact">;

export const clinicHolidayTypeOptions = [
  "Public Holiday",
  "Festival",
  "Maintenance",
  "Emergency Closure",
  "Other",
] as const;

export interface ListClinicHolidaysFilters {
  search?: string;
  holidayType?: "all" | (typeof clinicHolidayTypeOptions)[number];
  status?: "all" | "Active" | "Inactive";
  branchId?: "all" | string;
}

export interface ListClinicHolidaysPagination {
  page?: number;
  pageSize?: number;
}

export interface ListClinicHolidaysSort {
  field:
    | "name"
    | "startDate"
    | "endDate"
    | "holidayType"
    | "isActive"
    | "createdAt"
    | "updatedAt";
  direction: "ASC" | "DESC";
}

const buildListQuery = (
  filters: ListClinicHolidaysFilters = {},
  pagination: ListClinicHolidaysPagination = {},
  sort?: ListClinicHolidaysSort,
) => {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.holidayType && filters.holidayType !== "all") {
    query.set("filter.holidayType", `$eq:${filters.holidayType}`);
  }
  if (filters.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (filters.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
  }
  // The API keeps all-branch closures in the result set for a branch filter, since
  // those close the filtered branch too.
  if (filters.branchId && filters.branchId !== "all") {
    query.set("filter.branchId", `$eq:${filters.branchId}`);
  }

  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));
  query.append(
    "sortBy",
    `${sort?.field ?? "startDate"}:${sort?.direction ?? "DESC"}`,
  );

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
};

export const clinicHolidaysService = {
  listHolidays: async (
    filters: ListClinicHolidaysFilters = {},
    pagination: ListClinicHolidaysPagination = {},
    sort?: ListClinicHolidaysSort,
  ): Promise<ClinicHolidaysListResponse> =>
    clientPaginatedApi<ClinicHolidayItem>(
      `/clinic-holidays${buildListQuery(filters, pagination, sort)}`,
      { cache: "no-store" },
    ) as Promise<ClinicHolidaysListResponse>,

  getHolidayById: async (id: string): Promise<ClinicHolidayItem> =>
    clientApi<ClinicHolidayItem>(`/clinic-holidays/${id}`, {
      cache: "no-store",
    }),

  /** Counts bookings already inside a proposed range, so the form can warn first. */
  getImpact: async (params: {
    startDate: string;
    endDate: string;
    branchId?: string | null;
    repeatsAnnually?: boolean;
  }): Promise<ClinicHolidayImpact> => {
    const query = new URLSearchParams({
      startDate: params.startDate,
      endDate: params.endDate,
    });
    if (params.branchId) {
      query.set("branchId", params.branchId);
    }
    // Only sent when true: the API defaults it to false, and a `repeatsAnnually=false`
    // on every one-off preview is noise in the request log.
    if (params.repeatsAnnually) {
      query.set("repeatsAnnually", "true");
    }
    return clientApi<ClinicHolidayImpact>(
      `/clinic-holidays/impact?${query.toString()}`,
      { cache: "no-store" },
    );
  },

  createHoliday: async (
    payload: ClinicHolidayPayload,
  ): Promise<ClinicHolidayDetail> =>
    clientApi<ClinicHolidayDetail>("/clinic-holidays", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateHoliday: async (
    id: string,
    payload: ClinicHolidayPayload,
  ): Promise<ClinicHolidayDetail> =>
    clientApi<ClinicHolidayDetail>(`/clinic-holidays/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteHoliday: async (id: string): Promise<ClinicHolidayItem> =>
    clientApi<ClinicHolidayItem>(`/clinic-holidays/${id}`, {
      method: "DELETE",
    }),
};
