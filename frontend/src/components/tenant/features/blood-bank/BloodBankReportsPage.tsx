"use client";

import { useMemo, useState } from "react";
import { ChevronRight, History, Search } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import type { BloodBankReportCatalogEntry } from "@/services/blood-bank-reports.service";
import { BloodBankEmptyState, BloodBankErrorBanner } from "./blood-bank-ui";
import {
  readRecentReportKeys,
  useBloodBankReportCatalog,
} from "./BloodBankReportHooks";
import { filterCatalog, groupCatalog, groupTitle } from "./reports.helpers";

function reportPath(key: string) {
  return `/blood-bank/reports/${encodeURIComponent(key)}`;
}

function ReportRow({
  entry,
  onOpen,
}: {
  entry: BloodBankReportCatalogEntry;
  onOpen: (key: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(entry.key)}
      className="flex w-full items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2.5 text-left transition-colors hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
    >
      <span className="min-w-0">
        <span
          className="block truncate text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
          title={entry.label}
        >
          {entry.label}
        </span>
        {entry.description ? (
          <span
            className="mt-0.5 block line-clamp-2 text-xs text-gray-500 dark:text-zinc-400"
            title={entry.description}
          >
            {entry.description}
          </span>
        ) : null}
        <span className="mt-1 block text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
          {entry.type === "aggregate" ? "Summary" : "Detailed list"}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
    </button>
  );
}

export function BloodBankReportsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const catalog = useBloodBankReportCatalog();
  const [term, setTerm] = useState("");
  const [group, setGroup] = useState("");

  const sections = useMemo(() => groupCatalog(catalog.entries), [catalog.entries]);
  const visible = useMemo(
    () => groupCatalog(filterCatalog(catalog.entries, term, group)),
    [catalog.entries, term, group],
  );
  // Entries load after mount, so sessionStorage is only read in the browser.
  const recent = useMemo(() => {
    const recentKeys = catalog.entries.length > 0 ? readRecentReportKeys() : [];
    const byKey = new Map(catalog.entries.map((entry) => [entry.key, entry]));
    return recentKeys
      .map((key) => byKey.get(key))
      .filter((entry): entry is BloodBankReportCatalogEntry => entry !== undefined);
  }, [catalog.entries]);

  const open = (key: string) => navigateTo(reportPath(key));
  const filtering = term.trim() !== "" || group !== "";

  return (
    <>
      <PageHeader
        title="Reports"
        breadcrumbs={[
          {
            label: "Blood Bank",
            onClick: () => navigateTo("/blood-bank/dashboard"),
          },
          { label: "Reports" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => catalog.reload()}
        isReloading={catalog.loading}
        reloadTooltip="Refresh report list"
        filterPanel={
          <Card className="space-y-3 p-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                placeholder="Search reports by name..."
                aria-label="Search reports by name"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                className="h-9 pl-9 text-sm"
                maxLength={80}
              />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Report groups">
              <Button
                type="button"
                size="sm"
                variant={group === "" ? "default" : "outline"}
                className="h-7 px-2.5 text-xs"
                onClick={() => setGroup("")}
              >
                All
              </Button>
              {sections.map((section) => (
                <Button
                  key={section.group}
                  type="button"
                  size="sm"
                  variant={group === section.group ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() =>
                    setGroup(group === section.group ? "" : section.group)
                  }
                >
                  {section.title}
                  <span className="ml-1.5 opacity-60">{section.reports.length}</span>
                </Button>
              ))}
            </div>
          </Card>
        }
      />

      <div className="space-y-5 px-4 pb-6 pt-4">
        {catalog.error ? <BloodBankErrorBanner message={catalog.error} /> : null}

        {catalog.loading && catalog.entries.length === 0 ? (
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 9 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full" />
            ))}
          </div>
        ) : null}

        {!filtering && recent.length > 0 ? (
          <section className="space-y-2">
            <h2 className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
              <History className="h-3.5 w-3.5" /> Recently opened
            </h2>
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {recent.map((entry) => (
                <ReportRow key={entry.key} entry={entry} onOpen={open} />
              ))}
            </div>
          </section>
        ) : null}

        {visible.map((section) => (
          <section key={section.group} className="space-y-2">
            <h2 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {groupTitle(section.group)}
              <span className="ml-2 text-xs text-gray-400" style={{ fontWeight: 400 }}>
                {section.reports.length}
              </span>
            </h2>
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {section.reports.map((entry) => (
                <ReportRow key={entry.key} entry={entry} onOpen={open} />
              ))}
            </div>
          </section>
        ))}

        {!catalog.loading && !catalog.error && visible.length === 0 ? (
          <BloodBankEmptyState
            title="No reports match"
            description="Try a different name or choose another group."
          />
        ) : null}
      </div>
    </>
  );
}
