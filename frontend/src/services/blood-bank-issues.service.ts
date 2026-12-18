import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";

// The generated issue/return types model nullable columns as `Record<string, never> | null`,
// which cannot be read as text, so the nullable fields are restated here.
export type BloodBankIssueStatus = "ISSUED" | "TRANSFUSED" | "RETURNED";

export interface BloodBankIssue {
  id: string;
  issueNumber: string;
  requestId: string;
  patientId: string;
  componentId: string;
  unitId: string;
  reservationId: string | null;
  issuedAt: string;
  issuedByUserId: string;
  authorizedByUserId: string;
  receivingDepartmentId: string | null;
  receivedByName: string | null;
  status: BloodBankIssueStatus;
  remarks: string | null;
}

export interface BloodBankIssuePayload {
  reservationId: string;
  receivingDepartmentId?: string;
  receivedByName?: string;
  remarks?: string;
  authorizedByUserId?: string;
  idempotencyKey?: string;
}

export interface BloodBankReservationRow {
  id: string;
  reservationNumber: string;
  requestId: string;
  componentId: string;
  expiresAt: string | null;
  status: string;
}

export interface BloodBankStaffOption {
  id: string;
  name: string;
}

export interface BloodBankComponentRef {
  id: string;
  componentNumber: string;
  unitId: string;
  unitNumber: string | null;
  componentCode: string;
  bloodGroup: string;
}

export interface BloodBankRequestRef {
  id: string;
  requestNumber: string;
}

export const bloodBankIssuesService = {
  list(query: string): Promise<PaginatedData<BloodBankIssue>> {
    return clientPaginatedApi<BloodBankIssue>(
      withQuery(ApiEndpoints.BloodBank.Issues, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankIssue> {
    return clientApi<BloodBankIssue>(ApiEndpoints.BloodBank.IssueById(id), {
      cache: "no-store",
    });
  },
  create(payload: BloodBankIssuePayload): Promise<BloodBankIssue> {
    return clientApi<BloodBankIssue>(ApiEndpoints.BloodBank.Issues, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  /** ACTIVE reservations only; the picker never sees released or lapsed ones. */
  listActiveReservations(): Promise<PaginatedData<BloodBankReservationRow>> {
    return clientPaginatedApi<BloodBankReservationRow>(
      withQuery(
        ApiEndpoints.BloodBank.Reservations,
        "status=ACTIVE&limit=50&sortBy=expiresAt:ASC",
      ),
      { cache: "no-store" },
    );
  },
  getReservation(id: string): Promise<BloodBankReservationRow> {
    return clientApi<BloodBankReservationRow>(
      ApiEndpoints.BloodBank.ReservationById(id),
      { cache: "no-store" },
    );
  },
  searchStaff(search: string): Promise<BloodBankStaffOption[]> {
    const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    return clientApi<BloodBankStaffOption[]>(
      `${ApiEndpoints.BloodBank.LookupStaff}${query}`,
      { cache: "no-store" },
    );
  },
  /** ISSUED issues only (plain `status` key), for the "start transfusion" / "record return" pickers. */
  listIssuedIssues(returnableOnly = false): Promise<PaginatedData<BloodBankIssue>> {
    return clientPaginatedApi<BloodBankIssue>(
      withQuery(
        ApiEndpoints.BloodBank.Issues,
        `status=ISSUED&limit=50&sortBy=issuedAt:DESC${returnableOnly ? "&returnable=true" : ""}`,
      ),
      { cache: "no-store" },
    );
  },
  getComponentRef(id: string): Promise<BloodBankComponentRef> {
    return clientApi<BloodBankComponentRef>(
      ApiEndpoints.BloodBank.ComponentById(id),
      { cache: "no-store" },
    );
  },
  getRequestRef(id: string): Promise<BloodBankRequestRef> {
    return clientApi<BloodBankRequestRef>(
      ApiEndpoints.BloodBank.RequestById(id),
      { cache: "no-store" },
    );
  },
};
