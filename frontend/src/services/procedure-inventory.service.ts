import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import type { SimpleImportResult } from "@/components/tenant/features/imports/SimpleImportDialog";

type EquipmentListResponse =
  ApiOperationPaginated<"ProcedureInventoryController_listEquipment">;
type ConsumablesListResponse =
  ApiOperationPaginated<"ProcedureInventoryController_listConsumables">;
type SuppliersListResponse =
  ApiOperationPaginated<"ProcedureInventoryController_listSuppliers">;
type PurchaseOrdersListResponse =
  ApiOperationPaginated<"ProcedureInventoryController_listPurchaseOrders">;
type ConsumableStockTransactionsResponse =
  ApiOperationPaginated<"ProcedureInventoryController_listConsumableStockTransactions">;

export type ProcedureEquipment = EquipmentListResponse["data"][number];
export type ProcedureConsumableUsageType = "Single Use" | "Reusable";
export type ProcedureConsumable = ConsumablesListResponse["data"][number] & {
  usageType: ProcedureConsumableUsageType;
  reservedQty: number;
  availableQty: number;
};
type ProcedureConsumablesListResponse = Omit<
  ConsumablesListResponse,
  "data"
> & {
  data: ProcedureConsumable[];
};
export type ProcedureInventorySupplier = SuppliersListResponse["data"][number];
export type ProcedureInventoryPurchaseOrder =
  PurchaseOrdersListResponse["data"][number];
export type ProcedureConsumableStockTransaction =
  ConsumableStockTransactionsResponse["data"][number];
export type ProcedureEquipmentSummary =
  ApiOperationData<"ProcedureInventoryController_getEquipmentSummary">;
export type ProcedureConsumableSummary =
  ApiOperationData<"ProcedureInventoryController_getConsumableSummary">;
export type ProcedureEquipmentLookupItem =
  ApiOperationData<"ProcedureInventoryController_lookupEquipment">[number];
export type ProcedureConsumableLookupItem =
  ApiOperationData<"ProcedureInventoryController_lookupConsumables">[number] & {
    availableQty: number;
    usageType: ProcedureConsumableUsageType;
  };
export type ProcedureSupplierOption =
  ApiOperationData<"ProcedureInventoryController_listSupplierOptions">[number];

export type ProcedureEquipmentPayload =
  ApiOperationRequest<"ProcedureInventoryController_createEquipment">;
export type ProcedureConsumablePayload =
  ApiOperationRequest<"ProcedureInventoryController_createConsumable"> & {
    usageType?: ProcedureConsumableUsageType;
  };
export type ProcedureSupplierPayload =
  ApiOperationRequest<"ProcedureInventoryController_createSupplier">;
export type ProcedurePurchaseOrderPayload =
  ApiOperationRequest<"ProcedureInventoryController_createPurchaseOrder">;
export type ProcedurePurchaseOrderStatusPayload =
  ApiOperationRequest<"ProcedureInventoryController_updatePurchaseOrderStatus">;
export type ProcedurePurchaseOrderReceivePayload =
  ApiOperationRequest<"ProcedureInventoryController_receivePurchaseOrder">;
export type ProcedureEquipmentStatusPayload =
  ApiOperationRequest<"ProcedureInventoryController_updateEquipmentStatus">;
export type ProcedureConsumableStockAdjustmentPayload =
  ApiOperationRequest<"ProcedureInventoryController_createConsumableStockAdjustment">;
export type ProcedureEquipmentMaintenancePayload =
  ApiOperationRequest<"ProcedureInventoryController_addEquipmentMaintenanceLog">;

type ProcedureInventoryExportResponse =
  ApiOperationData<"ProcedureInventoryController_exportEquipment">;
type ProcedureInventoryImportTemplateResponse = ProcedureInventoryExportResponse;

function buildQuery(
  filters: Record<string, string | number | undefined>,
): string {
  const query = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(filters)) {
    const value = String(rawValue ?? "").trim();
    if (!value || value === "all") {
      continue;
    }

    if (key === "status") {
      query.set("filter.status", `$eq:${value}`);
      continue;
    }
    if (key === "category") {
      query.set("filter.category", `$eq:${value}`);
      continue;
    }
    if (key === "departmentId") {
      query.set("filter.departmentId", `$eq:${value}`);
      continue;
    }
    if (key === "branchId") {
      query.set("filter.branchId", `$eq:${value}`);
      continue;
    }
    if (key === "supplierId") {
      query.set("filter.supplierId", `$eq:${value}`);
      continue;
    }
    if (key === "isActive") {
      query.set("filter.isActive", `$eq:${value}`);
      continue;
    }

    query.set(key, value);
  }

  if (!query.has("page")) {
    query.set("page", "1");
  }
  if (!query.has("limit")) {
    query.set("limit", "10");
  }

  return query.toString() ? `?${query.toString()}` : "";
}

