import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { ApiOperationData } from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";

/**
 * Hand-written: the generated schema types nullable fields without an explicit
 * type as `Record<string, never>`, which cannot be rendered or compared.
 * Mirrors the response DTO in the backend blood-bank module.
 */
export interface BloodBankExpiryComponent {
  id: string;
  componentNumber: string;
  componentCode: string;
  unitId: string;
  bloodBankId: string;
  bloodGroup: string;
  status: string;
  volumeMl: number | null;
  expiresAt: string;
  /** Negative once the component is past its expiry. */
  hoursToExpiry: number;
}

export interface BloodBankExpiryEvent {
  id: string;
  componentId: string;
  unitId: string;
  bloodBankId: string;
  eventType: string;
  previousStatus: string | null;
  newStatus: string | null;
  expiresAt: string;
  occurredAt: string;
  actorUserId: string | null;
  reason: string | null;
}

export type BloodBankExpiryRunResult =
  ApiOperationData<"BloodBankExpiryController_run">;

export const bloodBankExpiryService = {
  /** Plain query keys (`bloodBankId=`, `bloodGroup=`, `componentCode=`). */
  listNear(query: string): Promise<PaginatedData<BloodBankExpiryComponent>> {
    return clientPaginatedApi<BloodBankExpiryComponent>(
      withQuery(ApiEndpoints.BloodBank.ExpiryNear, query),
      { cache: "no-store" },
    );
  },
  listExpired(query: string): Promise<PaginatedData<BloodBankExpiryComponent>> {
    return clientPaginatedApi<BloodBankExpiryComponent>(
      withQuery(ApiEndpoints.BloodBank.ExpiryExpired, query),
      { cache: "no-store" },
    );
  },
  listDisposalQueue(
    query: string,
  ): Promise<PaginatedData<BloodBankExpiryComponent>> {
    return clientPaginatedApi<BloodBankExpiryComponent>(
      withQuery(ApiEndpoints.BloodBank.ExpiryDisposalQueue, query),
      { cache: "no-store" },
    );
  },
  listEvents(query: string): Promise<PaginatedData<BloodBankExpiryEvent>> {
    return clientPaginatedApi<BloodBankExpiryEvent>(
      withQuery(ApiEndpoints.BloodBank.ExpiryEvents, query),
      { cache: "no-store" },
    );
  },
  run(): Promise<BloodBankExpiryRunResult> {
    return clientApi<BloodBankExpiryRunResult>(ApiEndpoints.BloodBank.ExpiryRun, {
      method: "POST",
    });
  },
};
