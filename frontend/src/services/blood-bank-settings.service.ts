import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { ApiEndpoints } from "@/config/api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";

/**
 * Hand-written: the generated schema types every nullable field as
 * `Record<string, never> | null`, which cannot be assigned from or to real values.
 */
export interface BloodBankSettings {
  nearExpiryHours: number | null;
  criticalStockThreshold: number | null;
  reservationExpiryHours: number | null;
  assessmentValidityHours: number | null;
  requiredScreeningTestTypes: string[];
  requiredUnitTestTypes: string[];
  compatibilityMatrix: Record<string, string[]> | null;
  disposalRequireDistinctApprover: boolean;
  disposalRequireDistinctDisposer: boolean;
  unitNumberPrefix: string;
}
export type BloodBankSettingsPayload = Partial<BloodBankSettings>;

export interface BloodBankMaster {
  id: string;
  type: string;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
export interface BloodBankMasterCreatePayload {
  type: string;
  name: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
  config?: Record<string, unknown>;
}
export type BloodBankMasterUpdatePayload = Partial<
  Omit<BloodBankMasterCreatePayload, "type">
>;

export type IntervalUnit = "DAYS" | "WEEKS" | "MONTHS";
export interface BloodBankDonationRule {
  id: string;
  bloodBankId: string | null;
  name: string;
  donationType: string | null;
  intervalValue: number;
  intervalUnit: IntervalUnit;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface BloodBankDonationRuleCreatePayload {
  name: string;
  bloodBankId?: string | null;
  donationType?: string | null;
  intervalValue: number;
  intervalUnit: IntervalUnit;
  effectiveFrom: string;
  effectiveTo?: string | null;
  isActive?: boolean;
}
export type BloodBankDonationRuleUpdatePayload = Partial<
  Omit<BloodBankDonationRuleCreatePayload, "isActive">
>;

const { BloodBank: Api } = ApiEndpoints;
const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const bloodBankSettingsService = {
  getSettings: () =>
    clientApi<BloodBankSettings>(Api.Settings, { cache: "no-store" }),
  updateSettings: (payload: BloodBankSettingsPayload) =>
    clientApi<BloodBankSettings>(Api.Settings, json("PUT", payload)),

  listMasters: (query: string) =>
    clientPaginatedApi<BloodBankMaster>(withQuery(Api.Masters, query), {
      cache: "no-store",
    }),
  createMaster: (payload: BloodBankMasterCreatePayload) =>
    clientApi<BloodBankMaster>(Api.Masters, json("POST", payload)),
  updateMaster: (id: string, payload: BloodBankMasterUpdatePayload) =>
    clientApi<BloodBankMaster>(Api.MasterById(id), json("PATCH", payload)),
  removeMaster: (id: string) =>
    clientApi<null>(Api.MasterById(id), { method: "DELETE" }),

  listDonationRules: (query: string) =>
    clientPaginatedApi<BloodBankDonationRule>(
      withQuery(Api.DonationRules, query),
      { cache: "no-store" },
    ),
  createDonationRule: (payload: BloodBankDonationRuleCreatePayload) =>
    clientApi<BloodBankDonationRule>(Api.DonationRules, json("POST", payload)),
  updateDonationRule: (id: string, payload: BloodBankDonationRuleUpdatePayload) =>
    clientApi<BloodBankDonationRule>(
      Api.DonationRuleById(id),
      json("PATCH", payload),
    ),
  setDonationRuleActive: (id: string, isActive: boolean) =>
    clientApi<BloodBankDonationRule>(
      Api.DonationRuleStatus(id),
      json("PATCH", { isActive }),
    ),
};
