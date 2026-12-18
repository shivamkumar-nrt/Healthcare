"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, Search, Settings } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  bloodBankReportsService,
  readReportMeta,
  type BloodBankReportCatalogEntry,
  type BloodBankReportColumn,
  type BloodBankReportPage,
  type BloodBankReportRow,
} from "@/services/blood-bank-reports.service";
import { BloodBankErrorBanner, useBloodBankCan } from "./blood-bank-ui";
import { buildPlainListQuery, toSortBy } from "./blood-bank.helpers";
import { BloodBankReportFilterPanel } from "./BloodBankReportFilterPanel";
import { rememberReportKey } from "./BloodBankReportHooks";
import { BloodBankReportTable } from "./BloodBankReportTable";
import { useBloodBankList } from "./use-blood-bank-list";
import {
  buildExportQuery,
  buildFilterModel,
  filterKeysOf,
  groupTitle,
  isNotConfiguredMessage,
  normalizeFilterValues,
  serializeFilterParams,
  validateFilterValues,
  type ReportFilterErrors,
  type ReportFilterKey,
  type ReportFilterValues,
} from "./reports.helpers";

const EXPORT_ROW_CAP = 10000;
const EMPTY_PAGE: BloodBankReportPage = {
  data: [],
  meta: { itemsPerPage: 0, sortBy: [], totalItems: 0, totalPages: 1 },
  links: { current: "" },
};

interface BloodBankReportRunnerProps {
  entry: BloodBankReportCatalogEntry;
  initialFilters: ReportFilterValues;
}

export function BloodBankReportRunner({
  entry,
  initialFilters,
}: BloodBankReportRunnerProps) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const pathname = usePathname();

  const model = useMemo(
    () => buildFilterModel(entry.supportedFilters, entry.group),
    [entry.supportedFilters, entry.group],
  );
  const allowedKeys = useMemo(() => filterKeysOf(model), [model]);

  const [draft, setDraft] = useState<ReportFilterValues>(initialFilters);
  const [applied, setApplied] = useState<ReportFilterValues>(initialFilters);
  const [errors, setErrors] = useState<ReportFilterErrors>({});
  const [columns, setColumns] = useState<BloodBankReportColumn[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isAggregate = entry.type === "aggregate";
  const key = entry.key;

  useEffect(() => {
    rememberReportKey(key);
  }, [key]);

  const fetcher = useCallback(
    async (query: string) => {
      try {
        const page = await bloodBankReportsService.run(key, query);
        setColumns(readReportMeta(page)?.columns ?? []);
        setLoadError(null);
        return page;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to run report";
        setLoadError(message);
        // The banner explains a missing setting; a toast on top would repeat it.
        if (isNotConfiguredMessage(message)) return EMPTY_PAGE;
        throw error;
      }
    },
    [key],
  );

  const list = useBloodBankList<BloodBankReportRow>({
    fetcher,
    defaultSort: "",
    initialPageSize: 20,
    filters: applied,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to run report",
  });

  const syncUrl = (values: ReportFilterValues) => {
    const qs = serializeFilterParams(values);
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  };

  const apply = () => {
    const found = validateFilterValues(draft, model);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const clean = normalizeFilterValues(draft, allowedKeys);
    setDraft(clean);
    setApplied(clean);
    syncUrl(clean);
  };

  const reset = () => {
    setDraft({});
    setApplied({});
    setErrors({});
    syncUrl({});
    list.resetCriteria();
  };

  const changeDraft = (field: ReportFilterKey, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const exportCsv = () => {
    const query = buildExportQuery(applied, {
      search: isAggregate ? undefined : list.search,
      sortBy: toSortBy(list.sorting, ""),
    });
    window.open(
      bloodBankReportsService.exportUrl(key, query),
      "_blank",
      "noopener,noreferrer",
    );
  };

  const notConfigured = isNotConfiguredMessage(loadError);
  const canExport = can("tenant:blood_bank.report:export") && entry.exportable;
  const exportDisabled = loadError !== null || list.loading;
  const overCap = list.totalRows > EXPORT_ROW_CAP;

  const exportButton = canExport ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <Button
            type="button"
            size="sm"
            className="h-9 gap-1.5"
            onClick={exportCsv}
            disabled={exportDisabled}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        Downloads the applied filters as CSV. Exports are capped at 10,000 rows
        and recorded in the audit log.
      </TooltipContent>
    </Tooltip>
  ) : null;

  return (
    <>
      <PageHeader
        title={entry.label}
        description={entry.description ?? undefined}
        breadcrumbs={[
          {
            label: "Blood Bank",
            onClick: () => navigateTo("/blood-bank/dashboard"),
          },
          { label: "Reports", onClick: () => navigateTo("/blood-bank/reports") },
          { label: groupTitle(entry.group) },
        ]}
        actions={exportButton}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => list.reload()}
        isReloading={list.loading}
        reloadTooltip="Re-run report"
        filterPanel={
          <BloodBankReportFilterPanel
            model={model}
            values={draft}
            errors={errors}
            busy={list.loading}
            onChange={changeDraft}
            onApply={apply}
            onReset={reset}
          />
        }
      />

      <div className="space-y-3 px-4 pb-6 pt-4">
        {loadError ? (
          <div className="space-y-2">
            <BloodBankErrorBanner message={loadError} />
            {notConfigured && can("tenant:blood_bank.settings:read") ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => navigateTo("/blood-bank/settings")}
              >
                <Settings className="h-3.5 w-3.5" /> Open Blood Bank settings
              </Button>
            ) : null}
          </div>
        ) : null}

        {!isAggregate ? (
          <Card className="p-3">
            <div className="relative max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                placeholder="Search this report..."
                aria-label="Search this report"
                value={list.search}
                onChange={(event) => list.setSearch(event.target.value)}
                className="h-9 pl-9 text-sm"
                maxLength={100}
              />
            </div>
          </Card>
        ) : null}

        {columns.length === 0 && list.loading ? (
          <Skeleton className="h-64 w-full" />
        ) : null}

        {columns.length > 0 ? (
          <BloodBankReportTable
            columns={columns}
            rows={loadError ? [] : list.rows}
            loading={list.loading}
            page={list.page}
            pageSize={list.pageSize}
            totalPages={list.totalPages}
            totalRows={loadError ? 0 : list.totalRows}
            onPageChange={list.setPage}
            onPageSizeChange={list.setPageSize}
            onSortingChange={list.setSorting}
            emptyDescription="Adjust the filters or the date range and apply them again."
          />
        ) : null}

        {canExport && overCap ? (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            This report has {list.totalRows.toLocaleString("en-IN")} rows; the CSV
            export includes only the first 10,000. Narrow the filters to export
            everything.
          </p>
        ) : null}
      </div>
    </>
  );
}
