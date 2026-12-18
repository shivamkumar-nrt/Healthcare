"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Percent } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type DutiesAndTaxes,
  type TrialBalanceRow,
} from "@/services/pharmacy-accounting.service";

import {
  BalanceCell,
  NoteBlock,
  StatCard,
  defaultRange,
  errorMessage,
  formatINR,
} from "./accounting-ui";

/**
 * Duties & Taxes (§3 Books → GST ledger balance tracking).
 *
 * The tax position as the *books* see it, which is not the same thing as the
 * GST return next door in Masters. The return is built from invoices; this is
 * built from postings, and the two disagreeing is exactly the reconciliation an
 * accountant needs to run before filing. Showing only one of them would hide
 * the discrepancy rather than resolve it.
 */
export function DutiesAndTaxesPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [range, setRange] = useState(defaultRange());
  const [report, setReport] = useState<DutiesAndTaxes | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setReport(await pharmacyAccountingService.buildDutiesAndTaxes(range));
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build duties and taxes"));
    } finally {
      setIsLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns = useMemo<ColumnDef<TrialBalanceRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Tax ledger",
        cell: ({ row }) => (
          <p className="text-sm text-gray-900 dark:text-white">
            {row.original.name}
          </p>
        ),
      },
      {
        id: "opening",
        header: "Opening",
        cell: ({ row }) => (
          <div className="text-right">
            <BalanceCell
              debit={row.original.openingDebit}
              credit={row.original.openingCredit}
            />
          </div>
        ),
      },
      {
        id: "debit",
        header: "Debit",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {row.original.periodDebit
              ? formatINR(row.original.periodDebit)
              : "—"}
          </div>
        ),
      },
      {
        id: "credit",
        header: "Credit",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {row.original.periodCredit
              ? formatINR(row.original.periodCredit)
              : "—"}
          </div>
        ),
      },
      {
        id: "closing",
        header: "Closing",
        cell: ({ row }) => (
          <div className="text-right">
            <BalanceCell
              debit={row.original.closingDebit}
              credit={row.original.closingCredit}
            />
          </div>
        ),
      },
    ],
    [],
  );

  const filterPanel = (
    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">From</span>
        <Input
          type="date"
          value={range.from}
          onChange={(event) =>
            setRange((current) => ({ ...current, from: event.target.value }))
          }
          className="h-9 w-[150px] text-sm"
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">To</span>
        <Input
          type="date"
          value={range.to}
          onChange={(event) =>
            setRange((current) => ({ ...current, to: event.target.value }))
          }
          className="h-9 w-[150px] text-sm"
        />
      </div>
    </div>
  );

  const payable = report?.netPayable ?? 0;

  return (
    <>
      <PageHeader
        title="Duties & Taxes"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Duties & Taxes" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-xs"
            onClick={() => navigateTo("/pharmacy/gst-returns")}
          >
            GST Returns
          </Button>
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard
            label="Output tax collected"
            value={formatINR(report?.outputTax ?? 0)}
          />
          <StatCard
            label="Input credit available"
            value={formatINR(report?.inputCredit ?? 0)}
          />
          <StatCard
            label={payable >= 0 ? "Net payable" : "Credit carried forward"}
            value={formatINR(Math.abs(payable))}
            color={payable > 0 ? "#dc2626" : "#059669"}
          />
        </div>

        <NoteBlock>
          These are the tax ledgers as the books hold them. The GST return in
          Masters is built from invoices instead — the two should agree, and
          where they do not, the difference is what to look into before filing.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={report?.rows ?? []}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Percent className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No tax has been posted in this period.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
