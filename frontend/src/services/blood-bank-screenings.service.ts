import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
} from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";

export type BloodBankScreening =
  ApiOperationPaginated<"BloodBankScreeningsController_list">["data"][number];
export type BloodBankScreeningDetail =
  ApiOperationData<"BloodBankScreeningsController_get">;
// Hand-written: the generated types model nullable optional text as `Record<string, never>`.
export interface BloodBankCreateScreeningPayload {
  donorId: string;
  bloodBankId: string;
  testType: string;
  sampleId?: string | null;
  screenedAt?: string;
  remarks?: string | null;
}
export interface BloodBankRecordScreeningResultPayload {
  resultStatus: "ACCEPTABLE" | "REACTIVE" | "REJECTED";
  result?: string | null;
  sampleId?: string | null;
  remarks?: string | null;
}

export const bloodBankScreeningsService = {
  list(query: string): Promise<PaginatedData<BloodBankScreening>> {
    return clientPaginatedApi<BloodBankScreening>(
      withQuery(ApiEndpoints.BloodBank.Screenings, query),
      { cache: "no-store" },
    );
  },
  /** Non-cancelled screenings of one donor, newest first (server-filtered). */
  listLiveForDonor(donorId: string): Promise<PaginatedData<BloodBankScreening>> {
    const params = new URLSearchParams({
      limit: "50",
      sortBy: "screenedAt:DESC",
      "filter.donorId": `$eq:${donorId}`,
      "filter.resultStatus": "$in:PENDING,ACCEPTABLE,REACTIVE,REJECTED",
    });
    return clientPaginatedApi<BloodBankScreening>(
      withQuery(ApiEndpoints.BloodBank.Screenings, params.toString()),
      { cache: "no-store" },
    );
  },
  create(
    payload: BloodBankCreateScreeningPayload,
  ): Promise<BloodBankScreeningDetail> {
    return clientApi<BloodBankScreeningDetail>(
      ApiEndpoints.BloodBank.Screenings,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },
  recordResult(
    id: string,
    payload: BloodBankRecordScreeningResultPayload,
  ): Promise<BloodBankScreeningDetail> {
    return clientApi<BloodBankScreeningDetail>(
      ApiEndpoints.BloodBank.ScreeningResult(id),
      { method: "PATCH", body: JSON.stringify(payload) },
    );
  },
  /** Attaches the lab report (PDF, PNG or JPEG, max 10 MB) to a screening. */
  uploadReport(id: string, file: File): Promise<BloodBankScreeningDetail> {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<BloodBankScreeningDetail>(
      ApiEndpoints.BloodBank.ScreeningReport(id),
      { method: "POST", body: formData },
    );
  },
  verify(id: string): Promise<BloodBankScreeningDetail> {
    return clientApi<BloodBankScreeningDetail>(
      ApiEndpoints.BloodBank.ScreeningVerify(id),
      { method: "POST" },
    );
  },
  cancel(id: string, reason: string): Promise<BloodBankScreeningDetail> {
    return clientApi<BloodBankScreeningDetail>(
      ApiEndpoints.BloodBank.ScreeningCancel(id),
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },
};
