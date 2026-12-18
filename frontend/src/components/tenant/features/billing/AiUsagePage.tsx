"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Bot, Clock, Coins, Cpu, Gauge, RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useChartColors } from "@/components/tenant/dashboard/hooks/useChartColors";
import {
  aiUsageService,
  type AiUsageEvent,
  type AiUsageSummary,
} from "@/services/ai-usage.service";

type UsagePeriod = "daily" | "weekly" | "monthly";

type ChartTooltipPayloadItem = {
  color?: string;
  name?: string;
  value?: number | string;
};

type ChartTooltipProps = {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string;
};

const PERIOD_OPTIONS: Array<{ label: string; value: UsagePeriod }> = [
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
  { label: "Monthly", value: "monthly" },
];

const PERIOD_LABELS: Record<UsagePeriod, string> = {
  daily: "Today",
  weekly: "Last 7 days",
  monthly: "Last 31 days",
};

const EMPTY_SUMMARY: AiUsageSummary = {
  totals: {
    aiCreditsIncluded: 0,
    creditUnitsUsed: 0,
    remainingCredits: 0,
    totalCharge: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    requestCount: 0,
  },
  byDate: [],
  byProvider: [],
  byModel: [],
  byPurpose: [],
};

function formatNumber(value: number) {
  return value.toLocaleString("en-IN");
}

function formatAmount(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 6,
  }).format(value);
}

function formatCompactNumber(value: number) {
  return new Intl.NumberFormat("en-IN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatCard({
  label,
  value,
  icon: Icon,
  accent,
}: {
  label: string;
  value: string;
  icon: typeof Bot;
  accent: string;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400 font-medium">
          {label}
        </span>
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: `color-mix(in srgb, ${accent} 10%, transparent)` }}
        >
          <Icon className="w-4 h-4" style={{ color: accent }} />
        </div>
      </div>
      <div className="text-xl text-gray-900 dark:text-white font-bold">
        {value}
      </div>
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
      <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
          {title}
        </h2>
        <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
          {subtitle}
        </p>
      </div>
      <div className="h-[240px] px-2 py-3">{children}</div>
    </div>
  );
}

const ChartTooltip = ({ active, payload, label }: ChartTooltipProps) => {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1 font-medium">
        {label}
      </p>
      {payload.map((entry, index) => (
        <p
          key={`${entry.name ?? "series"}-${index}`}
          className="text-xs font-semibold"
          style={{ color: entry.color }}
        >
          {entry.name}:{" "}
          {typeof entry.value === "number"
            ? formatNumber(entry.value)
            : entry.value}
        </p>
      ))}
    </div>
  );
};

