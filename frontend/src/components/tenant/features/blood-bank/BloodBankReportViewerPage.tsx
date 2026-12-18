"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BloodBankEmptyState, BloodBankErrorBanner } from "./blood-bank-ui";
import { useBloodBankReportCatalog } from "./BloodBankReportHooks";
import { BloodBankReportRunner } from "./BloodBankReportRunner";
import { buildFilterModel, parseFilterParams } from "./reports.helpers";

export function BloodBankReportViewerPage({ reportKey }: { reportKey: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const catalog = useBloodBankReportCatalog();
  const searchParams = useSearchParams();
  const entry = catalog.entries.find((item) => item.key === reportKey) ?? null;

  // Read once per report: later URL writes come from the runner itself.
  const initialFilters = useMemo(
    () =>
      entry
        ? parseFilterParams(
            new URLSearchParams(searchParams.toString()),
            buildFilterModel(entry.supportedFilters, entry.group),
          )
        : {},
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seeded from the URL only when the report resolves
    [entry?.key],
  );

  if (entry) {
    return (
      <BloodBankReportRunner
        key={entry.key}
        entry={entry}
        initialFilters={initialFilters}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Report"
        breadcrumbs={[
          {
            label: "Blood Bank",
            onClick: () => navigateTo("/blood-bank/dashboard"),
          },
          { label: "Reports", onClick: () => navigateTo("/blood-bank/reports") },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => catalog.reload()}
        isReloading={catalog.loading}
        reloadTooltip="Reload report"
      />
      <div className="space-y-3 px-4 pb-6 pt-4">
        {catalog.loading ? <Skeleton className="h-40 w-full" /> : null}
        {catalog.error ? <BloodBankErrorBanner message={catalog.error} /> : null}
        {!catalog.loading && !catalog.error ? (
          <>
            <BloodBankEmptyState
              title="Report not found"
              description="This report does not exist or is no longer available."
            />
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigateTo("/blood-bank/reports")}
              >
                Back to reports
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
