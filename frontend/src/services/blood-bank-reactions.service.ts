import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";

export type BloodBankReactionStatus =
  | "REPORTED"
  | "UNDER_INVESTIGATION"
  | "RESOLVED";

// Restated because the generated type models nullable columns as `Record<string, never> | null`.
export interface BloodBankReaction {
  id: string;
  reactionNumber: string;
  transfusionId: string;
  patientId: string;
  unitId: string;
  occurredAt: string;
  category: string | null;
  reportedByUserId: string;
  notes: string | null;
  investigationStatus: BloodBankReactionStatus;
  resolution: string | null;
}

export interface BloodBankReactionPayload {
  transfusionId: string;
  occurredAt: string;
  category?: string;
  notes?: string;
}

export interface BloodBankReactionUpdatePayload {
  investigationStatus?: BloodBankReactionStatus;
  resolution?: string;
}

export const bloodBankReactionsService = {
  list(query: string): Promise<PaginatedData<BloodBankReaction>> {
    return clientPaginatedApi<BloodBankReaction>(
      withQuery(ApiEndpoints.BloodBank.Reactions, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankReaction> {
    return clientApi<BloodBankReaction>(ApiEndpoints.BloodBank.ReactionById(id), {
      cache: "no-store",
    });
  },
  create(payload: BloodBankReactionPayload): Promise<BloodBankReaction> {
    return clientApi<BloodBankReaction>(ApiEndpoints.BloodBank.Reactions, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  update(
    id: string,
    payload: BloodBankReactionUpdatePayload,
  ): Promise<BloodBankReaction> {
    return clientApi<BloodBankReaction>(ApiEndpoints.BloodBank.ReactionById(id), {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
};
