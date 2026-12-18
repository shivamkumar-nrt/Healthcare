import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  buildProcedurePackagesListQuery,
  type ProcedurePackageFilters,
  type ProcedurePackagePagination,
  type ProcedurePackageSort,
} from "@/components/tenant/features/procedures/procedure-packages.helpers";

type ProcedurePackageProcedureApi = {
  procedureId: string;
  procedureCode: string;
  procedureName: string;
  baseCost: number;
  gstPercent?: number;
  gstAmount?: number;
  totalCost?: number;
  count: number;
};

type ProcedurePackageListItemApi = {
  id: string;
  code: string;
  name: string;
  /** Null for a package saved without a department (since 28-10-2026). */
  departmentId: string | null;
  departmentName: string;
  branchId?: string | null;
  branchName?: string | null;
  description: string | null;
  procedures: ProcedurePackageProcedureApi[];
  procedureCount: number;
  roomCharges: number;
  packagePrice: number;
  individualTotal: number;
  /** Absent only from an API older than GST on packages. */
  packageSubtotal?: number;
  gstPercent?: number;
  gstAmount?: number;
  finalPrice: number;
  savings?: number;
  validityDays: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type ProcedurePackageSummaryApi = {
  totalPackages: number;
  activePackages: number;
  averagePrice: number;
  topDepartment: string | null;
};

export type ProcedurePackage = {
  id: string;
  code: string;
  name: string;
  departmentId: string;
  department: string;
  /** Owning branch; "" only for a package not yet given one. */
  branchId: string;
  branchName: string;
  description: string;
  procedures: Array<{
    procedureId: string;
    code: string;
    name: string;
    baseCost: number;
    gstPercent: number;
    gstAmount: number;
    totalCost: number;
    count: number;
  }>;
  labTests: Array<{ testId: string; name: string }>;
  medications: Array<{ name: string; qty: string }>;
  roomCharges: number;
  packagePrice: number;
  /**
   * The package's procedures at their own prices. Display only — shown struck
   * through next to the final price; never charged.
   */
  individualTotal: number;
  /** Package price + room charges, before GST. */
  packageSubtotal: number;
  gstPercent: number;
  gstAmount: number;
  /** Package price + room charges + GST: what the patient is asked for. */
  finalPrice: number;
  /** individualTotal - finalPrice, never below 0. */
  savings: number;
  validity: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ProcedurePackagesSummary = {
  total: number;
  active: number;
  avgPrice: number;
  topDept: string;
};

export type ProcedurePackagePayload = {
  code: string;
  name: string;
  /** Optional: the package form no longer asks for one (28-10-2026). */
  departmentId?: string;
  /** Required on create; an update may omit it to keep the package's branch. */
  branchId?: string;
  description?: string;
  procedureIds: string[];
  roomCharges: number;
  packagePrice: number;
  /** GST on package price + room charges; omitted keeps the stored rate. */
  gstPercent?: number;
  validityDays: number;
  isActive?: boolean;
};

function mapPackage(api: ProcedurePackageListItemApi): ProcedurePackage {
  return {
    id: api.id,
    code: api.code,
    name: api.name,
    departmentId: api.departmentId ?? "",
    department: api.departmentName,
    branchId: api.branchId ?? "",
    branchName: api.branchName ?? "",
    description: api.description ?? "",
    procedures: api.procedures.map((item) => ({
      procedureId: item.procedureId,
      code: item.procedureCode,
      name: item.procedureName,
      baseCost: item.baseCost,
      gstPercent: Number(item.gstPercent ?? 0),
      gstAmount: Number(item.gstAmount ?? 0),
      totalCost: Number(item.totalCost ?? item.baseCost),
      count: item.count,
    })),
    labTests: [],
    medications: [],
    roomCharges: api.roomCharges,
    packagePrice: api.packagePrice,
    individualTotal: api.individualTotal,
    packageSubtotal: Number(
      api.packageSubtotal ?? api.packagePrice + api.roomCharges,
    ),
    gstPercent: Number(api.gstPercent ?? 0),
    gstAmount: Number(api.gstAmount ?? 0),
    finalPrice: api.finalPrice,
    savings: Number(
      api.savings ?? Math.max(0, api.individualTotal - api.finalPrice),
    ),
    validity: api.validityDays,
    isActive: api.isActive,
    createdAt: api.createdAt,
    updatedAt: api.updatedAt,
  };
}

export const procedurePackagesService = {
  listPackages: async (
    filters: ProcedurePackageFilters = {},
    pagination: ProcedurePackagePagination = {},
    sort?: ProcedurePackageSort,
  ) => {
    const response = await clientPaginatedApi<ProcedurePackageListItemApi>(
      `/procedures/packages${buildProcedurePackagesListQuery(
        filters,
        pagination,
        sort,
      )}`,
      { cache: "no-store" },
    );

    return {
      ...response,
      data: response.data.map(mapPackage),
    };
  },

  getSummary: async (): Promise<ProcedurePackagesSummary> => {
    const response = await clientApi<ProcedurePackageSummaryApi>(
      "/procedures/packages/summary",
      {
        cache: "no-store",
      },
    );

    return {
      total: response.totalPackages,
      active: response.activePackages,
      avgPrice: response.averagePrice,
      topDept: response.topDepartment ?? "N/A",
    };
  },

  getPackageById: async (id: string): Promise<ProcedurePackage> =>
    mapPackage(
      await clientApi<ProcedurePackageListItemApi>(`/procedures/packages/${id}`, {
        cache: "no-store",
      }),
    ),

  createPackage: async (
    payload: ProcedurePackagePayload & { branchId: string },
  ): Promise<ProcedurePackage> =>
    mapPackage(
      await clientApi<ProcedurePackageListItemApi>("/procedures/packages", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    ),

  updatePackage: async (
    id: string,
    payload: ProcedurePackagePayload,
  ): Promise<ProcedurePackage> =>
    mapPackage(
      await clientApi<ProcedurePackageListItemApi>(`/procedures/packages/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    ),

  updatePackageStatus: async (
    id: string,
    payload: { isActive: boolean },
  ): Promise<ProcedurePackage> =>
    mapPackage(
      await clientApi<ProcedurePackageListItemApi>(
        `/procedures/packages/${id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    ),

  deletePackage: async (id: string): Promise<ProcedurePackage> =>
    mapPackage(
      await clientApi<ProcedurePackageListItemApi>(`/procedures/packages/${id}`, {
        method: "DELETE",
      }),
    ),
};
