"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck } from "lucide-react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type FinalAccounts,
  type StatementLine,
} from "@/services/pharmacy-accounting.service";

import {
  BalanceBanner,
  NoteBlock,
  StatCard,
  ViewTabs,
  defaultRange,
  errorMessage,
  formatINR,
} from "./accounting-ui";

/**
 * Trading Account, Profit & Loss and Balance Sheet (§9).
 *
 * One screen and one fetch for all three, because the second is derived from
 * the first and the third from both. Three screens would each re-read the
 * ledger, and a voucher posted between two of them would leave a balance sheet
 * that does not tie to the P&L a user saw a second earlier — a discrepancy
 * with no cause anybody could find afterwards.
 *
 * Rendered as the two-sided T-accounts an accountant expects rather than as a
 * flat list of figures. The shape carries information: which side a number
 * falls on is half of what it means.
 */

type View = "trading" | "pnl" | "balance-sheet";

const VIEWS = [
  { id: "trading" as const, label: "Trading Account" },
  { id: "pnl" as const, label: "Profit & Loss" },
  { id: "balance-sheet" as const, label: "Balance Sheet" },
];

export function FinalAccountsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [view, setView] = useState<View>("trading");
  const [range, setRange] = useState(defaultRange());
  const [accounts, setAccounts] = useState<FinalAccounts | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setAccounts(
        await pharmacyAccountingService.buildFinalAccounts({
          from: range.from,
          to: range.to,
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the final accounts"));
    } finally {
      setIsLoading(false);
    }
  }, [range.from, range.to]);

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

  const result = accounts
    ? accounts.profitAndLoss.netProfit || -accounts.profitAndLoss.netLoss
    : 0;

  /**
   * The statement holds stock but no trade, so its profit is not a result.
   *
   * Caught by opening this screen against a real pharmacy: ₹23 lakh of stock,
   * no voucher posted against it, and the page confidently reported the whole
   * stock value as net profit with a *negative* cost of goods sold. The sums
   * were right — the closing stock has nothing on the debit side to be earned
   * against — and the screen was still lying, in the direction where somebody
   * reads a large profit and believes it.
   *
   * So the figures are withheld rather than corrected. There is no better
   * number to show; there is only the truth that this is a stock valuation
   * with no books behind it yet.
   */
  const untraded = accounts?.trading.hasNoPostedTrade ?? false;

  return (
    <>
      <PageHeader
        title="Final Accounts"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Final Accounts" },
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
          <StatCard
            label="Net sales"
            value={formatINR(accounts?.trading.netSales ?? 0)}
          />
          <StatCard
            label="Cost of goods sold"
            value={
              untraded ? "—" : formatINR(accounts?.trading.costOfGoodsSold ?? 0)
            }
            hint={untraded ? "no purchases posted" : undefined}
          />
          <StatCard
            label={
              untraded
                ? "Gross profit"
                : accounts?.trading.grossLoss
                  ? "Gross loss"
                  : "Gross profit"
            }
            value={
              untraded
                ? "—"
                : formatINR(
                    accounts?.trading.grossLoss ||
                      accounts?.trading.grossProfit ||
                      0,
                  )
            }
            color={
              untraded
                ? undefined
                : accounts?.trading.grossLoss
                  ? "#dc2626"
                  : "#059669"
            }
            hint={untraded ? "not a trading result" : undefined}
          />
          <StatCard
            label={untraded ? "Net profit" : result < 0 ? "Net loss" : "Net profit"}
            value={untraded ? "—" : formatINR(Math.abs(result))}
            color={untraded ? undefined : result < 0 ? "#dc2626" : "#059669"}
            hint={untraded ? "not a trading result" : undefined}
          />
        </div>

        {untraded ? (
          <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30">
            <p
              className="text-xs text-amber-800 dark:text-amber-300"
              style={{ fontWeight: 600 }}
            >
              These are not trading results. Nothing has been posted to the
              books for this period.
            </p>
            <p className="mt-1 text-xs text-amber-700/90 dark:text-amber-400/80">
              The pharmacy holds{" "}
              {formatINR(accounts?.closingStock ?? 0)} of stock, and no purchase
              or sale voucher stands behind it — so the closing stock has
              nothing on the debit side to be earned against. Left alone, the
              arithmetic would report that entire figure as profit and a
              negative cost of goods sold: both correct, both meaningless. The
              statement below still shows what is there; the profit figures are
              withheld until the books have something in them.
            </p>
          </div>
        ) : accounts ? (
          <BalanceBanner
            isBalanced={accounts.balanceSheet.isBalanced}
            difference={accounts.balanceSheet.difference}
            balancedLabel={`Assets and liabilities agree as at ${accounts.balanceSheet.asOn}, with the period result carried into capital.`}
            context="Assets do not equal liabilities. The usual cause is an opening balance that was entered on one side only — check Ledger Master, then the Trial Balance."
          />
        ) : null}

        <ViewTabs views={VIEWS} active={view} onChange={setView} />

        <NoteBlock>
          Closing stock is taken from the batch register at batch-actual cost —{" "}
          {formatINR(accounts?.closingStock ?? 0)} — rather than from the
          Stock-in-Hand ledger, which only moves when somebody posts a journal.
          A gross profit built on the ledger figure is wrong by exactly the
          amount nobody got round to booking.
        </NoteBlock>

        {isLoading && !accounts ? (
          <div className="py-16 text-center">
            <BookOpenCheck className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              Building the accounts…
            </p>
          </div>
        ) : null}

        {accounts && view === "trading" ? (
          <TAccount
            leftTitle="Dr — Trading Account"
            rightTitle="Cr"
            left={accounts.trading.debitSide}
            right={accounts.trading.creditSide}
            leftTotal={accounts.trading.totalDebit}
            rightTotal={accounts.trading.totalCredit}
            balancingLabel={
              accounts.trading.grossLoss ? "Gross Loss c/d" : "Gross Profit c/d"
            }
            balancingAmount={
              accounts.trading.grossLoss || accounts.trading.grossProfit
            }
            balancingOn={accounts.trading.grossLoss ? "right" : "left"}
          />
        ) : null}

        {accounts && view === "pnl" ? (
          <TAccount
            leftTitle="Dr — Profit & Loss Account"
            rightTitle="Cr"
            left={accounts.profitAndLoss.debitSide}
            right={accounts.profitAndLoss.creditSide}
            leftTotal={accounts.profitAndLoss.totalDebit}
            rightTotal={accounts.profitAndLoss.totalCredit}
            balancingLabel={
              accounts.profitAndLoss.netLoss ? "Net Loss" : "Net Profit"
            }
            balancingAmount={
              accounts.profitAndLoss.netLoss || accounts.profitAndLoss.netProfit
            }
            balancingOn={accounts.profitAndLoss.netLoss ? "right" : "left"}
          />
        ) : null}

        {accounts && view === "balance-sheet" ? (
          <TAccount
            leftTitle="Liabilities"
            rightTitle="Assets"
            left={accounts.balanceSheet.liabilities}
            right={accounts.balanceSheet.assets}
            leftTotal={accounts.balanceSheet.totalLiabilities}
            rightTotal={accounts.balanceSheet.totalAssets}
          />
        ) : null}
      </div>
    </>
  );
}

