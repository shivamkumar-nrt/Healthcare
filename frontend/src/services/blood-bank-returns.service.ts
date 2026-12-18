import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";

export type BloodBankReturnStatus = "PENDING_EVALUATION" | "EVALUATED";
export type BloodBankReturnOutcome =
  | "AVAILABLE"
  | "QUARANTINE"
  | "DISPOSAL_PENDING";

// Restated because the generated type models nullable columns as `Record<string, never> | null`.
export interface BloodBankReturn {
  id: string;
  returnNumber: string;
  issueId: string;
  requestId: string;
  patientId: string;
  componentId: string;
  returnedAt: string;
  returnedByUserId: string;
  reason: string;
  condition: string | null;
  status: BloodBankReturnStatus;
  evaluation: string | null;
  evaluatedByUserId: string | null;
  evaluatedAt: string | null;
  finalOutcome: BloodBankReturnOutcome | null;
  remarks: string | null;
}

export interface BloodBankReturnPayload {
  issueId: string;
  reason: string;
  condition?: string;
  remarks?: string;
}

export interface BloodBankReturnEvaluatePayload {
  outcome: BloodBankReturnOutcome;
  evaluation: string;
  disposalReasonCode?: string;
  disposalCategory?: string;
}

export const bloodBankReturnsService = {
  list(query: string): Promise<PaginatedData<BloodBankReturn>> {
    return clientPaginatedApi<BloodBankReturn>(
      withQuery(ApiEndpoints.BloodBank.Returns, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankReturn> {
    return clientApi<BloodBankReturn>(ApiEndpoints.BloodBank.ReturnById(id), {
      cache: "no-store",
    });
  },
  create(payload: BloodBankReturnPayload): Promise<BloodBankReturn> {
    return clientApi<BloodBankReturn>(ApiEndpoints.BloodBank.Returns, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  evaluate(
    id: string,
    payload: BloodBankReturnEvaluatePayload,
  ): Promise<BloodBankReturn> {
    return clientApi<BloodBankReturn>(ApiEndpoints.BloodBank.ReturnEvaluate(id), {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
