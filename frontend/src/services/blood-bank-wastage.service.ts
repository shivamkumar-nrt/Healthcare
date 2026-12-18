import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { ApiOperationRequest } from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";

/**
 * Hand-written: the generated schema types nullable fields without an explicit
 * type as `Record<string, never>`, which cannot be rendered or compared.
 * Mirrors the response DTO in the backend blood-bank module.
 */
export interface BloodBankWastage {
  id: string;
  wastageNumber: string;
  componentId: string | null;
  unitId: string | null;
  bloodBankId: string;
  componentCode: string;
  bloodGroup: string;
  volumeMl: number | null;
  reasonCode: string;
  wastedAt: string;
  reportedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  disposalId: string | null;
  status: string;
  remarks: string | null;
}

export type BloodBankWastageDetail = BloodBankWastage;
export type BloodBankWastageCreatePayload =
  ApiOperationRequest<"BloodBankWastageController_create">;

const post = <T>(path: string, body?: unknown) =>
  clientApi<T>(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const bloodBankWastageService = {
  /** Plain query keys (`status=`, `reasonCode=`, `wastedFrom=`). */
  list(query: string): Promise<PaginatedData<BloodBankWastage>> {
    return clientPaginatedApi<BloodBankWastage>(
      withQuery(ApiEndpoints.BloodBank.Wastage, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankWastageDetail> {
    return clientApi<BloodBankWastageDetail>(
      ApiEndpoints.BloodBank.WastageById(id),
      { cache: "no-store" },
    );
  },
  create(payload: BloodBankWastageCreatePayload): Promise<BloodBankWastage> {
    return post(ApiEndpoints.BloodBank.Wastage, payload);
  },
  approve(id: string): Promise<BloodBankWastage> {
    return post(ApiEndpoints.BloodBank.WastageAction(id, "approve"));
  },
  reject(id: string, reason: string): Promise<BloodBankWastage> {
    return post(ApiEndpoints.BloodBank.WastageAction(id, "reject"), { reason });
  },
};
