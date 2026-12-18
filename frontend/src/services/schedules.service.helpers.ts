export interface ListSchedulesFilters {
  search?: string;
  doctorId?: string;
  departmentId?: string;
  branchId?: string;
  archived?: boolean;
}

export interface ListSchedulesPagination {
  page?: number;
  pageSize?: number;
}

export interface ListSchedulesSort {
  field: "doctorName" | "departmentName" | "branchName" | "createdAt" | "updatedAt";
  direction: "ASC" | "DESC";
}

const SORT_FIELD_MAP: Record<ListSchedulesSort["field"], string> = {
  doctorName: "doctor.profile.firstName",
  departmentName: "department.name",
  branchName: "branch.name",
  createdAt: "createdAt",
  updatedAt: "updatedAt",
};

export function buildSchedulesListQuery(
  filters: ListSchedulesFilters = {},
  pagination: ListSchedulesPagination = {},
  sort?: ListSchedulesSort,
) {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.departmentId && filters.departmentId !== "all") {
    query.set("filter.departmentId", `$eq:${filters.departmentId}`);
  }
  if (filters.doctorId && filters.doctorId !== "all") {
    query.set("filter.doctorId", `$eq:${filters.doctorId}`);
  }
  if (filters.branchId && filters.branchId !== "all") {
    query.set("filter.branchId", `$eq:${filters.branchId}`);
  }
  if (typeof filters.archived === "boolean") {
    query.set("filter.isArchived", `$eq:${filters.archived}`);
  }

  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));

  const field = sort?.field ? SORT_FIELD_MAP[sort.field] : "createdAt";
  const direction = sort?.direction ?? "DESC";
  query.append("sortBy", `${field}:${direction}`);

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}
