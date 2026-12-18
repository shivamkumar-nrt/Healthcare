import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  buildSchedulesListQuery,
  type ListSchedulesFilters,
  type ListSchedulesPagination,
  type ListSchedulesSort,
} from "@/services/schedules.service.helpers";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type SchedulesListResponse =
  ApiOperationPaginated<"TenantSchedulesController_listSchedules">;
export type ScheduleItem = SchedulesListResponse["data"][number];
export type ScheduleDetail = ApiOperationData<"TenantSchedulesController_getSchedule">;
export type ScheduleDoctorMeta =
  ApiOperationData<"TenantSchedulesController_listDoctors">[number];
export type ScheduleDepartmentMeta =
  ApiOperationData<"TenantSchedulesController_listDepartments">[number];
export type ScheduleBranchMeta =
  ApiOperationData<"TenantSchedulesController_listBranches">[number];
export type SchedulePayload =
  ApiOperationRequest<"TenantSchedulesController_createSchedule">;
export type SchedulePayloadSession = SchedulePayload["sessions"][number];
export type ScheduleLeaveType =
  | "Sick Leave"
  | "Personal Leave"
  | "Vacation"
  | "Conference"
  | "Emergency"
  | "Other";
export type ScheduleLeaveStatus = "Pending" | "Approved" | "Rejected";
export interface ScheduleLeaveDoctorSummary {
  id: string;
  fullName: string;
  avatar: string;
  specialization: string | null;
}
export interface ScheduleLeave {
  id: string;
  tenantId: string;
  doctor: ScheduleLeaveDoctorSummary;
  startDate: string;
  endDate: string;
  leaveType: ScheduleLeaveType;
  reason: string;
  status: ScheduleLeaveStatus;
  appliedOn: string;
  coveringDoctor: ScheduleLeaveDoctorSummary | null;
  notifyPatients: boolean;
  notes: string | null;
  reviewedBy: string | null;
  reviewedOn: string | null;
}
export interface ScheduleLeavePayload {
  doctorId: string;
  startDate: string;
  endDate: string;
  leaveType: ScheduleLeaveType;
  reason: string;
  coveringDoctorId?: string | null;
  notifyPatients?: boolean;
  notes?: string | null;
}
export interface ListScheduleLeaveFilters {
  doctorId?: string;
  status?: ScheduleLeaveStatus;
}

function buildScheduleLeavesQuery(filters: ListScheduleLeaveFilters = {}) {
  const query = new URLSearchParams();
  if (filters.doctorId) {
    query.set("doctorId", filters.doctorId);
  }
  if (filters.status) {
    query.set("status", filters.status);
  }
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export const schedulesService = {
  getSchedules: async (
    filters: ListSchedulesFilters = {},
    pagination: ListSchedulesPagination = {},
    sort?: ListSchedulesSort,
  ): Promise<SchedulesListResponse> => {
    return clientPaginatedApi<ScheduleItem>(
      `/schedules${buildSchedulesListQuery(filters, pagination, sort)}`,
      { cache: "no-store" },
    ) as Promise<SchedulesListResponse>;
  },

  getScheduleById: async (id: string): Promise<ScheduleDetail> => {
    return clientApi<ScheduleDetail>(`/schedules/${id}`, { cache: "no-store" });
  },

  createSchedule: async (payload: SchedulePayload): Promise<ScheduleDetail> => {
    return clientApi<ScheduleDetail>("/schedules", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateSchedule: async (
    id: string,
    payload: SchedulePayload,
  ): Promise<ScheduleDetail> => {
    return clientApi<ScheduleDetail>(`/schedules/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  archiveSchedule: async (id: string): Promise<ScheduleDetail> => {
    return clientApi<ScheduleDetail>(`/schedules/${id}/archive`, {
      method: "PATCH",
      body: JSON.stringify({ isArchived: true }),
    });
  },

  /**
   * The doctors a schedule can be written for.
   *
   * Pass the branch the form will save to. Each row then carries that doctor's
   * existing active schedule at that branch, if there is one — a doctor may
   * hold only one, and the server refuses a second, so this is what lets the
   * form say so instead of offering the choice and failing the save.
   */
  getScheduleDoctors: async (
    branchId?: string,
  ): Promise<ScheduleDoctorMeta[]> => {
    const query = branchId
      ? `?branchId=${encodeURIComponent(branchId)}`
      : "";
    return clientApi<ScheduleDoctorMeta[]>(
      `/schedules/meta/doctors${query}`,
      { cache: "no-store" },
    );
  },

  getScheduleDepartments: async (): Promise<ScheduleDepartmentMeta[]> => {
    return clientApi<ScheduleDepartmentMeta[]>("/schedules/meta/departments", {
      cache: "no-store",
    });
  },

  getScheduleBranches: async (): Promise<ScheduleBranchMeta[]> => {
    return clientApi<ScheduleBranchMeta[]>("/schedules/meta/branches", {
      cache: "no-store",
    });
  },

  getScheduleLeaves: async (
    filters: ListScheduleLeaveFilters = {},
  ): Promise<ScheduleLeave[]> => {
    return clientApi<ScheduleLeave[]>(
      `/schedules/leaves${buildScheduleLeavesQuery(filters)}`,
      { cache: "no-store" },
    );
  },

  getScheduleLeaveById: async (id: string): Promise<ScheduleLeave> => {
    return clientApi<ScheduleLeave>(`/schedules/leaves/${id}`, {
      cache: "no-store",
    });
  },

  createScheduleLeave: async (
    payload: ScheduleLeavePayload,
  ): Promise<ScheduleLeave> => {
    return clientApi<ScheduleLeave>("/schedules/leaves", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateScheduleLeave: async (
    id: string,
    payload: ScheduleLeavePayload,
  ): Promise<ScheduleLeave> => {
    return clientApi<ScheduleLeave>(`/schedules/leaves/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  cancelScheduleLeave: async (id: string): Promise<ScheduleLeave> => {
    return clientApi<ScheduleLeave>(`/schedules/leaves/${id}`, {
      method: "DELETE",
    });
  },
};
