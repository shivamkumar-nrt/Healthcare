import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { SimpleImportResult } from "@/components/tenant/features/imports/SimpleImportDialog";
import type { PaginatedData } from "@/types/api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

/*
 * Value lists only. A room's floor and building are real Hospital
 * Infrastructure records, not names in a list, so they are not categories here
 * any more - see hospitalInfrastructureService.
 */
export type ProcedureRoomMasterCategory =
  | "room_type"
  | "room_feature"
  | "room_status"
  | "equipment_status"
  | "bed_category"
  | "bed_feature";

export type ProcedureRoomMasterOption =
  ApiOperationPaginated<"TenantProcedureRoomsController_listMasterOptions">["data"][number];
export type ProcedureRoomMasterOptions =
  ApiOperationData<"TenantProcedureRoomsController_getMasterOptions">;
export type ProcedureRoomMasterPayload =
  ApiOperationRequest<"TenantProcedureRoomsController_createMasterOption">;

type ImportTemplateResponse = {
  fileName: string;
  contentType: string;
  base64: string;
};

function downloadBase64File(response: ImportTemplateResponse) {
  const link = document.createElement("a");
  link.href = `data:${response.contentType};base64,${response.base64}`;
  link.download = response.fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

export type ProcedureRoomMasterListInput = {
  search?: string;
  status?: "all" | "Active" | "Inactive";
  page?: number;
  pageSize?: number;
  sort?: {
    field: "name" | "sortOrder" | "isActive" | "createdAt" | "updatedAt";
    direction: "ASC" | "DESC";
  };
};

export function buildProcedureRoomMasterListQuery(
  input: ProcedureRoomMasterListInput = {},
) {
  const query = new URLSearchParams();

  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.isActive", `$eq:${input.status === "Active"}`);
  }
  if (input.page) {
    query.set("page", String(input.page));
  }
  if (input.pageSize) {
    query.set("limit", String(input.pageSize));
  }
  if (input.sort) {
    query.set("sortBy", `${input.sort.field}:${input.sort.direction}`);
  }

  const search = query.toString();
  return search ? `?${search}` : "";
}

export const procedureRoomMastersService = {
  listOptions: (
    category: ProcedureRoomMasterCategory,
    input: ProcedureRoomMasterListInput = {},
  ): Promise<PaginatedData<ProcedureRoomMasterOption>> =>
    clientPaginatedApi<ProcedureRoomMasterOption>(
      `/procedures/rooms/masters/${category}${buildProcedureRoomMasterListQuery(
        input,
      )}`,
      { cache: "no-store" },
    ),

  getOptions: (): Promise<ProcedureRoomMasterOptions> =>
    clientApi<ProcedureRoomMasterOptions>("/procedures/rooms/masters/options", {
      cache: "no-store",
    }),

  createOption: (
    category: ProcedureRoomMasterCategory,
    payload: ProcedureRoomMasterPayload,
  ): Promise<ProcedureRoomMasterOption> =>
    clientApi<ProcedureRoomMasterOption>(
      `/procedures/rooms/masters/${category}`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  updateOption: (
    category: ProcedureRoomMasterCategory,
    id: string,
    payload: ProcedureRoomMasterPayload,
  ): Promise<ProcedureRoomMasterOption> =>
    clientApi<ProcedureRoomMasterOption>(
      `/procedures/rooms/masters/${category}/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    ),

  deleteOption: (
    category: ProcedureRoomMasterCategory,
    id: string,
  ): Promise<ProcedureRoomMasterOption> =>
    clientApi<ProcedureRoomMasterOption>(
      `/procedures/rooms/masters/${category}/${id}`,
      { method: "DELETE" },
    ),

  downloadImportTemplate: async (
    category: ProcedureRoomMasterCategory,
    format: "csv" | "xlsx" = "csv",
  ) => {
    const response = await clientApi<ImportTemplateResponse>(
      `/procedures/rooms/masters/${category}/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(response);
  },

  importOptions: async (
    category: ProcedureRoomMasterCategory,
    file: File,
  ): Promise<SimpleImportResult> => {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>(
      `/procedures/rooms/masters/${category}/import`,
      {
        method: "POST",
        body: formData,
      },
    );
  },
};
