import type { SortingState } from "@tanstack/react-table";

export type MedicalMasterStatusFilter = "all" | "Active" | "Inactive";
export type DiagnosisSourceFilter = "all" | "system" | "custom";

export type DiagnosisSort = {
  field:
    | "code"
    | "description"
    | "source"
    | "isActive"
    | "createdAt"
    | "updatedAt";
  direction: "ASC" | "DESC";
};

export type NamedMedicalMasterSort = {
  field: "name" | "isActive" | "createdAt" | "updatedAt";
  direction: "ASC" | "DESC";
};

const DEFAULT_DIAGNOSIS_SORT: DiagnosisSort = {
  field: "description",
  direction: "ASC",
};

const DEFAULT_NAMED_SORT: NamedMedicalMasterSort = {
  field: "name",
  direction: "ASC",
};

export function buildMedicalMasterListQuery(input: {
  search?: string;
  status?: MedicalMasterStatusFilter;
  source?: DiagnosisSourceFilter;
  page?: number;
  pageSize?: number;
  sort?: DiagnosisSort | NamedMedicalMasterSort;
}) {
  const query = new URLSearchParams();

  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }

  if (input.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (input.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
  }

  if (input.source && input.source !== "all") {
    query.set("filter.source", `$eq:${input.source}`);
  }

  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));

  const sort = input.sort;
  if (sort) {
    query.append("sortBy", `${sort.field}:${sort.direction}`);
  }

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export function buildDiagnosisLookupQuery(input: {
  search?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();

  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }

  if (input.limit) {
    query.set("limit", String(input.limit));
  }

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export function mapDiagnosisSortingToApi(sorting: SortingState): DiagnosisSort {
  const activeSort = sorting[0];
  if (!activeSort) {
    return DEFAULT_DIAGNOSIS_SORT;
  }

  const fieldMap: Record<string, DiagnosisSort["field"]> = {
    code: "code",
    description: "description",
    source: "source",
    status: "isActive",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  };

  return {
    field: fieldMap[activeSort.id] ?? DEFAULT_DIAGNOSIS_SORT.field,
    direction: activeSort.desc ? "DESC" : "ASC",
  };
}

export function mapNamedMedicalMasterSortingToApi(
  sorting: SortingState,
): NamedMedicalMasterSort {
  const activeSort = sorting[0];
  if (!activeSort) {
    return DEFAULT_NAMED_SORT;
  }

  const fieldMap: Record<string, NamedMedicalMasterSort["field"]> = {
    name: "name",
    status: "isActive",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  };

  return {
    field: fieldMap[activeSort.id] ?? DEFAULT_NAMED_SORT.field,
    direction: activeSort.desc ? "DESC" : "ASC",
  };
}
