"use client";

import { useCallback, useEffect, useState } from "react";
import { Boxes, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyService,
  type PharmacyCompanyStock,
  type PharmacyCompanyStockRow,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Company-wise stock (§4 Stocks).
 *
 * A distributor conversation is held company by company — what is left of a
 * range, what it is worth, how much of it is dead — and the item-wise stock
 * screen cannot answer that without somebody adding up a filtered list by hand.
 *
 * Valued at purchase price, which is what a buyer negotiates on and what ties
 * to the purchase ledger. The retail column is shown beside it so the margin
 * held in each company's stock is visible, but it is never the headline: MRP
 * overstates every line by that margin and agrees with nothing else.
 */
export function CompanyStockPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [report, setReport] = useState<PharmacyCompanyStock | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setReport(
        await pharmacyService.buildCompanyWiseStock({ search: searchQuery }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build company-wise stock"));
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  const columns: ColumnDef<PharmacyCompanyStockRow>[] = [
    {
      accessorKey: "manufacturer",
      header: "Company",
      cell: ({ row }) => (
        <div>
          <p className="text-sm text-gray-900 dark:text-white">
            {row.original.manufacturer}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {row.original.itemCount} item
            {row.original.itemCount === 1 ? "" : "s"}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "stockQty",
      header: "Units",
      cell: ({ row }) => (
        <div className="text-right text-sm text-gray-900 dark:text-white">
          {row.original.stockQty.toLocaleString("en-IN")}
        </div>
      ),
    },
    {
      accessorKey: "stockValue",
      header: "At cost",
      cell: ({ row }) => (
        <div
          className="text-right text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {formatINR(row.original.stockValue)}
        </div>
      ),
    },
    {
      accessorKey: "retailValue",
      header: "At MRP",
      cell: ({ row }) => (
        <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
          {formatINR(row.original.retailValue)}
        </div>
      ),
    },
    {
      id: "alerts",
      header: "Alerts",
      cell: ({ row }) => (
        <div className="text-right text-xs">
          {row.original.outOfStockCount > 0 ? (
            <p className="text-red-600 dark:text-red-400">
              {row.original.outOfStockCount} out of stock
            </p>
          ) : null}
          {row.original.lowStockCount > 0 ? (
            <p className="text-amber-600 dark:text-amber-400">
              {row.original.lowStockCount} low
            </p>
          ) : null}
          {!row.original.outOfStockCount && !row.original.lowStockCount ? (
            <span className="text-gray-400 dark:text-zinc-600">—</span>
          ) : null}
        </div>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              navigateTo(
                `/pharmacy/medicines?manufacturer=${encodeURIComponent(
                  row.original.manufacturer,
                )}`,
              )
            }
          >
            View items
          </Button>
        </div>
      ),
    },
  ];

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
        title="Company Stock"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/stock") },
          { label: "Stock" },
          { label: "Company Stock" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Companies" value={report?.totalCompanies ?? 0} />
          <StatCard label="Items" value={report?.totalItems ?? 0} />
          <StatCard
            label="Stock at cost"
            value={formatINR(report?.totalStockValue ?? 0)}
          />
          <StatCard
            label="Stock at MRP"
            value={formatINR(report?.totalRetailValue ?? 0)}
          />
        </div>

        <NoteBlock>
          Valued at purchase price, because that is the figure a buyer takes
          into a negotiation and the one that ties to the purchase ledger.
          Items with no company recorded are grouped under &ldquo;Not
          attributed&rdquo; rather than dropped, so this total still agrees with
          every other stock screen.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={report?.companies ?? []}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Boxes className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No stock recorded against any company.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
