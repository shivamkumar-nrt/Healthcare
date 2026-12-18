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
export interface BloodBankTransferItem {
  id: string;
  componentId: string;
  componentNumber: string | null;
  componentCode: string | null;
  bloodGroup: string | null;
  expiresAt: string | null;
  componentStatus: string | null;
  statusBeforeDispatch: string | null;
  receivedAt: string | null;
}

export interface BloodBankTransfer {
  id: string;
  transferNumber: string;
  sourceBloodBankId: string;
  destinationBloodBankId: string;
  status: string;
  reason: string | null;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  dispatchedByUserId: string | null;
  dispatchedAt: string | null;
  receivedByUserId: string | null;
  receivedAt: string | null;
  decisionReason: string | null;
  remarks: string | null;
  createdAt: string;
  items: BloodBankTransferItem[];
}

export type BloodBankTransferCreatePayload =
  ApiOperationRequest<"BloodBankTransfersController_create">;
export type BloodBankTransferUpdatePayload =
  ApiOperationRequest<"BloodBankTransfersController_update">;
export type BloodBankTransferReceivePayload =
  ApiOperationRequest<"BloodBankTransfersController_receive">;
export type BloodBankTransferDetail = BloodBankTransfer;

const post = <T>(path: string, body?: unknown) =>
  clientApi<T>(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const bloodBankTransfersService = {
  /** The list takes plain query keys (`status=`, `from=`), not `filter.*`. */
  list(query: string): Promise<PaginatedData<BloodBankTransfer>> {
    return clientPaginatedApi<BloodBankTransfer>(
      withQuery(ApiEndpoints.BloodBank.Transfers, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankTransferDetail> {
    return clientApi<BloodBankTransferDetail>(
      ApiEndpoints.BloodBank.TransferById(id),
      { cache: "no-store" },
    );
  },
  create(payload: BloodBankTransferCreatePayload): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.Transfers, payload);
  },
  update(
    id: string,
    payload: BloodBankTransferUpdatePayload,
  ): Promise<BloodBankTransfer> {
    return clientApi<BloodBankTransfer>(ApiEndpoints.BloodBank.TransferById(id), {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  request(id: string): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.TransferAction(id, "request"));
  },
  approve(id: string, remarks?: string): Promise<BloodBankTransfer> {
    return post(
      ApiEndpoints.BloodBank.TransferAction(id, "approve"),
      remarks ? { remarks } : {},
    );
  },
  reject(id: string, reason: string): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.TransferAction(id, "reject"), { reason });
  },
  dispatch(id: string): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.TransferAction(id, "dispatch"));
  },
  markInTransit(id: string): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.TransferAction(id, "in-transit"));
  },
  receive(
    id: string,
    payload: BloodBankTransferReceivePayload,
  ): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.TransferAction(id, "receive"), payload);
  },
  cancel(id: string): Promise<BloodBankTransfer> {
    return post(ApiEndpoints.BloodBank.TransferAction(id, "cancel"));
  },
};
