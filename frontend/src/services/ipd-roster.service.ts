"use client";

import { clientApi } from "@/lib/client-api";

export const IPD_SHIFTS = ["Morning", "Evening", "Night"] as const;
export type RosterShift = (typeof IPD_SHIFTS)[number];

export const IPD_DUTY_ROLES = ["Incharge", "Staff"] as const;
export type DutyRole = (typeof IPD_DUTY_ROLES)[number];

export interface NurseShift {
  id: string;
  wardId: string;
  wardName: string;
  nurseUserId: string;
  nurseName: string;
  shiftDate: string;
  shift: RosterShift;
  dutyRole: DutyRole;
  note: string | null;
  assignedByName: string;
}

export interface ShiftGap {
  shiftDate: string;
  shift: RosterShift;
}

export interface Roster {
  from: string;
  to: string;
  shifts: NurseShift[];
  unstaffed: ShiftGap[];
}

export interface OnDuty {
  shiftDate: string;
  shift: RosterShift;
  nurses: NurseShift[];
  handoversWritten: number;
}

export interface StationStockLine {
  medicineId: string;
  medicineName: string;
  quantity: number;
  reorderLevel: number | null;
  low: boolean;
}

export interface StationStock {
  wardId: string;
  wardName: string;
  storeId: string | null;
  storeName: string | null;
  lines: StationStockLine[];
  lowCount: number;
}

export interface AssignShiftPayload {
  wardId: string;
  nurseUserId: string;
  shiftDate: string;
  shift: RosterShift;
  dutyRole?: DutyRole;
  note?: string;
}

const query = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : "";
};

export const ipdRosterService = {
  roster: (filters: { wardId?: string; from?: string; to?: string }) =>
    clientApi<Roster>(`/ipd/roster${query(filters)}`, { cache: "no-store" }),

  onDuty: (wardId: string) =>
    clientApi<OnDuty>(`/ipd/wards/${wardId}/on-duty`, { cache: "no-store" }),

  assign: (payload: AssignShiftPayload) =>
    clientApi<NurseShift>("/ipd/roster", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  unassign: (id: string) =>
    clientApi<null>(`/ipd/roster/${id}`, { method: "DELETE" }),

  stationStock: (wardId: string) =>
    clientApi<StationStock>(`/ipd/wards/${wardId}/station-stock`, {
      cache: "no-store",
    }),
};
