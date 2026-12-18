import { clientApi } from "@/lib/client-api";
import type { TaxRateOption } from "@/components/tenant/features/settings/tax-rates.helpers";

/**
 * The clinic's GST & Taxes master (04-11-2026). Declared here rather than read
 * from `openapi.generated.ts`, which lags until `generate:api-types` is run
 * against a backend that has the endpoint.
 */
export interface TaxRateInput {
  name: string;
  ratePercent: number;
  isExempt?: boolean;
  isActive?: boolean;
  description?: string;
}

const BASE = "/settings/tax-rates";

export const taxRatesService = {
  list: () => clientApi<TaxRateOption[]>(BASE, { cache: "no-store" }),

  create: (input: TaxRateInput) =>
    clientApi<TaxRateOption>(BASE, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  update: (id: string, input: Partial<TaxRateInput>) =>
    clientApi<TaxRateOption>(`${BASE}/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

  remove: (id: string) =>
    clientApi<{ deleted: boolean }>(`${BASE}/${id}`, { method: "DELETE" }),
};
