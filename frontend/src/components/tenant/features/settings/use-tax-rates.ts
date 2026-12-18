"use client";

import { useCallback, useEffect, useState } from "react";
import { taxRatesService } from "@/services/tax-rates.service";
import type { TaxRateOption } from "./tax-rates.helpers";

/**
 * The clinic's taxes, for any screen that picks one (04-11-2026). A failed
 * load leaves the list empty rather than breaking the screen around it.
 */
export function useTaxRates(): {
  rates: TaxRateOption[];
  loading: boolean;
  reload: () => Promise<void>;
} {
  const [rates, setRates] = useState<TaxRateOption[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setRates(await taxRatesService.list());
    } catch {
      setRates([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { rates, loading, reload };
}
