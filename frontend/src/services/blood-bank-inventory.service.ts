import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { toPlainFilterQuery } from "@/components/tenant/features/blood-bank/inventory.helpers";
import {
  withQuery,
} from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import {
  type ComponentMasterOption,
} from "@/components/tenant/features/blood-bank/inventory.validation";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";

export type BloodBankInventoryItem =
  ApiOperationPaginated<"TenantBloodBankInventoryController_list">["data"][number];
export type BloodBankInventorySummaryRow =
  ApiOperationData<"TenantBloodBankInventoryController_summary">[number];
export type BloodBankQuarantinePayload =
  ApiOperationRequest<"TenantBloodBankInventoryController_quarantine">;
export type BloodBankStorageLocation =
  ApiOperationData<"BloodBankLookupsController_storageLocations">[number];
export type BloodBankComponentRecord =
  ApiOperationData<"TenantBloodBankComponentsController_get">;

export const bloodBankInventoryService = {
  list(query: string): Promise<PaginatedData<BloodBankInventoryItem>> {
    return clientPaginatedApi<BloodBankInventoryItem>(
      withQuery(ApiEndpoints.BloodBank.Inventory, toPlainFilterQuery(query)),
      { cache: "no-store" },
    );
  },
  summary(bloodBankId?: string): Promise<BloodBankInventorySummaryRow[]> {
    const query = bloodBankId
      ? new URLSearchParams({ bloodBankId }).toString()
      : "";
    return clientApi<BloodBankInventorySummaryRow[]>(
      withQuery(ApiEndpoints.BloodBank.InventorySummary, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankInventoryItem> {
    return clientApi<BloodBankInventoryItem>(
      ApiEndpoints.BloodBank.InventoryById(id),
      { cache: "no-store" },
    );
  },
  quarantine(id: string, reason: string): Promise<BloodBankInventoryItem> {
    return clientApi<BloodBankInventoryItem>(
      ApiEndpoints.BloodBank.InventoryQuarantine(id),
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },
  releaseQuarantine(id: string): Promise<BloodBankInventoryItem> {
    return clientApi<BloodBankInventoryItem>(
      ApiEndpoints.BloodBank.InventoryReleaseQuarantine(id),
      { method: "POST" },
    );
  },
  updateLocation(
    id: string,
    storageLocationId: string | null,
  ): Promise<BloodBankInventoryItem> {
    return clientApi<BloodBankInventoryItem>(
      ApiEndpoints.BloodBank.InventoryLocation(id),
      { method: "PATCH", body: JSON.stringify({ storageLocationId }) },
    );
  },
  /** ACTIVE locations of one bank, from the lookup endpoint (no storage:read needed). */
  async listActiveStorageLocations(
    bloodBankId: string,
  ): Promise<{ data: BloodBankStorageLocation[] }> {
    const data = await clientApi<BloodBankStorageLocation[]>(
      `${ApiEndpoints.BloodBank.LookupStorageLocations}?bloodBankId=${encodeURIComponent(bloodBankId)}`,
      { cache: "no-store" },
    );
    return { data };
  },
  async listComponentMasters(): Promise<ComponentMasterOption[]> {
    const rows = await clientApi<
      Array<{ code: string; name: string; shelfLifeHours: number | null }>
    >(`${ApiEndpoints.BloodBank.LookupMasters}?type=COMPONENT`, {
      cache: "no-store",
    });
    return rows.map((master) => ({
      code: master.code,
      name: master.name,
      shelfLifeHours: master.shelfLifeHours,
    }));
  },
  async getNearExpiryHours(): Promise<number | null> {
    const settings = await clientApi<{ nearExpiryHours: number | null }>(
      ApiEndpoints.BloodBank.LookupWorkflowSettings,
      { cache: "no-store" },
    );
    return settings.nearExpiryHours;
  },
  getComponent(id: string): Promise<BloodBankComponentRecord> {
    return clientApi<BloodBankComponentRecord>(
      ApiEndpoints.BloodBank.ComponentById(id),
      { cache: "no-store" },
    );
  },
};
