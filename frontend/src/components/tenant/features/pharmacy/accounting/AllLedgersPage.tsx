"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type LedgerAccount,
  type LedgerStatement,
  type LedgerStatementRow,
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
 * All Ledgers (§3 Books).
 *
 * A picker and a statement, on one screen. The list of accounts on its own is
 * the Ledger Master next door; what somebody comes to Books for is what is
 * *in* an account — opening balance, every movement, a running balance and the
 * close.
 *
 * The running balance is computed by the API from the opening figure rather
 * than in the browser. A column that starts at zero because the client did not
 * know the opening balance looks completely correct and is wrong on every row.
 */
export function AllLedgersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [ledgers, setLedgers] = useState<LedgerAccount[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [range, setRange] = useState(defaultRange());
  const [statement, setStatement] = useState<LedgerStatement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const rows = await pharmacyAccountingService.listLedgers();
        setLedgers(rows);
        setSelectedId((current) => current || rows[0]?.id || "");
      } catch (error) {
        toast.error(errorMessage(error, "Failed to load ledgers"));
      }
    })();
  }, []);

  const load = useCallback(async () => {
    if (!selectedId) return;
    setIsLoading(true);
    try {
      setStatement(
        await pharmacyAccountingService.buildLedgerStatement({
          ledgerAccountId: selectedId,
          from: range.from,
          to: range.to,
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the ledger statement"));
    } finally {
      setIsLoading(false);
    }
  }, [selectedId, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const rows = statement?.rows ?? [];
    if (!term) return rows;
    return rows.filter(
      (row) =>
        (row.voucherNo ?? "").toLowerCase().includes(term) ||
        (row.narration ?? "").toLowerCase().includes(term) ||
        (row.referenceNo ?? "").toLowerCase().includes(term),
    );
  }, [statement, searchQuery]);

  const columns = useMemo<ColumnDef<LedgerStatementRow>[]>(
    () => [
      {
        accessorKey: "date",
        header: "Date",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.date}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.voucherNo ?? "—"}
            </p>
          </div>
        ),
      },
      {
        id: "particulars",
        header: "Particulars",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.narration ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              <Badge variant="outline" className="mr-1">
                {row.original.voucherType}
              </Badge>
              {row.original.againstReference
                ? `against ${row.original.againstReference}`
                : (row.original.referenceNo ?? "")}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "debit",
        header: "Debit",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {row.original.debit ? formatINR(row.original.debit) : "—"}
          </div>
        ),
      },
      {
        accessorKey: "credit",
        header: "Credit",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {row.original.credit ? formatINR(row.original.credit) : "—"}
          </div>
        ),
      },
      {
        id: "balance",
        header: "Balance",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.runningBalance)}
            <span className="ml-1 text-xs text-gray-500 dark:text-zinc-400">
              {row.original.runningSide}
            </span>
          </div>
        ),
      },
    ],
    [],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <Select value={selectedId} onValueChange={setSelectedId}>
        <SelectTrigger className="w-full md:w-[280px] h-9 text-sm">
          <SelectValue placeholder="Pick a ledger" />
        </SelectTrigger>
        <SelectContent>
          {ledgers.map((ledger) => (
            <SelectItem key={ledger.id} value={ledger.id}>
              {ledger.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        type="date"
        value={range.from}
        onChange={(event) =>
          setRange((current) => ({ ...current, from: event.target.value }))
        }
        className="h-9 w-full md:w-[150px] text-sm"
      />
      <Input
        type="date"
        value={range.to}
        onChange={(event) =>
          setRange((current) => ({ ...current, to: event.target.value }))
        }
        className="h-9 w-full md:w-[150px] text-sm"
      />
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search this statement..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="All Ledgers"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "All Ledgers" },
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
            onClick={() => navigateTo("/pharmacy/ledger-master")}
          >
            Ledger Master
          </Button>
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard
            label="Opening"
            value={formatINR(
              (statement?.openingDebit ?? 0) || (statement?.openingCredit ?? 0),
            )}
            hint={statement?.openingCredit ? "Cr" : "Dr"}
          />
          <StatCard
            label="Debits"
            value={formatINR(statement?.totalDebit ?? 0)}
          />
          <StatCard
            label="Credits"
            value={formatINR(statement?.totalCredit ?? 0)}
          />
          <StatCard
            label="Closing"
            value={formatINR(
              (statement?.closingDebit ?? 0) || (statement?.closingCredit ?? 0),
            )}
            hint={statement?.closingCredit ? "Cr" : "Dr"}
          />
        </div>

        {statement ? (
          <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {statement.ledger.name}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {statement.ledger.group} · {statement.from} to {statement.to}
              </p>
            </div>
            <BalanceCell
              debit={statement.closingDebit}
              credit={statement.closingCredit}
            />
          </div>
        ) : null}

        <NoteBlock>
          Only posted vouchers move a balance. A draft is a document nobody has
          stood behind, and a cancelled one is a document withdrawn — both stay
          in the books and neither appears here.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visibleRows}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <BookOpen className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing posted to this ledger in the period.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
