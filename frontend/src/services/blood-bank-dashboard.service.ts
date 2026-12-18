import { clientApi } from "@/lib/client-api";
import { ApiEndpoints } from "@/config/api";
import type { ApiOperationData } from "@/types/openapi.helpers";

export type BloodBankDashboardSummary =
  ApiOperationData<"BloodBankDashboardController_getSummary">;
export type BloodBankDashboardBloodGroups =
  ApiOperationData<"BloodBankDashboardController_getBloodGroups">;
export type BloodBankDashboardAlerts =
  ApiOperationData<"BloodBankDashboardController_getAlerts">;
export type BloodBankDashboardDonors =
  ApiOperationData<"BloodBankDashboardController_getDonors">;
export type BloodBankDashboardExpiryDisposal =
  ApiOperationData<"BloodBankDashboardController_getExpiryDisposal">;
export type BloodBankDashboardActivity =
  ApiOperationData<"BloodBankDashboardController_getActivity">;

function scoped(endpoint: string, bloodBankId?: string): string {
  return bloodBankId
    ? `${endpoint}?${new URLSearchParams({ bloodBankId }).toString()}`
    : endpoint;
}

const { BloodBank: Api } = ApiEndpoints;

export const bloodBankDashboardService = {
  summary: (bloodBankId?: string) =>
    clientApi<BloodBankDashboardSummary>(
      scoped(Api.DashboardSummary, bloodBankId),
      { cache: "no-store" },
    ),
  bloodGroups: (bloodBankId?: string) =>
    clientApi<BloodBankDashboardBloodGroups>(
      scoped(Api.DashboardBloodGroups, bloodBankId),
      { cache: "no-store" },
    ),
  alerts: (bloodBankId?: string) =>
    clientApi<BloodBankDashboardAlerts>(
      scoped(Api.DashboardAlerts, bloodBankId),
      { cache: "no-store" },
    ),
  donors: (bloodBankId?: string) =>
    clientApi<BloodBankDashboardDonors>(
      scoped(Api.DashboardDonors, bloodBankId),
      { cache: "no-store" },
    ),
  expiryDisposal: (bloodBankId?: string) =>
    clientApi<BloodBankDashboardExpiryDisposal>(
      scoped(Api.DashboardExpiryDisposal, bloodBankId),
      { cache: "no-store" },
    ),
  activity: (bloodBankId?: string) =>
    clientApi<BloodBankDashboardActivity>(
      scoped(Api.DashboardActivity, bloodBankId),
      { cache: "no-store" },
    ),
};
