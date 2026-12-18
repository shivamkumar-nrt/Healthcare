"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HandCoins, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type OutstandingReport,
  type OutstandingRow,
} from "@/services/pharmacy-accounting.service";

import {
  AGEING_BUCKET_LABELS,
  AGEING_BUCKET_TONE,
  NoteBlock,
  StatCard,
  ViewTabs,
  errorMessage,
  formatINR,
  todayISO,
} from "./accounting-ui";

/**
 * Outstandings (§3 Books → Outstandings).
 *
 * Debtors and creditors as two views of one screen, because the ageing is
 * identical and only the side of the ledger changes. Both are built from
 * voucher lines rather than the bill tables, so a receipt typed straight into
 * the Accounts menu reduces what a debtor owes — a report reading only bills
 * would show a customer who paid cash last week as still owing, and nobody
 * could say why.
 */

const SIDES = [
  { id: "debtors" as const, label: "Debtors — owed to us" },
  { id: "creditors" as const, label: "Creditors — owed by us" },
];

export function OutstandingsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [side, setSide] = useState<"debtors" | "creditors">("debtors");
  const [asOn, setAsOn] = useState(todayISO());
  const [report, setReport] = useState<OutstandingReport | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [bucketFilter, setBucketFilter] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setReport(
        await pharmacyAccountingService.buildOutstandings({ side, asOn }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the outstandings"));
    } finally {
      setIsLoading(false);
    }
  }, [side, asOn]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = useMemo(() => {
    const rows = report?.rows ?? [];
    const term = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (bucketFilter !== "all" && row.bucket !== bucketFilter) return false;
      if (!term) return true;
      return (
        row.ledgerName.toLowerCase().includes(term) ||
        row.reference.toLowerCase().includes(term)
      );
    });
  }, [report, searchQuery, bucketFilter]);

  const columns = useMemo<ColumnDef<OutstandingRow>[]>(
    () => [
      {
        accessorKey: "ledgerName",
        header: side === "debtors" ? "Customer" : "Supplier",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.ledgerName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.reference}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "documentDate",
        header: "Dated",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.documentDate}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.dueDate
                ? `due ${row.original.dueDate}`
                : "no credit terms"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "amount",
        header: "Billed",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: "settled",
        header: "Settled",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
            {row.original.settled ? formatINR(row.original.settled) : "—"}
          </div>
        ),
      },
      {
        accessorKey: "balance",
        header: "Outstanding",
        cell: ({ row }) => (
          <div
            className="text-right text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatINR(row.original.balance)}
          </div>
        ),
      },
      {
        accessorKey: "bucket",
        header: "Ageing",
        cell: ({ row }) => (
          <div>
            <Badge className={AGEING_BUCKET_TONE[row.original.bucket]}>
              {AGEING_BUCKET_LABELS[row.original.bucket]}
            </Badge>
            {row.original.daysOverdue > 0 ? (
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                {row.original.daysOverdue} days
              </p>
            ) : null}
          </div>
        ),
      },
    ],
    [side],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by party or document..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">As on</span>
        <Input
          type="date"
          value={asOn}
          onChange={(event) => setAsOn(event.target.value)}
          className="h-9 w-[150px] text-sm"
        />
      </div>
    </div>
  );

  const buckets = report?.totals;

  return (
    <>
      <PageHeader
        title="Outstandings"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Outstandings" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <ViewTabs views={SIDES} active={side} onChange={setSide} />

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard
            label="Total outstanding"
            value={formatINR(report?.totalOutstanding ?? 0)}
          />
          {(
            [
              "notDue",
              "days1To30",
              "days31To60",
              "days61To90",
              "over90",
            ] as const
          ).map((bucket) => (
            <button
              key={bucket}
              type="button"
              onClick={() =>
                setBucketFilter((current) =>
                  current === bucket ? "all" : bucket,
                )
              }
              className={`text-left rounded-lg transition-opacity ${
                bucketFilter === bucket ? "" : "opacity-90 hover:opacity-100"
              }`}
            >
              <StatCard
                label={AGEING_BUCKET_LABELS[bucket]}
                value={formatINR(buckets?.[bucket] ?? 0)}
                color={
                  bucket === "over90" && (buckets?.over90 ?? 0) > 0
                    ? "#dc2626"
                    : undefined
                }
                hint={bucketFilter === bucket ? "filtering" : undefined}
              />
            </button>
          ))}
        </div>

        <NoteBlock>
          Ageing is measured from the due date, not the document date — a bill
          on 45-day terms is not overdue on day 31, and a report that says it is
          trains people to ignore the report. A document with no credit terms is
          aged from its own date, because &ldquo;no terms&rdquo; means pay now.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visibleRows}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <HandCoins className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing outstanding on this side.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
