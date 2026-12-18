import { clientApi } from "@/lib/client-api";

/**
 * Administration → Pharmacy: who runs the hospital's pharmacy.
 *
 * - `off`: no pharmacy.
 * - `internal`: the hospital runs it, with its own Pharmacy Admin and staff.
 * - `external`: an outside operator runs it on its own books.
 *
 * Set hospital-wide, and overridable per branch.
 */
export type PharmacyMode = "off" | "internal" | "external";

export interface PharmacyOperator {
  id: string;
  name: string;
  status: "active" | "suspended" | string;
  suspendedAt: string | null;
  exportClosesAt: string | null;
  hostBranchId: string | null;
  hostBranchName: string | null;
  admin: { name: string | null; email: string | null; phone: string | null } | null;
  staffCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BranchPharmacyRow {
  branchId: string;
  branchName: string;
  isPrimary: boolean;
  /** Null follows the hospital-wide setting. */
  mode: PharmacyMode | null;
  operatorId: string | null;
  effectiveMode: PharmacyMode;
  effectiveOperatorId: string | null;
}

export interface PharmacyManagement {
  /**
   * False for a branch admin: the server lists only their own branches and
   * the operators linked to them, and leaves the hospital-wide setting alone.
   */
  canManageHospitalWide: boolean;
  global: { mode: PharmacyMode; operatorId: string | null };
  branches: BranchPharmacyRow[];
  operators: PharmacyOperator[];
}

export interface UpdatePharmacyManagementPayload {
  global: { mode: PharmacyMode; operatorId?: string | null };
  branches: Array<{
    branchId: string;
    mode: PharmacyMode | null;
    operatorId?: string | null;
  }>;
}

export interface CreatePharmacyOperatorPayload {
  name: string;
  hostBranchId: string;
  gstin?: string;
  drugLicense20?: string;
  drugLicense21?: string;
  adminName: string;
  adminEmail: string;
  adminPhone?: string;
  adminPassword: string;
  copyMedicineCatalogue?: boolean;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
  cache: "no-store",
});

export const pharmacyManagementService = {
  get: () =>
    clientApi<PharmacyManagement>("/pharmacy-management", { cache: "no-store" }),
  update: (payload: UpdatePharmacyManagementPayload) =>
    clientApi<PharmacyManagement>("/pharmacy-management", json("PUT", payload)),
  createOperator: (payload: CreatePharmacyOperatorPayload) =>
    clientApi<PharmacyOperator>("/pharmacy-operators", json("POST", payload)),
  suspendOperator: (operatorId: string) =>
    clientApi<PharmacyOperator>(
      `/pharmacy-operators/${encodeURIComponent(operatorId)}/suspend`,
      json("POST", {}),
    ),
  reactivateOperator: (operatorId: string) =>
    clientApi<PharmacyOperator>(
      `/pharmacy-operators/${encodeURIComponent(operatorId)}/reactivate`,
      json("POST", {}),
    ),
};

/**
 * The setting as the screen edits it, turned into the save request:
 * `inherit` (Same as hospital-wide) is sent as null, and an operator only
 * travels with `external`.
 */
export type BranchModeChoice = PharmacyMode | "inherit";

export function buildPharmacyManagementPayload(
  global: { mode: PharmacyMode; operatorId: string | null },
  branches: Array<{
    branchId: string;
    choice: BranchModeChoice;
    operatorId: string | null;
  }>,
): UpdatePharmacyManagementPayload {
  return {
    global: {
      mode: global.mode,
      operatorId: global.mode === "external" ? global.operatorId : null,
    },
    branches: branches.map((row) => {
      const mode = row.choice === "inherit" ? null : row.choice;
      return {
        branchId: row.branchId,
        mode,
        operatorId: mode === "external" ? row.operatorId : null,
      };
    }),
  };
}

/** Why the setting cannot be saved as it stands, or null. */
export function pharmacyManagementProblem(
  payload: UpdatePharmacyManagementPayload,
  branchNames: ReadonlyMap<string, string>,
): string | null {
  if (payload.global.mode === "external" && !payload.global.operatorId) {
    return "Choose the outside operator who runs the pharmacy hospital-wide.";
  }
  for (const row of payload.branches) {
    if (row.mode === "external" && !row.operatorId) {
      return `Choose the outside operator for ${branchNames.get(row.branchId) ?? "a branch"}.`;
    }
  }
  return null;
}
