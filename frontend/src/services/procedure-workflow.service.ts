import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type ScheduledCasesResponse =
  ApiOperationPaginated<"TenantProcedureWorkflowController_listScheduledCases">;
type ProcedureLogResponse =
  ApiOperationPaginated<"TenantProcedureWorkflowController_listProcedureLog">;

/** A package a sitting was taken from, and what is still owed on it. */
export interface ProcedurePackageBilling {
  patientPackageId: string;
  packageName: string;
  price: number;
  sittingsPurchased: number;
  sittingsCompleted: number;
  invoiceId: string | null;
  invoiceNumber: string | null;
  invoiceStatus: string | null;
  total: number;
  amountPaid: number;
  amountDue: number;
}

/** A sitting's own bill — for one booked without a consultation. */
export interface ProcedureOwnBill {
  invoiceId: string;
  invoiceNumber: string;
  status: string;
  total: number;
  amountPaid: number;
  amountDue: number;
}

export type ProcedureScheduledCase = ScheduledCasesResponse["data"][number] & {
  /** The Aesthetic Consultant of an Aesthetic Consultation (02-11-2026). */
  consultantId?: string | null;
  consultantName?: string | null;
  isAestheticConsultation?: boolean;
  /** Its own bill, when booked without a consultation (no visit bill). */
  ownBill?: ProcedureOwnBill | null;

  /** The patient package this sitting was taken from, when it is one. */
  patientPackageId?: string | null;
  /** That package's price and balance. */
  packageBilling?: ProcedurePackageBilling | null;
};

export type ProcedureScheduledCaseDetail =
  ApiOperationData<"TenantProcedureWorkflowController_getScheduledCase">;
export type ProcedureScheduledCasePayload =
  ApiOperationRequest<"TenantProcedureWorkflowController_createScheduledCase">;
export type ProcedureScheduledCaseStatusPayload =
  ApiOperationRequest<"TenantProcedureWorkflowController_updateScheduledCaseStatus"> & {
    consentStatus?: string;
  };
export type ProcedureScheduledCaseEquipmentPayload =
  ApiOperationRequest<"TenantProcedureWorkflowController_updateScheduledCaseEquipment">;
export type ProcedureScheduledCaseUsagePayload =
  ApiOperationRequest<"TenantProcedureWorkflowController_saveActualConsumableUsage">;

/**
 * A move on the procedure calendar: a new room, a new time, or both.
 *
 * Written out rather than pulled from the generated OpenAPI types: those are
 * generated from the running backend's Swagger, so they only pick up
 * `PATCH /procedures/scheduled/{id}/reschedule` after the next
 * `generate:api-types` run against a backend carrying the route. This mirrors
 * `RescheduleProcedureScheduledCaseDto` exactly and should be replaced by the
 * generated equivalent on the next regeneration.
 */
export interface ProcedureScheduledCaseReschedulePayload {
  /** yyyy-MM-dd */
  scheduledDate: string;
  /** HH:mm */
  scheduledTime: string;
  /**
   * Absent leaves the room as it was; explicit `null` clears it. The two are
   * different edits, so this must not be collapsed to `roomId?: string`.
   */
  roomId?: string | null;
  roomLabel?: string;
}

function buildQuery(filters: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(filters)) {
    const value = String(rawValue ?? "").trim();
    if (!value || value === "all") {
      continue;
    }

    if (key === "status") {
      query.set("filter.status", `$eq:${value}`);
      continue;
    }
    if (key === "procedureId") {
      query.set("filter.procedureId", `$eq:${value}`);
      continue;
    }
    if (key === "procedureBookingId") {
      query.set("filter.procedureBookingId", `$eq:${value}`);
      continue;
    }
    if (key === "doctorId") {
      query.set("filter.doctorId", `$eq:${value}`);
      continue;
    }
    if (key === "branchId") {
      query.set("filter.branchId", `$eq:${value}`);
      continue;
    }
    if (key === "departmentId") {
      // The department belongs to the catalogue entry, not to the sitting, so
      // the filter is on the joined column. Sent as `filter.departmentId` this
      // named nothing and was dropped, which is why choosing a department
      // changed the list not at all.
      query.set("filter.procedure.departmentId", `$eq:${value}`);
      continue;
    }
    if (key === "scheduledDate") {
      query.set("filter.scheduledDate", `$eq:${value}`);
      continue;
    }
    // Range ends, for searching across dates rather than looking at one.
    if (key === "scheduledDateFrom") {
      query.append("filter.scheduledDate", `$gte:${value}`);
      continue;
    }
    if (key === "scheduledDateTo") {
      query.append("filter.scheduledDate", `$lte:${value}`);
      continue;
    }

    query.set(key, value);
  }

  if (!query.has("page")) {
    query.set("page", "1");
  }
  if (!query.has("limit")) {
    query.set("limit", "10");
  }

  return query.toString() ? `?${query.toString()}` : "";
}

export const procedureWorkflowService = {
  async listScheduledCases(
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureScheduledCase>(
      `/procedures/scheduled${buildQuery(filters)}`,
      { cache: "no-store" },
    ) as Promise<ScheduledCasesResponse>;
  },

  async listProcedureLog(
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureScheduledCase>(
      `/procedures/scheduled/log${buildQuery(filters)}`,
      { cache: "no-store" },
    ) as Promise<ProcedureLogResponse>;
  },

  async getScheduledCaseById(id: string) {
    return clientApi<ProcedureScheduledCaseDetail>(
      `/procedures/scheduled/${id}`,
      {
        cache: "no-store",
      },
    );
  },

  async createScheduledCase(payload: ProcedureScheduledCasePayload) {
    return clientApi<ProcedureScheduledCaseDetail>("/procedures/scheduled", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateScheduledCase(
    id: string,
    payload: ProcedureScheduledCasePayload,
  ) {
    return clientApi<ProcedureScheduledCaseDetail>(
      `/procedures/scheduled/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  /**
   * Moves a sitting to another room and/or time.
   *
   * Not `updateScheduledCase`: that is a PUT which replaces the whole case, so
   * a caller sending only the four scheduling fields would null out the
   * anaesthesia and instructions recorded against it.
   */
  async rescheduleScheduledCase(
    id: string,
    payload: ProcedureScheduledCaseReschedulePayload,
  ) {
    return clientApi<ProcedureScheduledCaseDetail>(
      `/procedures/scheduled/${id}/reschedule`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  async updateScheduledCaseStatus(
    id: string,
    payload: ProcedureScheduledCaseStatusPayload,
  ) {
    return clientApi<ProcedureScheduledCaseDetail>(
      `/procedures/scheduled/${id}/status`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  async updateScheduledCaseEquipment(
    id: string,
    payload: ProcedureScheduledCaseEquipmentPayload,
  ) {
    return clientApi<ProcedureScheduledCaseDetail>(
      `/procedures/scheduled/${id}/equipment`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  async saveScheduledCaseUsage(
    id: string,
    payload: ProcedureScheduledCaseUsagePayload,
  ) {
    return clientApi<ProcedureScheduledCaseDetail>(
      `/procedures/scheduled/${id}/usage`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
};
