import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  buildPlainListQuery,
  withQuery,
} from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";
import type { ApiOperationData } from "@/types/openapi.helpers";

export type BloodRequestStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "PARTIALLY_FULFILLED"
  | "FULFILLED"
  | "CANCELLED"
  | "COMPLETED";

export type BloodRequestEncounterType = "OPD" | "IPD" | "EMERGENCY";

export interface BloodRequestPatientRef {
  id: string;
  patientNumber: string;
  fullName: string;
}

// Written by hand: the generated response models every nullable text as
// `Record<string, never>`, which cannot be rendered or compared.
export interface BloodRequest {
  id: string;
  requestNumber: string;
  bloodBankId: string | null;
  patientId: string;
  patient: BloodRequestPatientRef | null;
  encounterType: BloodRequestEncounterType | null;
  encounterId: string | null;
  departmentId: string | null;
  wardName: string | null;
  bedLabel: string | null;
  doctorUserId: string | null;
  componentCode: string;
  bloodGroup: string;
  quantity: number;
  fulfilledQuantity: number;
  priority: string;
  requiredAt: string;
  clinicalIndication: string | null;
  status: BloodRequestStatus;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  decisionReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BloodRequestWritePayload {
  encounterType?: BloodRequestEncounterType;
  encounterId?: string;
  departmentId?: string;
  bloodBankId?: string;
  wardName?: string;
  bedLabel?: string;
  doctorUserId?: string;
  componentCode?: string;
  bloodGroup?: string;
  quantity?: number;
  priority?: string;
  requiredAt?: string;
  clinicalIndication?: string;
  notes?: string;
}

export interface BloodRequestCreatePayload extends BloodRequestWritePayload {
  patientId: string;
  componentCode: string;
  bloodGroup: string;
  quantity: number;
  priority: string;
  requiredAt: string;
  submit?: boolean;
  idempotencyKey: string;
}

export type BloodRequestAction =
  | "submit"
  | "acknowledge"
  | "approve"
  | "reject"
  | "cancel"
  | "complete";

export interface BloodRequestIssue {
  id: string;
  issueNumber: string;
  requestId: string;
  componentId: string;
  reservationId: string | null;
  issuedAt: string;
  status: string;
  remarks: string | null;
}

export type BloodBankStaffOption =
  ApiOperationData<"BloodBankLookupsController_staff">[number];

export const bloodBankRequestsService = {
  list(query: string): Promise<PaginatedData<BloodRequest>> {
    return clientPaginatedApi<BloodRequest>(
      withQuery(ApiEndpoints.BloodBank.Requests, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodRequest> {
    return clientApi<BloodRequest>(ApiEndpoints.BloodBank.RequestById(id), {
      cache: "no-store",
    });
  },
  create(payload: BloodRequestCreatePayload): Promise<BloodRequest> {
    return clientApi<BloodRequest>(ApiEndpoints.BloodBank.Requests, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  update(id: string, payload: BloodRequestWritePayload): Promise<BloodRequest> {
    return clientApi<BloodRequest>(ApiEndpoints.BloodBank.RequestById(id), {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  act(
    id: string,
    action: BloodRequestAction,
    reason?: string,
  ): Promise<BloodRequest> {
    return clientApi<BloodRequest>(
      ApiEndpoints.BloodBank.RequestAction(id, action),
      {
        method: "POST",
        ...(reason !== undefined ? { body: JSON.stringify({ reason }) } : {}),
      },
    );
  },
  /** Any request, searched by number on the server (for filters). */
  async searchAny(search: string): Promise<BloodRequest[]> {
    const response = await this.list(
      buildPlainListQuery({
        page: 1,
        limit: 10,
        search,
        sortBy: "createdAt:DESC",
      }),
    );
    return response.data;
  },
  /** Requests that can still receive units (APPROVED or PARTIALLY_FULFILLED), server-searched by number. */
  async searchAllocatable(search: string): Promise<BloodRequest[]> {
    const run = (status: BloodRequestStatus) =>
      this.list(
        buildPlainListQuery({
          page: 1,
          limit: 10,
          search,
          sortBy: "requiredAt:ASC",
          filters: { status },
        }),
      );
    const [approved, partial] = await Promise.all([
      run("APPROVED"),
      run("PARTIALLY_FULFILLED"),
    ]);
    return [...approved.data, ...partial.data];
  },
  listIssues(requestId: string): Promise<PaginatedData<BloodRequestIssue>> {
    return clientPaginatedApi<BloodRequestIssue>(
      withQuery(
        ApiEndpoints.BloodBank.Issues,
        buildPlainListQuery({
          page: 1,
          limit: 100,
          sortBy: "issuedAt:DESC",
          filters: { requestId },
        }),
      ),
      { cache: "no-store" },
    );
  },
  async searchStaff(search: string): Promise<BloodBankStaffOption[]> {
    const query = search.trim()
      ? `?search=${encodeURIComponent(search.trim())}`
      : "";
    return clientApi<BloodBankStaffOption[]>(
      `${ApiEndpoints.BloodBank.LookupStaff}${query}`,
      { cache: "no-store" },
    );
  },
};
