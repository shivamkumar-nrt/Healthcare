"use client";

import { useCallback, useEffect, useState } from "react";
import {
  bloodBankLookupService,
  type BloodBankMasterType,
} from "@/services/blood-bank-donors.service";

/**
 * Shows a master entry (donation type, collection type, ...) by its name.
 * Falls back to the stored code while loading, or if the lookup fails.
 */
export function useBloodBankMasterLabel(
  type: BloodBankMasterType,
): (code: string | null | undefined) => string {
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listMasters(type)
      .then((response) => {
        if (!cancelled) {
          setNames(Object.fromEntries(response.data.map((m) => [m.code, m.name])));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [type]);

  return useCallback(
    (code: string | null | undefined) => (code ? (names[code] ?? code) : "—"),
    [names],
  );
}