/**
 * A two-column statement, the way a ledger prints one.
 *
 * The balancing figure is passed separately rather than pushed into the
 * shorter side's list, because it is not a ledger — it is the difference, and
 * showing it in the same weight as a real account would invite somebody to go
 * looking for the ledger it came from.
 */
function TAccount({
  leftTitle,
  rightTitle,
  left,
  right,
  leftTotal,
  rightTotal,
  balancingLabel,
  balancingAmount,
  balancingOn,
}: {
  leftTitle: string;
  rightTitle: string;
  left: StatementLine[];
  right: StatementLine[];
  leftTotal: number;
  rightTotal: number;
  balancingLabel?: string;
  balancingAmount?: number;
  balancingOn?: "left" | "right";
}) {
  const grandTotal = Math.max(
    leftTotal + (balancingOn === "left" ? (balancingAmount ?? 0) : 0),
    rightTotal + (balancingOn === "right" ? (balancingAmount ?? 0) : 0),
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <StatementColumn
        title={leftTitle}
        lines={left}
        balancingLabel={balancingOn === "left" ? balancingLabel : undefined}
        balancingAmount={balancingOn === "left" ? balancingAmount : undefined}
        total={grandTotal}
      />
      <StatementColumn
        title={rightTitle}
        lines={right}
        balancingLabel={balancingOn === "right" ? balancingLabel : undefined}
        balancingAmount={balancingOn === "right" ? balancingAmount : undefined}
        total={grandTotal}
      />
    </div>
  );
}

function StatementColumn({
  title,
  lines,
  balancingLabel,
  balancingAmount,
  total,
}: {
  title: string;
  lines: StatementLine[];
  balancingLabel?: string;
  balancingAmount?: number;
  total: number;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
      <div className="px-4 py-2.5 bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800">
        <p
          className="text-xs text-gray-700 dark:text-zinc-300 uppercase tracking-wider"
          style={{ fontWeight: 600 }}
        >
          {title}
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <tbody>
            {lines.length === 0 && !balancingLabel ? (
              <tr>
                <td
                  colSpan={2}
                  className="px-4 py-6 text-center text-sm text-gray-400 dark:text-zinc-600"
                >
                  Nothing on this side.
                </td>
              </tr>
            ) : null}

            {lines.map((line, index) => (
              <tr
                key={`${line.ledgerAccountId ?? line.label}-${index}`}
                className="border-b border-gray-100 dark:border-zinc-900"
              >
                <td className="px-4 py-2">
                  <p className="text-sm text-gray-900 dark:text-white">
                    {line.label}
                  </p>
                  {line.group ? (
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {line.group}
                    </p>
                  ) : null}
                </td>
                <td className="px-4 py-2 text-right text-sm text-gray-900 dark:text-white whitespace-nowrap">
                  {formatINR(line.amount)}
                </td>
              </tr>
            ))}

            {balancingLabel && balancingAmount ? (
              <tr className="border-b border-gray-100 dark:border-zinc-900 bg-gray-50/60 dark:bg-zinc-900/40">
                <td className="px-4 py-2">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {balancingLabel}
                  </p>
                </td>
                <td
                  className="px-4 py-2 text-right text-sm text-gray-900 dark:text-white whitespace-nowrap"
                  style={{ fontWeight: 600 }}
                >
                  {formatINR(balancingAmount)}
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="bg-gray-100 dark:bg-zinc-900">
              <td
                className="px-4 py-2.5 text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Total
              </td>
              <td
                className="px-4 py-2.5 text-right text-sm text-gray-900 dark:text-white whitespace-nowrap"
                style={{ fontWeight: 600 }}
              >
                {formatINR(total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
