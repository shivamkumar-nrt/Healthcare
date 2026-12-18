"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { NotebookText, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type Voucher,
  type VoucherType,
} from "@/services/pharmacy-accounting.service";

import {
  NoteBlock,
  StatCard,
  ViewTabs,
  defaultRange,
  errorMessage,
  formatINR,
} from "./accounting-ui";

/**
 * The entry books (§3 Books → Entry Books).
 *
 * The Day Book and the seven registers are the same query with one filter
 * changed, so they are one screen with eight tabs rather than eight tabs in
 * the strip. That is the same trade the spec's own menu makes — it lists them
 * under a single "Entry Books" heading — and it keeps the Books group inside
 * the twelve-tab limit the strip enforces.
 */

const BOOKS: ReadonlyArray<{ id: VoucherType | "all"; label: string }> = [
  { id: "all", label: "Day Book" },
  { id: "Receipt", label: "Receipt Book" },
  { id: "Payment", label: "Payment Book" },
  { id: "Contra", label: "Contra Book" },
  { id: "Journal", label: "Journal Book" },
  { id: "Purchase", label: "Purchase Register" },
  { id: "Sales", label: "Sale Register" },
  { id: "Debit Note", label: "Debit Notes" },
  { id: "Credit Note", label: "Credit Notes" },
];

export function EntryBooksPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [book, setBook] = useState<VoucherType | "all">("all");
  const [range, setRange] = useState(defaultRange());
  const [rows, setRows] = useState<Voucher[]>([]);
  const [totals, setTotals] = useState({ debit: 0, credit: 0 });
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result =
        book === "all"
          ? await pharmacyAccountingService.buildDayBook(range)
          : await pharmacyAccountingService.buildEntryBook({
              ...range,
              voucherType: book,
            });
      setRows(result.rows);
      setTotals({ debit: result.debit, credit: result.credit });
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the book"));
    } finally {
      setIsLoading(false);
    }
  }, [book, range]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        (row.voucherNo ?? "").toLowerCase().includes(term) ||
        (row.narration ?? "").toLowerCase().includes(term) ||
        row.lines.some((line) =>
          (line.ledgerName ?? "").toLowerCase().includes(term),
        ),
    );
  }, [rows, searchQuery]);

  const columns = useMemo<ColumnDef<Voucher>[]>(
    () => [
      {
        accessorKey: "voucherDate",
        header: "Date",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.voucherDate}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.voucherNo ?? "—"}
            </p>
          </div>
        ),
      },
      {
        id: "type",
        header: "Type",
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.voucherType}</Badge>
        ),
      },
      {
        id: "particulars",
        header: "Particulars",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            {row.original.lines.map((line) => (
              <p
                key={line.id}
                className="text-xs text-gray-600 dark:text-zinc-400"
              >
                <span className="inline-block w-5 text-gray-400 dark:text-zinc-600">
                  {line.debit ? "Dr" : "Cr"}
                </span>
                {line.ledgerName ?? "—"}
                <span className="ml-2 text-gray-400 dark:text-zinc-600">
                  {formatINR(line.debit || line.credit)}
                </span>
              </p>
            ))}
          </div>
        ),
      },
      {
        accessorKey: "narration",
        header: "Narration",
        cell: ({ row }) => (
          <p className="text-xs text-gray-600 dark:text-zinc-400 max-w-xs">
            {row.original.narration ?? "—"}
          </p>
        ),
      },
      {
        accessorKey: "totalDebit",
        header: "Amount",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.totalDebit)}
          </div>
        ),
      },
    ],
    [],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by voucher number, ledger or narration..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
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
    </div>
  );

  return (
    <>
      <PageHeader
        title="Entry Books"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Entry Books" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <ViewTabs views={BOOKS} active={book} onChange={setBook} />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Entries" value={rows.length} />
          <StatCard label="Debit total" value={formatINR(totals.debit)} />
          <StatCard label="Credit total" value={formatINR(totals.credit)} />
          <StatCard
            label="Period"
            value={`${range.from.slice(5)} → ${range.to.slice(5)}`}
          />
        </div>

        <NoteBlock>
          Every register here is the day book with one filter applied, so a
          voucher can never appear in one and be missing from another. Debit and
          credit totals are equal by construction — a book where they are not
          would mean an unbalanced voucher reached the table, which a database
          constraint prevents.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visibleRows}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <NotebookText className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing posted in this period.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
