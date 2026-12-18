"use client";

import { useCallback, useEffect, useState } from "react";
import { bloodBankTestingService } from "@/services/blood-bank-testing.service";

/** Shows a TEST_TYPE master by name; falls back to the code while loading or if the lookup fails. */
export function useBloodBankTestTypeLabel(): (code: string) => string {
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    bloodBankTestingService
      .listTestTypes()
      .then(({ data }) => {
        if (!cancelled) setNames(Object.fromEntries(data.map((type) => [type.code, type.name])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return useCallback((code: string) => names[code] ?? code, [names]);
}
