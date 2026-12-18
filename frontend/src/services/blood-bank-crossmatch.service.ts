import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  buildPlainListQuery,
  withQuery,
} from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";

export type CrossMatchStatus =
  | "PENDING"
  | "COMPATIBLE"
  | "INCOMPATIBLE"
  | "CANCELLED";

export type CrossMatchResultStatus = "COMPATIBLE" | "INCOMPATIBLE";

// Hand-written: the generated response types nullable fields as `Record<string, never>`.
export interface BloodCrossMatch {
  id: string;
  crossMatchNumber: string;
  requestId: string;
  patientId: string;
  componentId: string;
  sampleReference: string;
  status: CrossMatchStatus;
  performedByUserId: string | null;
  performedAt: string | null;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface CrossMatchCreatePayload {
  requestId: string;
  componentId: string;
  sampleReference: string;
}

export const bloodBankCrossMatchService = {
  list(query: string): Promise<PaginatedData<BloodCrossMatch>> {
    return clientPaginatedApi<BloodCrossMatch>(
      withQuery(ApiEndpoints.BloodBank.CrossMatches, query),
      { cache: "no-store" },
    );
  },
  listForRequest(
    requestId: string,
    status?: CrossMatchStatus,
  ): Promise<PaginatedData<BloodCrossMatch>> {
    return this.list(
      buildPlainListQuery({
        page: 1,
        limit: 100,
        sortBy: "createdAt:DESC",
        filters: { requestId, status },
      }),
    );
  },
  get(id: string): Promise<BloodCrossMatch> {
    return clientApi<BloodCrossMatch>(
      ApiEndpoints.BloodBank.CrossMatchById(id),
      { cache: "no-store" },
    );
  },
  create(payload: CrossMatchCreatePayload): Promise<BloodCrossMatch> {
    return clientApi<BloodCrossMatch>(ApiEndpoints.BloodBank.CrossMatches, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  recordResult(
    id: string,
    payload: { status: CrossMatchResultStatus; remarks?: string },
  ): Promise<BloodCrossMatch> {
    return clientApi<BloodCrossMatch>(
      ApiEndpoints.BloodBank.CrossMatchAction(id, "result"),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },
  verify(id: string): Promise<BloodCrossMatch> {
    return clientApi<BloodCrossMatch>(
      ApiEndpoints.BloodBank.CrossMatchAction(id, "verify"),
      { method: "POST" },
    );
  },
  cancel(id: string, reason?: string): Promise<BloodCrossMatch> {
    return clientApi<BloodCrossMatch>(
      ApiEndpoints.BloodBank.CrossMatchAction(id, "cancel"),
      {
        method: "POST",
        body: JSON.stringify(reason ? { reason } : {}),
      },
    );
  },
};
