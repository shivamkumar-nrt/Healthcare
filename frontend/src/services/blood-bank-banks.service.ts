import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { ApiEndpoints } from "@/config/api";
import type { PaginatedData } from "@/types/api";
import type { BankPayload, StorageLevel } from "@/components/tenant/features/blood-bank/banks.validation";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";

/**
 * Hand-written: the generated schema types every nullable column as
 * `Record<string, never> | null`, which cannot be assigned from or to real values.
 */
export type BloodBankActiveStatus = "ACTIVE" | "INACTIVE";

export interface BloodBankBank {
  id: string;
  branchId: string | null;
  code: string;
  name: string;
  licenseNumber: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  contactNumber: string | null;
  email: string | null;
  operatingHours: string | null;
  responsibleOfficer: string | null;
  status: BloodBankActiveStatus;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export type BloodBankBankUpdatePayload = Partial<BankPayload>;
export type BloodBankBankCreatePayload = BankPayload;

export interface BloodBankStorageLocation {
  id: string;
  bloodBankId: string;
  parentId: string | null;
  level: StorageLevel;
  code: string;
  name: string;
  status: BloodBankActiveStatus;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface BloodBankStorageCreatePayload {
  bloodBankId: string;
  level: StorageLevel;
  parentId: string | null;
  name: string;
}

export interface BloodBankStorageUpdatePayload {
  name?: string;
}

const { BloodBank: Api } = ApiEndpoints;
const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const bloodBankBanksService = {
  list: (query: string) =>
    clientPaginatedApi<BloodBankBank>(withQuery(Api.Banks, query), {
      cache: "no-store",
    }),
  get: (id: string) =>
    clientApi<BloodBankBank>(Api.BankById(id), { cache: "no-store" }),
  create: (payload: BloodBankBankCreatePayload) =>
    clientApi<BloodBankBank>(Api.Banks, json("POST", payload)),
  update: (id: string, payload: BloodBankBankUpdatePayload) =>
    clientApi<BloodBankBank>(Api.BankById(id), json("PATCH", payload)),
  setStatus: (id: string, status: BloodBankActiveStatus) =>
    clientApi<BloodBankBank>(Api.BankStatus(id), json("PATCH", { status })),
  remove: (id: string) =>
    clientApi<null>(Api.BankById(id), { method: "DELETE" }),

  /** One page of the bank's locations, ordered by code; the tree is built from all pages. */
  listStorage: (query: string): Promise<PaginatedData<BloodBankStorageLocation>> =>
    clientPaginatedApi<BloodBankStorageLocation>(
      withQuery(Api.StorageLocations, query),
      { cache: "no-store" },
    ),
  createStorage: (payload: BloodBankStorageCreatePayload) =>
    clientApi<BloodBankStorageLocation>(
      Api.StorageLocations,
      json("POST", payload),
    ),
  updateStorage: (id: string, payload: BloodBankStorageUpdatePayload) =>
    clientApi<BloodBankStorageLocation>(
      Api.StorageLocationById(id),
      json("PATCH", payload),
    ),
  setStorageStatus: (id: string, status: BloodBankActiveStatus) =>
    clientApi<BloodBankStorageLocation>(
      Api.StorageLocationStatus(id),
      json("PATCH", { status }),
    ),
};
