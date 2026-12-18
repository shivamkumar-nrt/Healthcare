"use client";

import { useCallback, useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type CashBankBook,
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
 * Cash & Bank Book (§3 Books).
 *
 * Every account that holds actual money, each with its own opening, receipts,
 * payments and close — laid out as cards rather than one merged table, because
 * two counters and a bank account are three separate drawers and netting them
 * into a single running balance hides the one that is short.
 */
export function CashBankBookPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [range, setRange] = useState(defaultRange());
  const [book, setBook] = useState<CashBankBook | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setBook(await pharmacyAccountingService.buildCashBankBook(range));
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the cash and bank book"));
    } finally {
      setIsLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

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

  return (
    <>
      <PageHeader
        title="Cash & Bank Book"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Cash & Bank Book" },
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
          <StatCard label="Accounts" value={book?.accounts.length ?? 0} />
          <StatCard
            label="Receipts"
            value={formatINR(book?.totalReceipts ?? 0)}
            color="#059669"
          />
          <StatCard
            label="Payments"
            value={formatINR(book?.totalPayments ?? 0)}
            color="#dc2626"
          />
          <StatCard
            label="Closing balance"
            value={formatINR(book?.closingBalance ?? 0)}
          />
        </div>

        <NoteBlock>
          Card and UPI takings sit in their own settlement account until the
          acquirer pays over, which is days after the sale. Merging them into
          the bank would show money the clinic cannot spend yet.
        </NoteBlock>

        {isLoading && !book ? (
          <div className="py-16 text-center">
            <Landmark className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              Building the book…
            </p>
          </div>
        ) : null}

        {book && book.accounts.length === 0 ? (
          <div className="py-16 text-center">
            <Landmark className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              No cash or bank ledgers exist yet. Create one in Ledger Master.
            </p>
          </div>
        ) : null}

        <div className="space-y-4">
          {book?.accounts.map((account) => (
            <div
              key={account.ledgerId}
              className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden"
            >
              <div className="px-4 py-3 bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {account.name}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {account.group}
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                  <span className="text-gray-500 dark:text-zinc-400">
                    Opening{" "}
                    <BalanceCell
                      debit={account.openingDebit}
                      credit={account.openingCredit}
                    />
                  </span>
                  <span className="text-gray-500 dark:text-zinc-400">
                    In{" "}
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {formatINR(account.receipts)}
                    </span>
                  </span>
                  <span className="text-gray-500 dark:text-zinc-400">
                    Out{" "}
                    <span className="text-red-600 dark:text-red-400">
                      {formatINR(account.payments)}
                    </span>
                  </span>
                  <span className="text-gray-500 dark:text-zinc-400">
                    Closing{" "}
                    <BalanceCell
                      debit={account.closingDebit}
                      credit={account.closingCredit}
                    />
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th className="px-4 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                        Date
                      </th>
                      <th className="px-4 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                        Particulars
                      </th>
                      <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                        In
                      </th>
                      <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                        Out
                      </th>
                      <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                        Balance
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {account.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-6 text-center text-sm text-gray-400 dark:text-zinc-600"
                        >
                          No movement in this period.
                        </td>
                      </tr>
                    ) : null}
                    {account.rows.map((row) => (
                      <tr
                        key={`${row.voucherId}-${row.date}`}
                        className="border-b border-gray-100 dark:border-zinc-900"
                      >
                        <td className="px-4 py-2 text-sm text-gray-900 dark:text-white whitespace-nowrap">
                          {row.date}
                          <span className="block text-xs text-gray-500 dark:text-zinc-400">
                            {row.voucherNo ?? "—"}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-sm text-gray-600 dark:text-zinc-400">
                          {row.narration ?? row.voucherType}
                        </td>
                        <td className="px-4 py-2 text-right text-sm text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {row.debit ? formatINR(row.debit) : "—"}
                        </td>
                        <td className="px-4 py-2 text-right text-sm text-red-600 dark:text-red-400 whitespace-nowrap">
                          {row.credit ? formatINR(row.credit) : "—"}
                        </td>
                        <td className="px-4 py-2 text-right text-sm text-gray-900 dark:text-white whitespace-nowrap">
                          {formatINR(row.runningBalance)}
                          <span className="ml-1 text-xs text-gray-500 dark:text-zinc-400">
                            {row.runningSide}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
