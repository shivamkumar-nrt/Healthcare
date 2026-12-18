"use client";

import { useEffect, useState } from "react";
import {
  bloodBankIssuesService,
  type BloodBankComponentRef,
  type BloodBankRequestRef,
} from "@/services/blood-bank-issues.service";
import { bloodBankTransfusionsService } from "@/services/blood-bank-transfusions.service";
import {
  bloodBankLookupService,
  type BloodBankMasterType,
} from "@/services/blood-bank-donors.service";
import { departmentsService } from "@/services/departments.service";

/**
 * The issue / return / transfusion / reaction APIs return ids only. These hooks
 * resolve the human-facing numbers (component, request, issue, transfusion) from
 * the detail endpoints, once per id for the session. A role that cannot read the
 * referenced record simply gets `null`, and the UI falls back to a dash.
 */
const caches = new Map<string, Map<string, Promise<unknown>>>();

function useRefMap<T>(
  kind: string,
  ids: ReadonlyArray<string | null | undefined>,
  load: (id: string) => Promise<T>,
): Record<string, T | null> {
  const [resolved, setResolved] = useState<Record<string, T | null>>({});
  const idsKey = Array.from(new Set(ids.filter((id): id is string => Boolean(id))))
    .sort()
    .join(",");

  useEffect(() => {
    if (!idsKey) return;
    let cache = caches.get(kind);
    if (!cache) {
      cache = new Map();
      caches.set(kind, cache);
    }
    let cancelled = false;
    for (const id of idsKey.split(",")) {
      let promise = cache.get(id) as Promise<T | null> | undefined;
      if (!promise) {
        promise = load(id).catch(() => null);
        cache.set(id, promise);
      }
      void promise.then((value) => {
        if (!cancelled) setResolved((prev) => ({ ...prev, [id]: value }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [kind, idsKey, load]);

  return resolved;
}

const loadComponent = (id: string) => bloodBankIssuesService.getComponentRef(id);
const loadRequest = (id: string) => bloodBankIssuesService.getRequestRef(id);
const loadIssue = (id: string) => bloodBankIssuesService.get(id);
const loadTransfusion = (id: string) => bloodBankTransfusionsService.get(id);

export function useComponentRefs(ids: ReadonlyArray<string | null | undefined>) {
  return useRefMap<BloodBankComponentRef>("component", ids, loadComponent);
}

export function useRequestRefs(ids: ReadonlyArray<string | null | undefined>) {
  return useRefMap<BloodBankRequestRef>("request", ids, loadRequest);
}

export function useIssueRefs(ids: ReadonlyArray<string | null | undefined>) {
  return useRefMap("issue", ids, loadIssue);
}

export function useTransfusionRefs(ids: ReadonlyArray<string | null | undefined>) {
  return useRefMap("transfusion", ids, loadTransfusion);
}

let departmentNames: Promise<Record<string, string>> | null = null;

/** Active-department id to name map, loaded once; empty when the role cannot read departments. */
export function useDepartmentNames() {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    departmentNames ??= departmentsService
      .getDepartmentOptions()
      .then((options) => Object.fromEntries(options.map((o) => [o.id, o.name])))
      .catch(() => ({}));
    let cancelled = false;
    void departmentNames.then((value) => {
      if (!cancelled) setNames(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

const masterNames = new Map<string, Promise<Record<string, string>>>();

/** Master code to display name for one master type (RETURN_REASON, REACTION_CATEGORY, ...), loaded once. */
export function useMasterNames(type: BloodBankMasterType) {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let promise = masterNames.get(type);
    if (!promise) {
      promise = bloodBankLookupService
        .listMasters(type)
        .then((response) => Object.fromEntries(response.data.map((m) => [m.code, m.name])))
        .catch(() => ({}));
      masterNames.set(type, promise);
    }
    let cancelled = false;
    void promise.then((value) => {
      if (!cancelled) setNames(value);
    });
    return () => {
      cancelled = true;
    };
  }, [type]);
  return names;
}
