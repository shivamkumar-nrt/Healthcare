import { clientApi } from "@/lib/client-api";

export type RoleChangeRequestStatus = "Pending" | "Approved" | "Rejected";

export interface RoleChangeRequestItem {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  currentRoleName: string | null;
  requestedRoleId: string;
  requestedRoleName: string;
  reason: string;
  status: RoleChangeRequestStatus;
  createdAt: string;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface MyRoleChangeStatus {
  /** False for the clinic owner, whose role never changes. */
  canRequest: boolean;
  latest: RoleChangeRequestItem | null;
}

export interface RequestableRole {
  id: string;
  name: string;
}

/**
 * Nobody changes their own role: they ask here, and a Director approves
 * (assigning it) or rejects with a reason.
 */
export const roleChangeRequestsService = {
  getMine: () =>
    clientApi<MyRoleChangeStatus>("/role-change-requests/mine", {
      cache: "no-store",
    }),

  listRequestableRoles: () =>
    clientApi<RequestableRole[]>("/role-change-requests/roles", {
      cache: "no-store",
    }),

  create: (payload: { requestedRoleId: string; reason: string }) =>
    clientApi<RoleChangeRequestItem>("/role-change-requests", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  /** Directors only. */
  list: (status?: RoleChangeRequestStatus) =>
    clientApi<RoleChangeRequestItem[]>(
      `/role-change-requests${status ? `?status=${status}` : ""}`,
      { cache: "no-store" },
    ),

  approve: (id: string, note?: string) =>
    clientApi<RoleChangeRequestItem>(`/role-change-requests/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(note ? { note } : {}),
    }),

  reject: (id: string, note: string) =>
    clientApi<RoleChangeRequestItem>(`/role-change-requests/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
};
