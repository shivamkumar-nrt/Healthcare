import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

export type BloodBankTest =
  ApiOperationPaginated<"TenantBloodBankTestingController_list">["data"][number];
export type BloodBankTestUnit =
  ApiOperationPaginated<"TenantBloodBankUnitsController_list">["data"][number];
export type RecordBloodBankTestPayload =
  ApiOperationRequest<"TenantBloodBankTestingController_record">;
export type BloodBankUnitLifecycle =
  ApiOperationData<"TenantBloodBankTestingController_release">;
export type BloodBankSettings =
  ApiOperationData<"BloodBankLookupsController_workflowSettings">;
export type BloodBankMasterOption =
  ApiOperationData<"BloodBankLookupsController_masters">[number];

export const bloodBankTestingService = {
  listTests: (query: string) =>
    clientPaginatedApi<BloodBankTest>(
      withQuery(ApiEndpoints.BloodBank.Testing, query),
    ),

  listUnits: (query: string) =>
    clientPaginatedApi<BloodBankTestUnit>(
      withQuery(ApiEndpoints.BloodBank.Units, query),
    ),

  listTestsForUnit: (unitId: string) =>
    clientPaginatedApi<BloodBankTest>(
      withQuery(
        ApiEndpoints.BloodBank.Testing,
        new URLSearchParams({
          unitId,
          limit: "100",
          sortBy: "createdAt:ASC",
        }).toString(),
      ),
    ),

  getUnit: (unitId: string) =>
    clientApi<BloodBankTestUnit>(ApiEndpoints.BloodBank.UnitById(unitId)),

  getSettings: () =>
    clientApi<BloodBankSettings>(ApiEndpoints.BloodBank.LookupWorkflowSettings),

  async listTestTypes(): Promise<{ data: BloodBankMasterOption[] }> {
    const data = await clientApi<BloodBankMasterOption[]>(
      `${ApiEndpoints.BloodBank.LookupMasters}?type=TEST_TYPE`,
    );
    return { data };
  },

  record: (payload: RecordBloodBankTestPayload) =>
    clientApi<BloodBankTest>(ApiEndpoints.BloodBank.Testing, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  verify: (id: string) =>
    clientApi<BloodBankTest>(ApiEndpoints.BloodBank.TestingVerify(id), {
      method: "POST",
    }),

  cancel: (id: string, reason: string) =>
    clientApi<BloodBankTest>(ApiEndpoints.BloodBank.TestingCancel(id), {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  releaseUnit: (unitId: string) =>
    clientApi<BloodBankUnitLifecycle>(ApiEndpoints.BloodBank.UnitRelease(unitId), {
      method: "POST",
    }),

  rejectUnit: (unitId: string, reason: string) =>
    clientApi<BloodBankUnitLifecycle>(ApiEndpoints.BloodBank.UnitReject(unitId), {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
