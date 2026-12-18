"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Scale } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type GroupSummaryRow,
  type TrialBalance,
  type TrialBalanceRow,
} from "@/services/pharmacy-accounting.service";

import {
  BalanceBanner,
  BalanceCell,
  NoteBlock,
  StatCard,
  ViewTabs,
  errorMessage,
  formatINR,
  todayISO,
} from "./accounting-ui";

/**
 * The closing trial balance, and the group summary beside it (§9).
 *
 * Two views of one fetch rather than two screens, because they answer the same
 * question at two zoom levels: the summary says which part of the business
 * moved, the ledger list says which account. Splitting them would mean two
 * requests a second apart, and a voucher posted in between would make the two
 * disagree on screen.
 *
 * The difference is shown whether or not it is zero. A trial balance whose
 * only job is to say "it ties" has to say so out loud — a silent report and a
 * broken one look identical.
 */

type View = "ledgers" | "groups";

const VIEWS = [
  { id: "ledgers" as const, label: "Ledger-wise" },
  { id: "groups" as const, label: "Group Summary" },
];

export function TrialBalancePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [view, setView] = useState<View>("ledgers");
  const [asOn, setAsOn] = useState(todayISO());
  const [trial, setTrial] = useState<TrialBalance | null>(null);
  const [groups, setGroups] = useState<GroupSummaryRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [balance, summary] = await Promise.all([
        pharmacyAccountingService.buildTrialBalance({ asOn }),
        pharmacyAccountingService.buildGroupSummary({ asOn }),
      ]);
      setTrial(balance);
      setGroups(summary.rows);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the trial balance"));
    } finally {
      setIsLoading(false);
    }
  }, [asOn]);

  useEffect(() => {
    void load();
  }, [load]);

  const ledgerColumns = useMemo<ColumnDef<TrialBalanceRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Ledger",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.group}
            </p>
          </div>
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
            {row.original.periodDebit ? formatINR(row.original.periodDebit) : "—"}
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

  const groupColumns = useMemo<ColumnDef<GroupSummaryRow>[]>(
    () => [
      {
        accessorKey: "group",
        header: "Group",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.group}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.ledgerCount} ledger
              {row.original.ledgerCount === 1 ? "" : "s"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "nature",
        header: "Nature",
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.nature}</Badge>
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
        <span className="text-xs text-gray-500 dark:text-zinc-400">As on</span>
        <Input
          type="date"
          value={asOn}
          onChange={(event) => setAsOn(event.target.value)}
          className="h-9 w-[160px] text-sm"
        />
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Trial Balance"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Trial Balance" },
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
          <StatCard label="Ledgers" value={trial?.rows.length ?? 0} />
          <StatCard
            label="Total debit"
            value={formatINR(trial?.totalClosingDebit ?? 0)}
          />
          <StatCard
            label="Total credit"
            value={formatINR(trial?.totalClosingCredit ?? 0)}
          />
          <StatCard
            label="Difference"
            value={formatINR(Math.abs(trial?.difference ?? 0))}
            color={trial && !trial.isBalanced ? "#dc2626" : "#059669"}
          />
        </div>

        {trial ? (
          <BalanceBanner
            isBalanced={trial.isBalanced}
            difference={trial.difference}
            balancedLabel={`The books tie as at ${trial.asOn}. Every posted voucher balanced, and the opening balances square off against each other.`}
          />
        ) : null}

        <ViewTabs views={VIEWS} active={view} onChange={setView} />

        <NoteBlock>
          Ledgers with no balance and no movement are kept rather than hidden.
          An untouched account usually means vouchers went somewhere else by
          mistake, which is the case worth seeing.
        </NoteBlock>

        {view === "ledgers" ? (
          <DataTable
            columns={ledgerColumns}
            data={trial?.rows ?? []}
            loading={isLoading}
            emptyState={
              <div className="py-10 text-center">
                <Scale className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  Nothing has been posted yet. Enter a voucher in Accounts to
                  start the books.
                </p>
              </div>
            }
          />
        ) : (
          <DataTable
            columns={groupColumns}
            data={groups}
            loading={isLoading}
            emptyState={
              <div className="py-10 text-center">
                <Scale className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  No group carries a balance yet.
                </p>
              </div>
            }
          />
        )}
      </div>
    </>
  );
}
