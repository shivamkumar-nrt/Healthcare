import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import { fileManagerService } from "@/services/file-manager.service";
import type { ApiOperationRequest } from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";

/**
 * Hand-written: the generated schema types nullable fields without an explicit
 * type as `Record<string, never>`, which cannot be rendered or compared.
 * Mirrors the response DTO in the backend blood-bank module.
 */
export interface BloodBankDisposal {
  id: string;
  disposalNumber: string;
  componentId: string | null;
  componentNumber: string | null;
  componentCode: string | null;
  unitId: string;
  unitNumber: string | null;
  bloodBankId: string;
  bloodGroup: string;
  reasonCode: string;
  category: string | null;
  previousStatus: string;
  status: string;
  requestedByUserId: string;
  requestedAt: string;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  disposedByUserId: string | null;
  disposedAt: string | null;
  decisionReason: string | null;
  remarks: string | null;
  supportingFileId: string | null;
}

export interface BloodBankDisposalTimelineEntry {
  source: "EVENT" | "DISPOSAL";
  type: string;
  at: string;
  actorUserId: string | null;
  fromStatus: string | null;
  toStatus: string | null;
}

export interface BloodBankDisposalDetail extends BloodBankDisposal {
  timeline: BloodBankDisposalTimelineEntry[];
}
export type BloodBankDisposalCreatePayload =
  ApiOperationRequest<"BloodBankDisposalController_create">;

const post = <T>(path: string, body?: unknown) =>
  clientApi<T>(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const bloodBankDisposalService = {
  /** Plain query keys (`status=`, `reasonCode=`, `requestedFrom=`). */
  list(query: string): Promise<PaginatedData<BloodBankDisposal>> {
    return clientPaginatedApi<BloodBankDisposal>(
      withQuery(ApiEndpoints.BloodBank.Disposals, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankDisposalDetail> {
    return clientApi<BloodBankDisposalDetail>(
      ApiEndpoints.BloodBank.DisposalById(id),
      { cache: "no-store" },
    );
  },
  create(payload: BloodBankDisposalCreatePayload): Promise<BloodBankDisposal> {
    return post(ApiEndpoints.BloodBank.Disposals, payload);
  },
  review(id: string): Promise<BloodBankDisposal> {
    return post(ApiEndpoints.BloodBank.DisposalAction(id, "review"));
  },
  approve(id: string, remarks?: string): Promise<BloodBankDisposal> {
    return post(
      ApiEndpoints.BloodBank.DisposalAction(id, "approve"),
      remarks ? { remarks } : {},
    );
  },
  reject(id: string, reason: string): Promise<BloodBankDisposal> {
    return post(ApiEndpoints.BloodBank.DisposalAction(id, "reject"), { reason });
  },
  execute(id: string): Promise<BloodBankDisposal> {
    return post(ApiEndpoints.BloodBank.DisposalAction(id, "execute"));
  },
  cancel(id: string): Promise<BloodBankDisposal> {
    return post(ApiEndpoints.BloodBank.DisposalAction(id, "cancel"));
  },
  /**
   * The supporting document lives in the file manager, which has no lookup by id,
   * so the id is resolved against the file list. Returns null when it is not found
   * (deleted, or not visible to this user).
   */
  async resolveSupportingFileUrl(fileId: string): Promise<string | null> {
    const { files } = await fileManagerService.listItems({ includeAll: true });
    return files.find((file) => file.id === fileId)?.url ?? null;
  },
};
