import { ApiEndpoints } from "@/config/api";
import {
  buildClientApiUrl,
  clientApi,
  clientPaginatedApi,
} from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { ApiOperationData } from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";

export type BloodBankReportCatalogEntry =
  ApiOperationData<"BloodBankReportsController_getCatalog">[number];

export type BloodBankReportCell = string | number | boolean | null;
export type BloodBankReportRow = Record<string, BloodBankReportCell>;

export interface BloodBankReportColumn {
  key: string;
  label: string;
}

export interface BloodBankReportMeta {
  key: string;
  label: string;
  group: string;
  type: "detail" | "aggregate";
  columns: BloodBankReportColumn[];
}

export type BloodBankReportPage = PaginatedData<BloodBankReportRow>;

/** The report meta the backend adds beside the paginate meta; absent means no columns. */
export function readReportMeta(page: BloodBankReportPage): BloodBankReportMeta | null {
  const report = (page.meta as unknown as { report?: BloodBankReportMeta }).report;
  return report && Array.isArray(report.columns) ? report : null;
}

export const bloodBankReportsService = {
  catalog: () =>
    clientApi<BloodBankReportCatalogEntry[]>(ApiEndpoints.BloodBank.ReportsCatalog, {
      cache: "no-store",
    }),

  /** `query` is the plain-key query string (filters, page, limit, sortBy, search). */
  run: (key: string, query: string) =>
    clientPaginatedApi<BloodBankReportRow>(
      withQuery(ApiEndpoints.BloodBank.Report(key), query),
      { cache: "no-store" },
    ),

  /** Same-origin URL the browser opens to download the CSV with its session cookie. */
  exportUrl: (key: string, query: string) =>
    buildClientApiUrl(withQuery(ApiEndpoints.BloodBank.ReportExport(key), query)),
};
