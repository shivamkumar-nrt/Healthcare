import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
} from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";

export type BloodBankAssessment =
  ApiOperationPaginated<"BloodBankEligibilityController_list">["data"][number];
export type BloodBankAssessmentDetail =
  ApiOperationData<"BloodBankEligibilityController_get">;
// Hand-written: the generated type models nullable optional text as `Record<string, never>`.
export interface BloodBankCreateAssessmentPayload {
  donorId: string;
  bloodBankId: string;
  status: "ELIGIBLE" | "TEMPORARILY_DEFERRED" | "PERMANENTLY_DEFERRED" | "PENDING_REVIEW";
  reason?: string | null;
  notes?: string | null;
  deferredUntil?: string | null;
  screeningIds?: string[];
  donationType?: string | null;
}

export const bloodBankEligibilityService = {
  list(query: string): Promise<PaginatedData<BloodBankAssessment>> {
    return clientPaginatedApi<BloodBankAssessment>(
      withQuery(ApiEndpoints.BloodBank.Assessments, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankAssessmentDetail> {
    return clientApi<BloodBankAssessmentDetail>(
      ApiEndpoints.BloodBank.AssessmentById(id),
      { cache: "no-store" },
    );
  },
  create(
    payload: BloodBankCreateAssessmentPayload,
  ): Promise<BloodBankAssessmentDetail> {
    return clientApi<BloodBankAssessmentDetail>(
      ApiEndpoints.BloodBank.Assessments,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },
};
