"use client";

import { useCallback, useEffect, useState } from "react";
import { TrendingUp } from "lucide-react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyAccountingService,
  type CashFlow,
  type FinancialRatio,
  type RatioAnalysis,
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
 * Financial Analysis (§9 → Ratio Analysis, Cash & Fund Flow).
 *
 * Two views on one screen because they share a fetch and answer adjacent
 * questions: the ratios say whether the position is healthy, the cash flow says
 * where the money went. A profitable quarter that consumed cash is visible only
 * when both are on the same screen.
 */

const VIEWS = [
  { id: "ratios" as const, label: "Ratio Analysis" },
  { id: "cash-flow" as const, label: "Cash & Fund Flow" },
];

type View = (typeof VIEWS)[number]["id"];

export function FinancialAnalysisPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [view, setView] = useState<View>("ratios");
  const [range, setRange] = useState(defaultRange());
  const [analysis, setAnalysis] = useState<RatioAnalysis | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlow | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [ratios, flow] = await Promise.all([
        pharmacyAccountingService.buildRatios(range),
        pharmacyAccountingService.buildCashFlow(range),
      ]);
      setAnalysis(ratios);
      setCashFlow(flow);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the analysis"));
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
        title="Financial Analysis"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Books" },
          { label: "Financial Analysis" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <ViewTabs views={VIEWS} active={view} onChange={setView} />

        {view === "ratios" ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="Current assets"
                value={formatINR(analysis?.inputs.currentAssets ?? 0)}
              />
              <StatCard
                label="Current liabilities"
                value={formatINR(analysis?.inputs.currentLiabilities ?? 0)}
              />
              <StatCard
                label="Debtors"
                value={formatINR(analysis?.inputs.debtors ?? 0)}
              />
              <StatCard
                label="Creditors"
                value={formatINR(analysis?.inputs.creditors ?? 0)}
              />
            </div>

            <NoteBlock>
              A ratio whose denominator is zero shows as{" "}
              <span className="text-gray-700 dark:text-zinc-300">
                not applicable
              </span>{" "}
              rather than as zero. A clinic with no current liabilities has an
              undefined current ratio, and printing 0 reads as insolvent — the
              opposite of the truth.
            </NoteBlock>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(analysis?.ratios ?? []).map((ratio) => (
                <RatioCard key={ratio.key} ratio={ratio} />
              ))}
            </div>
          </>
        ) : null}

        {view === "cash-flow" && cashFlow ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="Opening cash"
                value={formatINR(cashFlow.openingCash)}
              />
              <StatCard
                label="Closing cash"
                value={formatINR(cashFlow.closingCash)}
              />
              <StatCard
                label="Net movement"
                value={formatINR(cashFlow.netMovement)}
                color={cashFlow.netMovement < 0 ? "#dc2626" : "#059669"}
              />
              <StatCard
                label="Unexplained"
                value={formatINR(Math.abs(cashFlow.unexplained))}
                color={cashFlow.unexplained !== 0 ? "#f59e0b" : undefined}
              />
            </div>

            <NoteBlock>
              Built by the indirect method: profit adjusted for the movement in
              working capital. A cash-ledger total would show only the outcome;
              this explains why — a profitable quarter that consumed cash
              because stock doubled is the case the statement exists for.
              Anything the three activities do not account for is shown as
              unexplained rather than absorbed into operating.
            </NoteBlock>

            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
              <table className="w-full">
                <tbody>
                  <SectionRow label="Operating activities" />
                  <FlowRow
                    label="Net profit for the period"
                    amount={cashFlow.operating.netProfit}
                  />
                  <FlowRow
                    label="Increase in debtors"
                    amount={-cashFlow.operating.debtorMovement}
                    hint="Money billed but not collected"
                  />
                  <FlowRow
                    label="Increase in stock"
                    amount={-cashFlow.operating.stockMovement}
                    hint="Cash converted into inventory"
                  />
                  <FlowRow
                    label="Increase in creditors"
                    amount={cashFlow.operating.creditorMovement}
                    hint="Supplier credit still unpaid"
                  />
                  <FlowRow
                    label="Movement in taxes payable"
                    amount={cashFlow.operating.taxMovement}
                  />
                  <TotalRow
                    label="Cash from operations"
                    amount={cashFlow.operating.total}
                  />

                  <SectionRow label="Investing activities" />
                  <TotalRow
                    label="Cash used in investing"
                    amount={cashFlow.investing.total}
                  />

                  <SectionRow label="Financing activities" />
                  <TotalRow
                    label="Cash from financing"
                    amount={cashFlow.financing.total}
                  />

                  <SectionRow label="Reconciliation" />
                  <FlowRow
                    label="Opening cash and bank"
                    amount={cashFlow.openingCash}
                  />
                  <FlowRow
                    label="Net movement"
                    amount={cashFlow.netMovement}
                  />
                  {cashFlow.unexplained !== 0 ? (
                    <FlowRow
                      label="Unexplained difference"
                      amount={cashFlow.unexplained}
                      hint="Posted outside the groups this statement classifies — worth finding"
                    />
                  ) : null}
                  <TotalRow
                    label="Closing cash and bank"
                    amount={cashFlow.closingCash}
                  />
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {isLoading && !analysis ? (
          <div className="py-16 text-center">
            <TrendingUp className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              Building the analysis…
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}

function RatioCard({ ratio }: { ratio: FinancialRatio }) {
  const display =
    ratio.value === null
      ? "n/a"
      : ratio.unit === "percent"
        ? `${ratio.value.toFixed(2)}%`
        : ratio.unit === "days"
          ? `${Math.round(ratio.value)} days`
          : ratio.unit === "times"
            ? `${ratio.value.toFixed(2)}×`
            : ratio.value.toFixed(2);

  return (
    <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
      <p
        className="text-xl text-gray-900 dark:text-white"
        style={{
          fontWeight: 600,
          color: ratio.value === null ? "#9ca3af" : undefined,
        }}
      >
        {display}
      </p>
      <p
        className="mt-0.5 text-xs text-gray-700 dark:text-zinc-300"
        style={{ fontWeight: 500 }}
      >
        {ratio.label}
      </p>
      <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
        {ratio.basis}
      </p>
    </div>
  );
}

function SectionRow({ label }: { label: string }) {
  return (
    <tr className="bg-gray-50 dark:bg-zinc-900 border-y border-gray-200 dark:border-zinc-800">
      <td
        colSpan={2}
        className="px-4 py-2 text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
        style={{ fontWeight: 600 }}
      >
        {label}
      </td>
    </tr>
  );
}

function FlowRow({
  label,
  amount,
  hint,
}: {
  label: string;
  amount: number;
  hint?: string;
}) {
  return (
    <tr className="border-b border-gray-100 dark:border-zinc-900">
      <td className="px-4 py-2">
        <p className="text-sm text-gray-900 dark:text-white">{label}</p>
        {hint ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">{hint}</p>
        ) : null}
      </td>
      <td
        className={`px-4 py-2 text-right text-sm whitespace-nowrap ${
          amount < 0
            ? "text-red-600 dark:text-red-400"
            : "text-gray-900 dark:text-white"
        }`}
      >
        {formatINR(amount)}
      </td>
    </tr>
  );
}

function TotalRow({ label, amount }: { label: string; amount: number }) {
  return (
    <tr className="border-b border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/40">
      <td
        className="px-4 py-2.5 text-sm text-gray-900 dark:text-white"
        style={{ fontWeight: 600 }}
      >
        {label}
      </td>
      <td
        className={`px-4 py-2.5 text-right text-sm whitespace-nowrap ${
          amount < 0
            ? "text-red-600 dark:text-red-400"
            : "text-gray-900 dark:text-white"
        }`}
        style={{ fontWeight: 600 }}
      >
        {formatINR(amount)}
      </td>
    </tr>
  );
}
