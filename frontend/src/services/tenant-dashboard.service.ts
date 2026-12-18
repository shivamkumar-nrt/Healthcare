import { ApiEndpoints } from "../config/api";
import { buildClientApiUrl, clientApi } from "../lib/client-api";
import type { ApiOperationData } from "../types/openapi.helpers";

export interface TenantDashboardOverviewFilters {
  appointmentDate?: string;
  branchId?: string;
}

export type TenantDashboardOverviewResponse =
  ApiOperationData<"TenantDashboardController_getTenantOverview">;
export type TenantDashboardSetupGuideResponse =
  ApiOperationData<"TenantDashboardController_getTenantSetupGuide"> & {
    isHidden: boolean;
  };

export interface TenantDashboardSetupGuideStreamEvent {
  type: "setup-guide.snapshot";
  tenantId: string;
  timestamp: string;
  data: TenantDashboardSetupGuideResponse;
}

export function buildTenantDashboardOverviewQuery(
  filters: TenantDashboardOverviewFilters = {},
): string {
  const params = new URLSearchParams();

  if (filters.appointmentDate) {
    params.set("appointmentDate", filters.appointmentDate);
  }

  if (filters.branchId) {
    params.set("branchId", filters.branchId);
  }

  const queryString = params.toString();
  return queryString ? `?${queryString}` : "";
}

export const tenantDashboardService = {
  getOverview: async (
    filters: TenantDashboardOverviewFilters = {},
  ): Promise<TenantDashboardOverviewResponse> => {
    return clientApi<TenantDashboardOverviewResponse>(
      `${ApiEndpoints.Dashboard.TenantOverview}${buildTenantDashboardOverviewQuery(filters)}`,
      { cache: "no-store" },
    );
  },

  getSetupGuide: async (): Promise<TenantDashboardSetupGuideResponse> => {
    return clientApi<TenantDashboardSetupGuideResponse>(
      ApiEndpoints.Dashboard.SetupGuide,
      { cache: "no-store" },
    );
  },

  subscribeToSetupGuideStream: (
    onSnapshot: (snapshot: TenantDashboardSetupGuideResponse) => void,
    onError?: (error: Event) => void,
  ) => {
    const eventSource = new EventSource(
      buildClientApiUrl(ApiEndpoints.Dashboard.SetupGuideStream),
    );

    const handleSnapshot = (event: Event) => {
      const messageEvent = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(
          messageEvent.data,
        ) as TenantDashboardSetupGuideStreamEvent;
        onSnapshot(payload.data);
      } catch {
        // Ignore malformed events to keep stream alive.
      }
    };

    const handleError = (event: Event) => {
      onError?.(event);
    };

    eventSource.addEventListener("setup-guide.snapshot", handleSnapshot);
    eventSource.addEventListener("error", handleError);

    return () => {
      eventSource.removeEventListener("setup-guide.snapshot", handleSnapshot);
      eventSource.removeEventListener("error", handleError);
      eventSource.close();
    };
  },
};
