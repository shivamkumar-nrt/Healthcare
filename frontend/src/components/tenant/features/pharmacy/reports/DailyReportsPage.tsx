"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyService,
  type PharmacyDayEndReport,
  type PharmacyOpsKpiReport,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  ViewTabs,
  errorMessage,
  formatINR,
  todayISO,
} from "../accounting/accounting-ui";

/**
 * The everyday operational pack (§5 and §8 Daily Reports).
 *
 * Distinct from Reports next door, and the difference is who opens it and
 * when: a pharmacist opens this at closing time to answer "how did today go
 * and does the drawer balance", while an owner opens Reports at month end to
 * answer "how is the business doing". Merging them produced a screen that
 * served neither — fifteen analytical tabs that a counter had to scroll past
 * to find the day's takings.
 *
 * Everything here is one day (or one short window) wide on purpose.
 */

const VIEWS = [
  { id: "day-end" as const, label: "Daily Working" },
  { id: "payment-mode" as const, label: "Mode of Payment" },
  { id: "kpis" as const, label: "Business Analysis" },
];

type View = (typeof VIEWS)[number]["id"];

export function DailyReportsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [view, setView] = useState<View>("day-end");
  const [date, setDate] = useState(todayISO());
  const [dayEnd, setDayEnd] = useState<PharmacyDayEndReport | null>(null);
  const [kpis, setKpis] = useState<PharmacyOpsKpiReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [day, ops] = await Promise.all([
        pharmacyService.buildDayEndReport({ date }),
        pharmacyService
          .buildOpsKpiReport({ dateFrom: date, dateTo: date })
          .catch(() => null),
      ]);
      setDayEnd(day);
      setKpis(ops);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the daily report"));
    } finally {
      setIsLoading(false);
    }
  }, [date]);

  useEffect(() => {
    void load();
  }, [load]);

  const filterPanel = (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-500 dark:text-zinc-400">Date</span>
      <Input
        type="date"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        className="h-9 w-[160px] text-sm"
      />
    </div>
  );

  return (
    <>
      <PageHeader
        title="Daily Reports"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/reports") },
          { label: "Reports" },
          { label: "Daily Reports" },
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

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Bills" value={dayEnd?.billCount ?? 0} />
          <StatCard
            label="Billed"
            value={formatINR(dayEnd?.billedAmount ?? 0)}
          />
          <StatCard
            label="Expected in drawer"
            value={formatINR(dayEnd?.expectedCash ?? 0)}
          />
          <StatCard
            label="Outstanding on the day"
            value={formatINR(dayEnd?.dueAmount ?? 0)}
            color={(dayEnd?.dueAmount ?? 0) > 0 ? "#f59e0b" : undefined}
          />
        </div>

        {view === "day-end" ? (
          <>
            <NoteBlock>
              The expected cash figure is what should be in the drawer, not what
              is. Counting it is a separate step — the closure register in
              Reports records what was actually there, and the gap between the
              two is the only thing that catches a shortfall on the night rather
              than weeks later.
            </NoteBlock>

            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
              <table className="w-full">
                <tbody>
                  <SummaryRow
                    label="Bills raised"
                    value={String(dayEnd?.billCount ?? 0)}
                  />
                  <SummaryRow
                    label="Adjustments and returns"
                    value={String(dayEnd?.adjustmentCount ?? 0)}
                  />
                  <SummaryRow
                    label="Billed amount"
                    value={formatINR(dayEnd?.billedAmount ?? 0)}
                  />
                  <SummaryRow
                    label="Settled from patient advances"
                    value={formatINR(dayEnd?.walletSettled ?? 0)}
                    hint="Money topped up earlier — never today's cash"
                  />
                  <SummaryRow
                    label="Left on credit"
                    value={formatINR(dayEnd?.dueAmount ?? 0)}
                  />
                  <SummaryRow
                    label="Expected in the drawer"
                    value={formatINR(dayEnd?.expectedCash ?? 0)}
                    emphasis
                  />
                  <SummaryRow
                    label="Expected banked / on card rails"
                    value={formatINR(dayEnd?.expectedBanked ?? 0)}
                  />
                  <SummaryRow
                    label="Total takings"
                    value={formatINR(dayEnd?.expectedTotal ?? 0)}
                    emphasis
                  />
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {view === "payment-mode" ? (
          <>
            <NoteBlock>
              Collected and refunded are shown separately as well as netted. A
              day that took ₹40,000 and refunded ₹12,000 nets to the same figure
              as a quiet ₹28,000 day and is nothing like it.
            </NoteBlock>

            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                    <th className="px-4 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                      Method
                    </th>
                    <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                      Collected
                    </th>
                    <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                      Refunded
                    </th>
                    <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                      Net
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(dayEnd?.methods ?? []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-sm text-gray-400 dark:text-zinc-600"
                      >
                        Nothing was taken on this day.
                      </td>
                    </tr>
                  ) : null}
                  {(dayEnd?.methods ?? []).map((method) => (
                    <tr
                      key={method.method}
                      className="border-b border-gray-100 dark:border-zinc-900"
                    >
                      <td className="px-4 py-2.5">
                        <Badge variant="outline">{method.method}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right text-sm text-emerald-600 dark:text-emerald-400">
                        {formatINR(method.collected)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-sm text-red-600 dark:text-red-400">
                        {method.refunded ? formatINR(method.refunded) : "—"}
                      </td>
                      <td
                        className="px-4 py-2.5 text-right text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {formatINR(method.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {view === "kpis" ? (
          <>
            <NoteBlock>
              A single day is a small sample — one busy afternoon moves every
              figure here. These are most useful read against the same day last
              week rather than on their own.
            </NoteBlock>

            {kpis ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <StatCard
                  label="Bills per day"
                  value={kpis.bills.perDay.toFixed(1)}
                />
                <StatCard
                  label="Average bill"
                  value={formatINR(kpis.bills.averageValue)}
                />
                <StatCard
                  label="Items per bill"
                  value={kpis.bills.averageItems.toFixed(1)}
                />
                <StatCard
                  label="Net sales"
                  value={formatINR(kpis.netSales)}
                />
                <StatCard
                  label="From a prescription"
                  value={`${kpis.prescriptionLinkedPercent.toFixed(1)}%`}
                  hint="the rest walked in"
                />
                <StatCard
                  label="Stock-outs"
                  value={kpis.stockOuts}
                  color={kpis.stockOuts > 0 ? "#dc2626" : undefined}
                />
                <StatCard
                  label="Near-expiry at risk"
                  value={formatINR(kpis.nearExpiryValueAtRisk)}
                  color={
                    kpis.nearExpiryValueAtRisk > 0 ? "#f59e0b" : undefined
                  }
                />
                <StatCard
                  label="Refill reminders returned"
                  value={`${kpis.reminderOutcome.returnRatePercent.toFixed(1)}%`}
                  hint={`${kpis.reminderOutcome.patientsReturned} of ${kpis.reminderOutcome.patientsReminded}`}
                />
              </div>
            ) : (
              <div className="py-12 text-center">
                <CalendarClock className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  No operational figures for this day.
                </p>
              </div>
            )}
          </>
        ) : null}
      </div>
    </>
  );
}

function SummaryRow({
  label,
  value,
  hint,
  emphasis,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <tr
      className={`border-b border-gray-100 dark:border-zinc-900 ${
        emphasis ? "bg-gray-50/60 dark:bg-zinc-900/40" : ""
      }`}
    >
      <td className="px-4 py-2.5">
        <p
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: emphasis ? 600 : 400 }}
        >
          {label}
        </p>
        {hint ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">{hint}</p>
        ) : null}
      </td>
      <td
        className="px-4 py-2.5 text-right text-sm text-gray-900 dark:text-white whitespace-nowrap"
        style={{ fontWeight: emphasis ? 600 : 400 }}
      >
        {value}
      </td>
    </tr>
  );
}
