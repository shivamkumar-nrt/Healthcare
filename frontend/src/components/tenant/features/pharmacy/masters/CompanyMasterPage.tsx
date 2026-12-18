"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Factory, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { pharmacyService } from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  errorMessage,
} from "../accounting/accounting-ui";

/**
 * Company Master (§7 Masters → Inventory Master → Company Master).
 *
 * Derived from the catalogue rather than stored as a table of its own, because
 * the manufacturer is free text on the item and a separate master would
 * immediately disagree with it — a clinic would maintain "Mankind Pharma" here
 * and type "Mankind" on the next item, and neither screen would be wrong.
 *
 * What this gives that a filtered item list does not: how many items each
 * company accounts for, and a one-click route into them. That is how a buyer
 * prepares for a distributor call.
 */

type CompanyRow = { value: string; count: number };

export function CompanyMasterPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [unattributed, setUnattributed] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const facets = await pharmacyService.listMedicineFacets();
      setCompanies(facets.manufacturers ?? []);
      setUnattributed(facets.unattributedCount ?? 0);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the company master"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return companies;
    return companies.filter((row) => row.value.toLowerCase().includes(term));
  }, [companies, searchQuery]);

  const columns = useMemo<ColumnDef<CompanyRow>[]>(
    () => [
      {
        accessorKey: "value",
        header: "Company",
        cell: ({ row }) => (
          <p className="text-sm text-gray-900 dark:text-white">
            {row.original.value}
          </p>
        ),
      },
      {
        accessorKey: "count",
        header: "Items",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {row.original.count}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() =>
                navigateTo(
                  `/pharmacy/medicines?manufacturer=${encodeURIComponent(
                    row.original.value,
                  )}`,
                )
              }
            >
              View items
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => navigateTo("/pharmacy/company-stock")}
            >
              Stock position
            </Button>
          </div>
        ),
      },
    ],
    [navigateTo],
  );

  const filterPanel = (
    <div className="flex-1">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <Input
          placeholder="Search companies..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="pl-9 h-9 text-sm"
        />
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Companies"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Masters" },
          { label: "Companies" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Companies in use" value={companies.length} />
          <StatCard
            label="Items catalogued"
            value={companies.reduce((sum, row) => sum + row.count, 0)}
          />
          <StatCard
            label="Items with no company"
            value={unattributed}
            color={unattributed > 0 ? "#f59e0b" : undefined}
          />
        </div>

        <NoteBlock>
          This list is what the catalogue actually uses, not a separate table of
          approved names. A master maintained apart from the item would drift
          from it within a week — &ldquo;Mankind Pharma&rdquo; here and
          &ldquo;Mankind&rdquo; on the next item, with neither screen wrong.
          {unattributed > 0 ? (
            <>
              {" "}
              {unattributed} item{unattributed === 1 ? "" : "s"} carry no
              company at all and cannot be found by any company filter.
            </>
          ) : null}
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Factory className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No companies recorded on any item yet.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