function downloadBase64File(
  fileName: string,
  contentType: string,
  base64: string,
) {
  const link = document.createElement("a");
  link.href = `data:${contentType};base64,${base64}`;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

export const procedureInventoryService = {
  async listEquipment(
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureEquipment>(
      `/procedures/inventory/equipment${buildQuery(filters)}`,
      { cache: "no-store" },
    ) as Promise<EquipmentListResponse>;
  },

  async getEquipmentSummary() {
    return clientApi<ProcedureEquipmentSummary>(
      "/procedures/inventory/equipment/summary",
      { cache: "no-store" },
    );
  },

  async lookupEquipment(
    search?: string,
    limit = 10,
  ): Promise<ProcedureEquipmentLookupItem[]> {
    const query = new URLSearchParams();
    if (search?.trim()) {
      query.set("search", search.trim());
    }
    query.set("limit", String(limit));
    return clientApi<ProcedureEquipmentLookupItem[]>(
      `/procedures/inventory/equipment/options?${query.toString()}`,
      { cache: "no-store" },
    );
  },

  async exportEquipment(
    filters: Record<string, string | number | undefined> = {},
  ) {
    const response = await clientApi<ProcedureInventoryExportResponse>(
      `/procedures/inventory/equipment/export${buildQuery(filters)}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async downloadEquipmentImportTemplate(format: "csv" | "xlsx") {
    const response = await clientApi<ProcedureInventoryImportTemplateResponse>(
      `/procedures/inventory/equipment/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async importEquipment(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>("/procedures/inventory/equipment/import", {
      method: "POST",
      body: formData,
    });
  },

  async getEquipmentById(id: string) {
    return clientApi<ProcedureEquipment>(
      `/procedures/inventory/equipment/${id}`,
      {
        cache: "no-store",
      },
    );
  },

  async createEquipment(payload: ProcedureEquipmentPayload) {
    return clientApi<ProcedureEquipment>("/procedures/inventory/equipment", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateEquipment(id: string, payload: ProcedureEquipmentPayload) {
    return clientApi<ProcedureEquipment>(
      `/procedures/inventory/equipment/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  async updateEquipmentStatus(
    id: string,
    payload: ProcedureEquipmentStatusPayload,
  ) {
    return clientApi<ProcedureEquipment>(
      `/procedures/inventory/equipment/${id}/status`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  async deleteEquipment(id: string) {
    return clientApi<ProcedureEquipment>(
      `/procedures/inventory/equipment/${id}`,
      {
        method: "DELETE",
      },
    );
  },

  async listEquipmentMaintenanceLogs(id: string) {
    return clientApi<
      ApiOperationData<"ProcedureInventoryController_listEquipmentMaintenanceLogs">
    >(`/procedures/inventory/equipment/${id}/maintenance-logs`, {
      cache: "no-store",
    });
  },

  async addEquipmentMaintenanceLog(
    id: string,
    payload: ProcedureEquipmentMaintenancePayload,
  ) {
    return clientApi<
      ApiOperationData<"ProcedureInventoryController_addEquipmentMaintenanceLog">
    >(`/procedures/inventory/equipment/${id}/maintenance-logs`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async listConsumables(
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureConsumable>(
      `/procedures/inventory/consumables${buildQuery(filters)}`,
      { cache: "no-store" },
    ) as Promise<ProcedureConsumablesListResponse>;
  },

  async getConsumableSummary() {
    return clientApi<ProcedureConsumableSummary>(
      "/procedures/inventory/consumables/summary",
      { cache: "no-store" },
    );
  },

  async lookupConsumables(
    search?: string,
    limit = 10,
  ): Promise<ProcedureConsumableLookupItem[]> {
    const query = new URLSearchParams();
    if (search?.trim()) {
      query.set("search", search.trim());
    }
    query.set("limit", String(limit));
    return clientApi<ProcedureConsumableLookupItem[]>(
      `/procedures/inventory/consumables/options?${query.toString()}`,
      { cache: "no-store" },
    );
  },

  async exportConsumables(
    filters: Record<string, string | number | undefined> = {},
  ) {
    const response = await clientApi<ProcedureInventoryExportResponse>(
      `/procedures/inventory/consumables/export${buildQuery(filters)}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async downloadConsumableImportTemplate(format: "csv" | "xlsx") {
    const response = await clientApi<ProcedureInventoryImportTemplateResponse>(
      `/procedures/inventory/consumables/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async importConsumables(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>(
      "/procedures/inventory/consumables/import",
      {
        method: "POST",
        body: formData,
      },
    );
  },

  async getConsumableById(id: string) {
    return clientApi<ProcedureConsumable>(
      `/procedures/inventory/consumables/${id}`,
      {
        cache: "no-store",
      },
    );
  },

  async createConsumable(payload: ProcedureConsumablePayload) {
    return clientApi<ProcedureConsumable>("/procedures/inventory/consumables", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateConsumable(id: string, payload: ProcedureConsumablePayload) {
    return clientApi<ProcedureConsumable>(
      `/procedures/inventory/consumables/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  async deleteConsumable(id: string) {
    return clientApi<ProcedureConsumable>(
      `/procedures/inventory/consumables/${id}`,
      {
        method: "DELETE",
      },
    );
  },

  async listConsumableStockTransactions(
    id: string,
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureConsumableStockTransaction>(
      `/procedures/inventory/consumables/${id}/stock-transactions${buildQuery(
        filters,
      )}`,
      { cache: "no-store" },
    ) as Promise<ConsumableStockTransactionsResponse>;
  },

  async createConsumableStockAdjustment(
    id: string,
    payload: ProcedureConsumableStockAdjustmentPayload,
  ) {
    return clientApi<ProcedureConsumableStockTransaction>(
      `/procedures/inventory/consumables/${id}/stock-adjustments`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  async listSuppliers(
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureInventorySupplier>(
      `/procedures/inventory/suppliers${buildQuery(filters)}`,
      { cache: "no-store" },
    ) as Promise<SuppliersListResponse>;
  },

  async listSupplierOptions(search?: string) {
    const query = new URLSearchParams();
    if (search?.trim()) {
      query.set("search", search.trim());
    }
    return clientApi<ProcedureSupplierOption[]>(
      `/procedures/inventory/suppliers/options${
        query.toString() ? `?${query.toString()}` : ""
      }`,
      { cache: "no-store" },
    );
  },

  async exportSuppliers(
    filters: Record<string, string | number | undefined> = {},
  ) {
    const response = await clientApi<ProcedureInventoryExportResponse>(
      `/procedures/inventory/suppliers/export${buildQuery(filters)}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async downloadSupplierImportTemplate(format: "csv" | "xlsx") {
    const response = await clientApi<ProcedureInventoryImportTemplateResponse>(
      `/procedures/inventory/suppliers/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async importSuppliers(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>("/procedures/inventory/suppliers/import", {
      method: "POST",
      body: formData,
    });
  },

  async getSupplierById(id: string) {
    return clientApi<ProcedureInventorySupplier>(
      `/procedures/inventory/suppliers/${id}`,
      { cache: "no-store" },
    );
  },

  async createSupplier(payload: ProcedureSupplierPayload) {
    return clientApi<ProcedureInventorySupplier>(
      "/procedures/inventory/suppliers",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  async updateSupplier(id: string, payload: ProcedureSupplierPayload) {
    return clientApi<ProcedureInventorySupplier>(
      `/procedures/inventory/suppliers/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  async deleteSupplier(id: string) {
    return clientApi<ProcedureInventorySupplier>(
      `/procedures/inventory/suppliers/${id}`,
      {
        method: "DELETE",
      },
    );
  },

  async listPurchaseOrders(
    filters: Record<string, string | number | undefined> = {},
  ) {
    return clientPaginatedApi<ProcedureInventoryPurchaseOrder>(
      `/procedures/inventory/purchase-orders${buildQuery(filters)}`,
      { cache: "no-store" },
    ) as Promise<PurchaseOrdersListResponse>;
  },

  async getPurchaseOrderById(id: string) {
    return clientApi<ProcedureInventoryPurchaseOrder>(
      `/procedures/inventory/purchase-orders/${id}`,
      { cache: "no-store" },
    );
  },

  async createPurchaseOrder(payload: ProcedurePurchaseOrderPayload) {
    return clientApi<ProcedureInventoryPurchaseOrder>(
      "/procedures/inventory/purchase-orders",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  async updatePurchaseOrder(
    id: string,
    payload: ProcedurePurchaseOrderPayload,
  ) {
    return clientApi<ProcedureInventoryPurchaseOrder>(
      `/procedures/inventory/purchase-orders/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  async updatePurchaseOrderStatus(
    id: string,
    payload: ProcedurePurchaseOrderStatusPayload,
  ) {
    return clientApi<ProcedureInventoryPurchaseOrder>(
      `/procedures/inventory/purchase-orders/${id}/status`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  async receivePurchaseOrder(
    id: string,
    payload: ProcedurePurchaseOrderReceivePayload,
  ) {
    return clientApi<ProcedureInventoryPurchaseOrder>(
      `/procedures/inventory/purchase-orders/${id}/receive`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },
};