export function AiUsagePage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const cc = useChartColors();
  const [summary, setSummary] = useState<AiUsageSummary>(EMPTY_SUMMARY);
  const [events, setEvents] = useState<AiUsageEvent[]>([]);
  const [period, setPeriod] = useState<UsagePeriod>("monthly");
  const [loading, setLoading] = useState(false);

  const loadUsage = useCallback(async () => {
    try {
      setLoading(true);
      const [nextSummary, nextEvents] = await Promise.all([
        aiUsageService.getTenantSummary({ period }),
        aiUsageService.getTenantEvents({ period, limit: 20 }),
      ]);
      setSummary(nextSummary);
      setEvents(nextEvents.items);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load AI usage",
      );
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const primaryCurrency = useMemo(
    () => events.find((event) => event.currency)?.currency ?? "USD",
    [events],
  );

  const usageTrend = useMemo(
    () =>
      summary.byDate.map((row) => ({
        date: row.key,
        tokens: row.totalTokens,
        requests: row.requestCount,
        charge: row.totalCharge,
      })),
    [summary.byDate],
  );

  return (
    <>
      <PageHeader
        title="AI Usage"
        breadcrumbs={[{ label: "Billing & Finance" }, { label: "AI Usage" }]}
        actions={[
          {
            label: loading ? "Refreshing" : "Refresh",
            icon: RefreshCw,
            onClick: () => void loadUsage(),
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-gray-500 dark:text-zinc-400">
            Usage window:{" "}
            <span className="font-semibold text-gray-700 dark:text-zinc-200">
              {PERIOD_LABELS[period]}
            </span>
          </div>
          <div className="inline-flex rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-1">
            {PERIOD_OPTIONS.map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={period === option.value ? "default" : "ghost"}
                className="h-7 px-3 text-xs"
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 xl:grid-cols-5 gap-3">
          <StatCard
            label="Credits Used"
            value={summary.totals.creditUnitsUsed.toFixed(4)}
            icon={Coins}
            accent="var(--brand-primary)"
          />
          <StatCard
            label="Credits Remaining"
            value={summary.totals.remainingCredits.toFixed(4)}
            icon={Gauge}
            accent="#10b981"
          />
          <StatCard
            label="Total Tokens"
            value={formatNumber(summary.totals.totalTokens)}
            icon={Cpu}
            accent="#8b5cf6"
          />
          <StatCard
            label="AI Charges"
            value={formatAmount(summary.totals.totalCharge, primaryCurrency)}
            icon={Bot}
            accent="#f59e0b"
          />
          <StatCard
            label="API Requests"
            value={formatNumber(summary.totals.requestCount)}
            icon={RefreshCw}
            accent="#ef4444"
          />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <ChartCard
            title="Token usage"
            subtitle="Input and output token volume by day."
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={usageTrend}>
                <defs>
                  <linearGradient id="aiTokenFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="var(--brand-primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                />
                <YAxis
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                  tickFormatter={formatCompactNumber}
                />
                <Tooltip content={<ChartTooltip />} />
                <Area
                  type="monotone"
                  dataKey="tokens"
                  name="Tokens"
                  stroke="var(--brand-primary)"
                  fill="url(#aiTokenFill)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="API requests"
            subtitle="AI ledger request count by day."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={usageTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                />
                <Tooltip content={<ChartTooltip />} />
                <Bar
                  dataKey="requests"
                  name="Requests"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <ChartCard
            title="Provider token mix"
            subtitle="Total tokens grouped by AI provider."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.byProvider} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                <XAxis
                  type="number"
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                  tickFormatter={formatCompactNumber}
                />
                <YAxis
                  type="category"
                  dataKey="key"
                  width={110}
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                />
                <Tooltip content={<ChartTooltip />} />
                <Bar
                  dataKey="totalTokens"
                  name="Tokens"
                  fill="#8b5cf6"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Purpose request mix"
            subtitle="AI request count grouped by workflow."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.byPurpose} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                />
                <YAxis
                  type="category"
                  dataKey="key"
                  width={150}
                  tick={{ fill: cc.tickFill, fontSize: 11 }}
                  axisLine={{ stroke: cc.axis }}
                  tickLine={{ stroke: cc.axis }}
                  tickFormatter={(value) => String(value).replaceAll("_", " ")}
                />
                <Tooltip content={<ChartTooltip />} />
                <Bar
                  dataKey="requestCount"
                  name="Requests"
                  fill="#f59e0b"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
                Per-use ledger
              </h2>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                Tokens, credits, model, duration, and sanitized runtime status.
              </p>
            </div>
            <Badge variant="outline">{events.length} latest</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-zinc-900 text-xs text-gray-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Time</th>
                  <th className="px-4 py-2 text-left font-medium">Purpose</th>
                  <th className="px-4 py-2 text-left font-medium">Model</th>
                  <th className="px-4 py-2 text-right font-medium">Tokens</th>
                  <th className="px-4 py-2 text-right font-medium">Credits</th>
                  <th className="px-4 py-2 text-right font-medium">Charge</th>
                  <th className="px-4 py-2 text-right font-medium">Runtime</th>
                  <th className="px-4 py-2 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr
                    key={event.id}
                    className="border-t border-gray-100 dark:border-zinc-900"
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-zinc-300">
                      {formatDateTime(event.createdAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-900 dark:text-white">
                      {event.purpose.replaceAll("_", " ")}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-zinc-300">
                      {event.provider} / {event.model}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700 dark:text-zinc-300">
                      {formatNumber(event.totalTokens)}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700 dark:text-zinc-300">
                      {event.creditUnits.toFixed(6)}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700 dark:text-zinc-300">
                      {formatAmount(event.totalCharge, event.currency)}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700 dark:text-zinc-300">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {event.durationMs} ms
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={event.status === "success" ? "default" : "destructive"}
                      >
                        {event.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
                {!events.length && (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-sm text-gray-500 dark:text-zinc-400"
                    >
                      No AI usage recorded for this billing period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {loading && (
          <div className="flex justify-center">
            <Button variant="ghost" disabled>
              Loading AI usage...
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
