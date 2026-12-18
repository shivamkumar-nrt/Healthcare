"use client";

import { useEffect, useMemo, useState } from "react";
import {
  bloodBankLookupService,
  type BloodBankMasterType,
} from "@/services/blood-bank-donors.service";
import { bloodBankInventoryService } from "@/services/blood-bank-inventory.service";
import { bloodBankRequestsService } from "@/services/blood-bank-requests.service";

// Cross-matches, reservations and issues only carry ids. The visible labels
// (request number, component number, group) are resolved per visible row from
// the owning record; results are cached for the session because the numbers
// never change. A record the user cannot read resolves to null and shows "—".

export interface FlowRequestLabel {
  requestNumber: string;
  bloodGroup: string;
  componentCode: string;
  quantity: number;
  fulfilledQuantity: number;
  status: string;
}

export interface FlowComponentLabel {
  componentNumber: string;
  bloodGroup: string;
  componentCode: string;
  expiresAt: string;
}

const requestCache = new Map<string, Promise<FlowRequestLabel | null>>();
const componentCache = new Map<string, Promise<FlowComponentLabel | null>>();

function resolveRequest(id: string): Promise<FlowRequestLabel | null> {
  let hit = requestCache.get(id);
  if (!hit) {
    hit = bloodBankRequestsService
      .get(id)
      .then((request) => ({
        requestNumber: request.requestNumber,
        bloodGroup: request.bloodGroup,
        componentCode: request.componentCode,
        quantity: request.quantity,
        fulfilledQuantity: request.fulfilledQuantity,
        status: request.status,
      }))
      .catch(() => null);
    requestCache.set(id, hit);
  }
  return hit;
}

function resolveComponent(id: string): Promise<FlowComponentLabel | null> {
  let hit = componentCache.get(id);
  if (!hit) {
    hit = bloodBankInventoryService
      .get(id)
      .then((item) => ({
        componentNumber: item.componentNumber,
        bloodGroup: item.bloodGroup,
        componentCode: item.componentCode,
        expiresAt: String(item.expiresAt),
      }))
      .catch(() => null);
    componentCache.set(id, hit);
  }
  return hit;
}

function useResolvedLabels<T>(
  ids: Array<string | null | undefined>,
  resolve: (id: string) => Promise<T | null>,
): Record<string, T> {
  const key = useMemo(
    () => Array.from(new Set(ids.filter((id): id is string => Boolean(id)))).sort().join(","),
    [ids],
  );
  const [labels, setLabels] = useState<Record<string, T>>({});

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void Promise.all(
      key.split(",").map(async (id) => [id, await resolve(id)] as const),
    ).then((entries) => {
      if (cancelled) return;
      setLabels((previous) => {
        const next = { ...previous };
        for (const [id, label] of entries) {
          if (label) next[id] = label;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [key, resolve]);

  return labels;
}

/** request id → request number and basics, for the rows currently on screen. */
export function useRequestLabels(
  ids: Array<string | null | undefined>,
): Record<string, FlowRequestLabel> {
  return useResolvedLabels(ids, resolveRequest);
}

/** component id → component number, group and expiry, for the rows currently on screen. */
export function useComponentLabels(
  ids: Array<string | null | undefined>,
): Record<string, FlowComponentLabel> {
  return useResolvedLabels(ids, resolveComponent);
}

/** Active staff as an id → name lookup for "performed by" cells. */
export function useStaffNames(): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    bloodBankRequestsService
      .searchStaff("")
      .then((rows) => {
        if (!cancelled) {
          setNames(Object.fromEntries(rows.map((row) => [row.id, row.name])));
        }
      })
      .catch(() => {
        // Names are cosmetic; cells fall back to a generic label.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

/** "You", the staff member's name, or a neutral fallback; never a raw id. */
export function describeActor(
  userId: string | null | undefined,
  currentUserId: string | undefined,
  names: Record<string, string>,
): string {
  if (!userId) return "—";
  if (userId === currentUserId) return "You";
  return names[userId] ?? "Staff member";
}

/** Master code → display name (components, priorities) for table cells. */
export function useMasterNames(type: BloodBankMasterType): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listMasters(type)
      .then((response) => {
        if (!cancelled) {
          setNames(Object.fromEntries(response.data.map((row) => [row.code, row.name])));
        }
      })
      .catch(() => {
        // Names are cosmetic; cells fall back to the code.
      });
    return () => {
      cancelled = true;
    };
  }, [type]);
  return names;
}

/** Returns a function resolving a blood bank id to "Name (CODE)" from the active-bank lookup. */
export function useBankName(): (bankId: string) => string | null {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listBanks()
      .then((response) => {
        if (!cancelled) {
          setNames(
            Object.fromEntries(
              response.data.map((bank) => [bank.id, `${bank.name} (${bank.code})`]),
            ),
          );
        }
      })
      .catch(() => {
        // Names are cosmetic; the field shows a dash.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return (bankId) => names[bankId] ?? null;
}
