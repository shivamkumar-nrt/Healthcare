import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
} from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";

export type BloodBankDonor =
  ApiOperationPaginated<"BloodBankDonorsController_list">["data"][number];
export type BloodBankDonorDetail =
  ApiOperationData<"BloodBankDonorsController_get">;
export type BloodBankDonorHistory =
  ApiOperationData<"BloodBankDonorsController_history">;
export type BloodBankEligibilityCheck =
  ApiOperationData<"BloodBankDonorsController_eligibilityCheck">;
// The generated request types model nullable optional text as `Record<string, never>`,
// which cannot be sent as a string or null, so the payloads are written by hand.
export interface BloodBankUpdateDonorPayload {
  fullName?: string;
  dateOfBirth?: string;
  gender?: string;
  bloodGroup?: string;
  contactNumber?: string | null;
  address?: string | null;
  notes?: string | null;
}
export interface BloodBankCreateDonorPayload extends BloodBankUpdateDonorPayload {
  patientId?: string | null;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string;
}
export type BloodBankDonorStatus = "ACTIVE" | "INACTIVE";

export type BloodBankBankOption =
  ApiOperationData<"BloodBankLookupsController_banks">[number];
export type BloodBankMasterOption =
  ApiOperationData<"BloodBankLookupsController_masters">[number];
export type BloodBankDonorOption =
  ApiOperationData<"BloodBankLookupsController_donors">[number];
export type BloodBankMasterType =
  ApiOperationPaginated<"BloodBankMastersController_list">["data"][number]["type"];

export const bloodBankDonorsService = {
  list(query: string): Promise<PaginatedData<BloodBankDonor>> {
    return clientPaginatedApi<BloodBankDonor>(
      withQuery(ApiEndpoints.BloodBank.Donors, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankDonorDetail> {
    return clientApi<BloodBankDonorDetail>(
      ApiEndpoints.BloodBank.DonorById(id),
      { cache: "no-store" },
    );
  },
  create(payload: BloodBankCreateDonorPayload): Promise<BloodBankDonorDetail> {
    return clientApi<BloodBankDonorDetail>(ApiEndpoints.BloodBank.Donors, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  update(
    id: string,
    payload: BloodBankUpdateDonorPayload,
  ): Promise<BloodBankDonorDetail> {
    return clientApi<BloodBankDonorDetail>(
      ApiEndpoints.BloodBank.DonorById(id),
      { method: "PATCH", body: JSON.stringify(payload) },
    );
  },
  setStatus(
    id: string,
    status: BloodBankDonorStatus,
  ): Promise<BloodBankDonorDetail> {
    return clientApi<BloodBankDonorDetail>(
      ApiEndpoints.BloodBank.DonorStatus(id),
      { method: "PATCH", body: JSON.stringify({ status }) },
    );
  },
  remove(id: string): Promise<unknown> {
    return clientApi<unknown>(ApiEndpoints.BloodBank.DonorById(id), {
      method: "DELETE",
    });
  },
  history(id: string): Promise<BloodBankDonorHistory> {
    return clientApi<BloodBankDonorHistory>(
      ApiEndpoints.BloodBank.DonorHistory(id),
      { cache: "no-store" },
    );
  },
  eligibilityCheck(
    id: string,
    input: { bloodBankId: string; donationType?: string },
  ): Promise<BloodBankEligibilityCheck> {
    const params = new URLSearchParams({ bloodBankId: input.bloodBankId });
    if (input.donationType) params.set("donationType", input.donationType);
    return clientApi<BloodBankEligibilityCheck>(
      withQuery(
        ApiEndpoints.BloodBank.DonorEligibilityCheck(id),
        params.toString(),
      ),
      { cache: "no-store" },
    );
  },
};

/** Lookups used by the shared pickers. Both are server-searched, never filtered in the browser. */
/**
 * Dropdown sources. These hit the dedicated lookup endpoints, which are open to
 * any role that works with the thing being looked up, so a donor-desk user does
 * not need the facility or settings read permission to fill a select.
 */
export const bloodBankLookupService = {
  async searchDonors(search: string): Promise<{ data: BloodBankDonorOption[] }> {
    const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    const data = await clientApi<BloodBankDonorOption[]>(
      `${ApiEndpoints.BloodBank.LookupDonors}${query}`,
      { cache: "no-store" },
    );
    return { data };
  },
  async listBanks(): Promise<{ data: BloodBankBankOption[] }> {
    const data = await clientApi<BloodBankBankOption[]>(
      ApiEndpoints.BloodBank.LookupBanks,
      { cache: "no-store" },
    );
    return { data };
  },
  async listMasters(
    type: BloodBankMasterType,
  ): Promise<{ data: BloodBankMasterOption[] }> {
    const data = await clientApi<BloodBankMasterOption[]>(
      `${ApiEndpoints.BloodBank.LookupMasters}?type=${encodeURIComponent(type)}`,
      { cache: "no-store" },
    );
    return { data };
  },
};
