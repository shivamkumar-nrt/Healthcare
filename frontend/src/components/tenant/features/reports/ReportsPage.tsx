"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  Bot,
  Download,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { toast } from "sonner";
import { useChartColors } from "@/components/tenant/dashboard/hooks/useChartColors";
import {
  reportsService,
  type AiReportBlock,
  type AiReportMessage,
  type AiReportThread,
  type ReportCatalogData,
  type ReportDetailsData,
  type ReportPeriod,
  type ReportType,
  type ReportsAnalyticsData,
  type ReportsAnalyticsFilters,
} from "@/services/reports.service";
import {
  EMPTY_REPORTS_ANALYTICS,
  normalizeReportsAnalyticsData,
} from "./reports.helpers";
import { confirmAction } from "@/components/ui/confirm-dialog";

const ReportsAnalyticsContext = createContext<ReportsAnalyticsData>(
  EMPTY_REPORTS_ANALYTICS,
);

const REPORT_TYPES: ReportType[] = [
  "overview",
  "revenue",
  "patients",
  "appointments",
  "lab",
  "pharmacy",
  "procedures",
  "communications",
  "audit",
];

const AI_CHART_COLORS = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626"];

const aiQuestionSchema = z.object({
  question: z.string().trim().min(1, "Ask a report question").max(1000),
});

const AI_REPORT_UNAVAILABLE_MESSAGE =
  "AI Report backend is unavailable. Deploy the reports AI API before using this chat.";

type AiQuestionFormValues = z.infer<typeof aiQuestionSchema>;
type MarkdownInlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "code"; value: string }
  | { type: "link"; label: string; href: string };

type MarkdownBlock =
  | { type: "paragraph"; content: string }
  | { type: "heading"; level: 3 | 4; content: string }
  | { type: "ordered-list"; start: number; items: string[] }
  | { type: "unordered-list"; items: string[] };

const DEFAULT_REPORT_LABELS: Record<ReportType, string> = {
  overview: "Overview",
  revenue: "Revenue & Billing",
  patients: "Patients",
  appointments: "Appointments",
  lab: "Lab Analytics",
  pharmacy: "Pharmacy",
  procedures: "Procedures",
  communications: "Communications",
  audit: "Audit",
};

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "30 Days",
  custom: "Custom",
};

function isSafeMarkdownHref(href: string) {
  return /^(https?:|mailto:|tel:|\/(?!\/)|#)/i.test(href);
}

function parseMarkdownInline(content: string): MarkdownInlineToken[] {
  const tokens: MarkdownInlineToken[] = [];
  const matcher =
    /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*([^*]+)\*)/g;
  let currentIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = matcher.exec(content)) !== null) {
    if (match.index > currentIndex) {
      tokens.push({
        type: "text",
        value: content.slice(currentIndex, match.index),
      });
    }

    if (match[2]) {
      tokens.push({ type: "bold", value: match[2] });
    } else if (match[3]) {
      tokens.push({ type: "code", value: match[3] });
    } else if (match[4] && match[5]) {
      const href = match[5].trim();
      if (isSafeMarkdownHref(href)) {
        tokens.push({ type: "link", label: match[4], href });
      } else {
        tokens.push({ type: "text", value: match[0] });
      }
    } else if (match[6]) {
      tokens.push({ type: "italic", value: match[6] });
    }

    currentIndex = match.index + match[0].length;
  }

  if (currentIndex < content.length) {
    tokens.push({ type: "text", value: content.slice(currentIndex) });
  }

  return tokens;
}

function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraphLines: string[] = [];
  let orderedList: { start: number; items: string[] } | null = null;
  let unorderedList: string[] | null = null;

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      blocks.push({
        type: "paragraph",
        content: paragraphLines.join(" "),
      });
      paragraphLines = [];
    }
  };

  const flushLists = () => {
    if (orderedList) {
      blocks.push({
        type: "ordered-list",
        start: orderedList.start,
        items: orderedList.items,
      });
      orderedList = null;
    }
    if (unorderedList) {
      blocks.push({ type: "unordered-list", items: unorderedList });
      unorderedList = null;
    }
  };

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushLists();
      continue;
    }

    const heading = /^(#{2,4})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushLists();
      blocks.push({
        type: "heading",
        level: heading[1].length >= 4 ? 4 : 3,
        content: heading[2],
      });
      continue;
    }

    const ordered = /^(\d+)\.\s+(.+)$/.exec(line);
    if (ordered) {
      flushParagraph();
      if (unorderedList) {
        flushLists();
      }
      if (!orderedList) {
        orderedList = { start: Number(ordered[1]), items: [] };
      }
      orderedList.items.push(ordered[2]);
      continue;
    }

    const unordered = /^[-*]\s+(.+)$/.exec(line);
    if (unordered) {
      flushParagraph();
      if (orderedList) {
        flushLists();
      }
      if (!unorderedList) {
        unorderedList = [];
      }
      unorderedList.push(unordered[1]);
      continue;
    }

    flushLists();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushLists();

  return blocks.length > 0 ? blocks : [{ type: "paragraph", content }];
}

function renderMarkdownInline(content: string): ReactNode {
  return parseMarkdownInline(content).map((token, index) => {
    if (token.type === "bold") {
      return (
        <strong
          key={index}
          className="font-semibold text-gray-950 dark:text-white"
        >
          {token.value}
        </strong>
      );
    }
    if (token.type === "italic") {
      return <em key={index}>{token.value}</em>;
    }
    if (token.type === "code") {
      return (
        <code
          key={index}
          className="rounded bg-gray-100 dark:bg-zinc-900 px-1 py-0.5 text-[0.92em]"
        >
          {token.value}
        </code>
      );
    }
    if (token.type === "link") {
      return (
        <a
          key={index}
          href={token.href}
          className="font-medium text-[#1f8bad] underline underline-offset-2"
          target={token.href.startsWith("http") ? "_blank" : undefined}
          rel={token.href.startsWith("http") ? "noreferrer" : undefined}
        >
          {token.label}
        </a>
      );
    }
    return token.value;
  });
}

function AiMarkdownMessage({ content }: { content: string }) {
  return (
    <div className="space-y-3">
      {parseMarkdownBlocks(content).map((block, index) => {
        if (block.type === "heading") {
          const HeadingTag = block.level === 4 ? "h4" : "h3";
          return (
            <HeadingTag
              key={index}
              className="text-sm font-semibold text-gray-950 dark:text-white"
            >
              {renderMarkdownInline(block.content)}
            </HeadingTag>
          );
        }
        if (block.type === "ordered-list") {
          return (
            <ol
              key={index}
              start={block.start}
              className="list-decimal space-y-2 pl-5"
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderMarkdownInline(item)}</li>
              ))}
            </ol>
          );
        }
        if (block.type === "unordered-list") {
          return (
            <ul key={index} className="list-disc space-y-2 pl-5">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderMarkdownInline(item)}</li>
              ))}
            </ul>
          );
        }
        return <p key={index}>{renderMarkdownInline(block.content)}</p>;
      })}
    </div>
  );
}

function isReportType(value: string | null | undefined): value is ReportType {
  return REPORT_TYPES.includes(value as ReportType);
}

function toReportType(value: string | null | undefined, fallback: ReportType) {
  return isReportType(value) ? value : fallback;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function useReportsAnalytics() {
  return useContext(ReportsAnalyticsContext);
}

function isLiveReportsCompatibilityError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    /Cannot (GET|POST|PUT|PATCH|DELETE) \/api\/v1\/reports\//.test(
      error.message,
    ) ||
    error.message.includes("should not exist") ||
    error.message.includes("sent a field it should not")
  );
}

function buildLegacyAnalyticsFilters(filters: ReportsAnalyticsFilters) {
  return filters.period ? { period: filters.period } : {};
}

function hasReportsAnalyticsData(data: ReportsAnalyticsData) {
  return (
    Object.values(data.stats).some((cards) => cards.length > 0) ||
    data.monthlyRevenue.length > 0 ||
    data.revenueByDept.length > 0 ||
    data.dailyRevenue.length > 0 ||
    data.patientTrends.length > 0 ||
    data.appointmentData.length > 0 ||
    data.labTestVolume.length > 0
  );
}

// ── Helpers ──
const formatINR = (v: number) => "₹" + v.toLocaleString("en-IN");

function StatCard({
  label,
  value,
  trend,
  trendValue,
  color,
}: {
  label: string;
  value: string;
  trend?: "up" | "down" | "neutral";
  trendValue?: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-1"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
      {trend && trendValue && (
        <div className="flex items-center justify-center gap-1">
          {trend === "up" ? (
            <TrendingUp className="w-3 h-3 text-green-500" />
          ) : trend === "down" ? (
            <TrendingDown className="w-3 h-3 text-red-500" />
          ) : null}
          <span
            className={`text-[0.625rem] ${trend === "up" ? "text-green-600 dark:text-green-400" : trend === "down" ? "text-red-600 dark:text-red-400" : "text-gray-400"}`}
            style={{ fontWeight: 500 }}
          >
            {trendValue}
          </span>
        </div>
      )}
    </div>
  );
}

function StatGrid({ tab }: { tab: string }) {
  const data = useReportsAnalytics();
  const stats = data.stats[tab] ?? [];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      {stats.map((stat) => (
        <StatCard
          key={stat.label}
          label={stat.label}
          value={stat.value}
          trend={stat.trend}
          trendValue={stat.trendValue}
          color={stat.color}
        />
      ))}
    </div>
  );
}

function ChartCard({
  title,
  children,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden ${className}`}
    >
      <div className="px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800/50">
        <h3
          className="text-xs text-gray-900 dark:text-white uppercase tracking-wider"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p
        className="text-xs text-gray-500 dark:text-zinc-400 mb-1"
        style={{ fontWeight: 500 }}
      >
        {label}
      </p>
      {payload.map((p: any, i: number) => (
        <p
          key={i}
          className="text-xs"
          style={{ color: p.color, fontWeight: 600 }}
        >
          {p.name}:{" "}
          {typeof p.value === "number" &&
          (p.name.toLowerCase().includes("revenue") ||
            p.name.toLowerCase().includes("expense") ||
            p.name.toLowerCase().includes("collection") ||
            p.name.toLowerCase().includes("amount") ||
            p.name.toLowerCase().includes("target"))
            ? formatINR(p.value)
            : p.value}
        </p>
      ))}
    </div>
  );
};

// ── Tab Components ──

function OverviewTab() {
  const cc = useChartColors();
  const {
    monthlyRevenue,
    patientTrends,
    revenueByDept,
    appointmentData,
    labTestVolume,
    doctorPerformance,
    topConditions,
  } = useReportsAnalytics();
  return (
    <div className="p-4 space-y-4">
      {/* KPI Cards */}
      <StatGrid tab="overview" />

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Revenue Trend (6 Months)">
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={monthlyRevenue}>
              <defs>
                <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="var(--brand-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
                tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`}
              />
              <Tooltip content={<ChartTooltip />} />
              <Area
                type="monotone"
                dataKey="revenue"
                name="Revenue"
                stroke="var(--brand-primary)"
                fill="url(#revGrad)"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="collections"
                name="Collections"
                stroke="#10b981"
                fill="transparent"
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Patient Volume Trend">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={patientTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <Tooltip content={<ChartTooltip />} />
              <Bar
                dataKey="newPatients"
                name="New Patients"
                fill="var(--brand-primary)"
                radius={[2, 2, 0, 0]}
              />
              <Bar
                dataKey="returning"
                name="Returning"
                fill="#10b981"
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard title="Revenue by Department">
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie
                data={revenueByDept}
                cx="50%"
                cy="50%"
                innerRadius={45}
                outerRadius={75}
                paddingAngle={3}
                dataKey="value"
              >
                {revenueByDept.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap gap-x-3 gap-y-1 justify-center mt-2">
            {revenueByDept.map((d) => (
              <div key={d.name} className="flex items-center gap-1.5">
                <div
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: d.color }}
                />
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  {d.name} ({d.value}%)
                </span>
              </div>
            ))}
          </div>
        </ChartCard>

        <ChartCard title="Weekly Appointments">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={appointmentData}>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="day"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <Tooltip content={<ChartTooltip />} />
              <Bar
                dataKey="completed"
                name="Completed"
                fill="#10b981"
                stackId="a"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="noShow"
                name="No Show"
                fill="#ef4444"
                stackId="a"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="cancelled"
                name="Cancelled"
                fill="#f59e0b"
                stackId="a"
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Lab Test Volume">
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={labTestVolume}>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <Tooltip content={<ChartTooltip />} />
              <Line
                type="monotone"
                dataKey="tests"
                name="Tests"
                stroke="var(--brand-primary)"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
              <Line
                type="monotone"
                dataKey="orders"
                name="Orders"
                stroke="#8b5cf6"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Bottom Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Doctor Performance */}
        <ChartCard title="Doctor Performance (This Month)">
          <div className="space-y-2">
            {doctorPerformance.map((doc) => (
              <div
                key={doc.name}
                className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[0.625rem] text-white"
                    style={{ backgroundColor: "var(--brand-primary)", fontWeight: 700 }}
                  >
                    {doc.name
                      .split(" ")
                      .slice(1)
                      .map((n) => n[0])
                      .join("")}
                  </div>
                  <div className="min-w-0">
                    <p
                      className="text-xs text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {doc.name}
                    </p>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                      {doc.patients} patients · {doc.avgTime} min avg
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className="text-xs text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatINR(doc.revenue)}
                  </p>
                  <div className="flex items-center gap-0.5 justify-end">
                    <span className="text-[0.625rem] text-yellow-500">★</span>
                    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                      {doc.satisfaction}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>

        {/* Top Conditions */}
        <ChartCard title="Top Conditions (This Month)">
          <div className="space-y-2">
            {topConditions.map((c, idx) => (
              <div key={c.condition} className="flex items-center gap-3">
                <span
                  className="text-[0.625rem] text-gray-400 dark:text-zinc-500 w-4 text-right"
                  style={{ fontWeight: 500 }}
                >
                  {idx + 1}.
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span
                      className="text-xs text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {c.condition}
                    </span>
                    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 shrink-0 ml-2">
                      {c.count} cases ({c.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-gray-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${c.pct * 5}%`,
                        backgroundColor: "var(--brand-primary)",
                        opacity: 1 - idx * 0.08,
                      }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>
    </div>
  );
}

function RevenueTab() {
  const cc = useChartColors();
  const { monthlyRevenue, revenueByDept, dailyRevenue } = useReportsAnalytics();
  return (
    <div className="p-4 space-y-4">
      <StatGrid tab="revenue" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Revenue vs Expenses (6 Months)">
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={monthlyRevenue}>
              <defs>
                <linearGradient id="revGrad2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="var(--brand-primary)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="expGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ef4444" stopOpacity={0.1} />
                  <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
                tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`}
              />
              <Tooltip content={<ChartTooltip />} />
              <Area
                type="monotone"
                dataKey="revenue"
                name="Revenue"
                stroke="var(--brand-primary)"
                fill="url(#revGrad2)"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="expenses"
                name="Expenses"
                stroke="#ef4444"
                fill="url(#expGrad)"
                strokeWidth={1.5}
              />
              <Area
                type="monotone"
                dataKey="collections"
                name="Collections"
                stroke="#10b981"
                fill="transparent"
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Revenue by Department">
          <div className="flex items-center gap-4">
            <ResponsiveContainer width="50%" height={240}>
              <PieChart>
                <Pie
                  data={revenueByDept}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {revenueByDept.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2">
              {revenueByDept.map((d) => (
                <div key={d.name} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-2.5 h-2.5 rounded-sm"
                      style={{ backgroundColor: d.color }}
                    />
                    <span className="text-xs text-gray-700 dark:text-zinc-300">
                      {d.name}
                    </span>
                  </div>
                  <span
                    className="text-xs text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatINR(d.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Daily Revenue vs Target (This Week)">
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={dailyRevenue}>
            <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 10, fill: cc.tickFill }}
              stroke={cc.axis}
            />
            <YAxis
              tick={{ fontSize: 10, fill: cc.tickFill }}
              stroke={cc.axis}
              tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`}
            />
            <Tooltip content={<ChartTooltip />} />
            <Bar
              dataKey="revenue"
              name="Revenue"
              fill="var(--brand-primary)"
              radius={[3, 3, 0, 0]}
            />
            <Bar
              dataKey="target"
              name="Target"
              fill="rgba(107,114,128,0.15)"
              radius={[3, 3, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}

function PatientsTab() {
  const cc = useChartColors();
  const { patientTrends, patientDemographics, topConditions } =
    useReportsAnalytics();
  return (
    <div className="p-4 space-y-4">
      <StatGrid tab="patients" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Patient Volume Trend (6 Months)">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={patientTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <Tooltip content={<ChartTooltip />} />
              <Bar
                dataKey="newPatients"
                name="New Patients"
                fill="var(--brand-primary)"
                radius={[2, 2, 0, 0]}
              />
              <Bar
                dataKey="returning"
                name="Returning"
                fill="#10b981"
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Age & Gender Distribution">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={patientDemographics} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                dataKey="name"
                type="category"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
                width={40}
              />
              <Tooltip content={<ChartTooltip />} />
              <Bar
                dataKey="male"
                name="Male"
                fill="var(--brand-primary)"
                radius={[0, 2, 2, 0]}
              />
              <Bar
                dataKey="female"
                name="Female"
                fill="#f472b6"
                radius={[0, 2, 2, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <ChartCard title="Top Conditions (This Month)">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {topConditions.map((c, idx) => (
            <div key={c.condition} className="flex items-center gap-3">
              <span
                className="text-[0.625rem] text-gray-400 dark:text-zinc-500 w-4 text-right"
                style={{ fontWeight: 600 }}
              >
                {idx + 1}.
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-0.5">
                  <span
                    className="text-xs text-gray-900 dark:text-white truncate"
                    style={{ fontWeight: 500 }}
                  >
                    {c.condition}
                  </span>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 shrink-0 ml-2">
                    {c.count} ({c.pct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-gray-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${c.pct * 5}%`,
                      backgroundColor: "var(--brand-primary)",
                      opacity: 1 - idx * 0.08,
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </ChartCard>
    </div>
  );
}

function AppointmentsTab() {
  const cc = useChartColors();
  const { appointmentData, appointmentsByType, doctorPerformance } =
    useReportsAnalytics();
  return (
    <div className="p-4 space-y-4">
      <StatGrid tab="appointments" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Weekly Appointment Breakdown">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={appointmentData}>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="day"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <Tooltip content={<ChartTooltip />} />
              <Bar
                dataKey="completed"
                name="Completed"
                fill="#10b981"
                stackId="a"
              />
              <Bar dataKey="noShow" name="No Show" fill="#ef4444" stackId="a" />
              <Bar
                dataKey="cancelled"
                name="Cancelled"
                fill="#f59e0b"
                stackId="a"
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Appointments by Type">
          <div className="flex items-center gap-4">
            <ResponsiveContainer width="50%" height={240}>
              <PieChart>
                <Pie
                  data={appointmentsByType}
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={75}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {appointmentsByType.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2.5">
              {appointmentsByType.map((d) => (
                <div key={d.name} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-2.5 h-2.5 rounded-sm"
                      style={{ backgroundColor: d.color }}
                    />
                    <span className="text-xs text-gray-700 dark:text-zinc-300">
                      {d.name}
                    </span>
                  </div>
                  <span
                    className="text-xs text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {d.value}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Doctor Performance (This Month)">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-100 dark:border-zinc-800">
                <th
                  className="text-left py-2 pr-4 text-gray-600 dark:text-zinc-400"
                  style={{ fontWeight: 500 }}
                >
                  Doctor
                </th>
                <th
                  className="text-center py-2 px-3 text-gray-600 dark:text-zinc-400"
                  style={{ fontWeight: 500 }}
                >
                  Patients
                </th>
                <th
                  className="text-center py-2 px-3 text-gray-600 dark:text-zinc-400"
                  style={{ fontWeight: 500 }}
                >
                  Avg Time
                </th>
                <th
                  className="text-center py-2 px-3 text-gray-600 dark:text-zinc-400"
                  style={{ fontWeight: 500 }}
                >
                  Rating
                </th>
                <th
                  className="text-right py-2 pl-3 text-gray-600 dark:text-zinc-400"
                  style={{ fontWeight: 500 }}
                >
                  Revenue
                </th>
              </tr>
            </thead>
            <tbody>
              {doctorPerformance.map((doc) => (
                <tr
                  key={doc.name}
                  className="border-b border-gray-50 dark:border-zinc-800/50 last:border-0"
                >
                  <td className="py-2.5 pr-4">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[0.5rem] text-white shrink-0"
                        style={{ backgroundColor: "var(--brand-primary)", fontWeight: 700 }}
                      >
                        {doc.name
                          .split(" ")
                          .slice(1)
                          .map((n) => n[0])
                          .join("")}
                      </div>
                      <span
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {doc.name}
                      </span>
                    </div>
                  </td>
                  <td className="text-center py-2.5 px-3 text-gray-700 dark:text-zinc-300">
                    {doc.patients}
                  </td>
                  <td className="text-center py-2.5 px-3 text-gray-700 dark:text-zinc-300">
                    {doc.avgTime} min
                  </td>
                  <td className="text-center py-2.5 px-3">
                    <span className="text-yellow-500">★</span>{" "}
                    {doc.satisfaction}
                  </td>
                  <td
                    className="text-right py-2.5 pl-3 text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatINR(doc.revenue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}

function LabAnalyticsTab() {
  const cc = useChartColors();
  const { labTestVolume, labCategoryBreakdown, labTAT, sampleRejectionRate } =
    useReportsAnalytics();
  const latestRejection = sampleRejectionRate.at(-1) ?? {
    rate: 0,
    rejected: 0,
  };
  return (
    <div className="p-4 space-y-4">
      <StatGrid tab="lab" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Test Volume Trend (6 Months)">
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={labTestVolume}>
              <defs>
                <linearGradient id="labGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="var(--brand-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <Tooltip content={<ChartTooltip />} />
              <Area
                type="monotone"
                dataKey="tests"
                name="Tests"
                stroke="var(--brand-primary)"
                fill="url(#labGrad)"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="orders"
                name="Orders"
                stroke="#8b5cf6"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Test Category Distribution">
          <div className="flex items-center gap-4">
            <ResponsiveContainer width="50%" height={240}>
              <PieChart>
                <Pie
                  data={labCategoryBreakdown}
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={75}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {labCategoryBreakdown.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2">
              {labCategoryBreakdown.map((d) => (
                <div key={d.name} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-2.5 h-2.5 rounded-sm"
                      style={{ backgroundColor: d.color }}
                    />
                    <span className="text-xs text-gray-700 dark:text-zinc-300">
                      {d.name}
                    </span>
                  </div>
                  <span
                    className="text-xs text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {d.value}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Turnaround Time by Test">
          <div className="space-y-2.5">
            {labTAT.map((t) => {
              const pct = (t.avgHours / t.target) * 100;
              const isOverTarget = t.avgHours > t.target;
              return (
                <div key={t.test} className="flex items-center gap-3">
                  <span
                    className="text-xs text-gray-700 dark:text-zinc-300 w-24 truncate"
                    style={{ fontWeight: 500 }}
                  >
                    {t.test}
                  </span>
                  <div className="flex-1">
                    <div className="w-full h-2 bg-gray-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(pct, 100)}%`,
                          backgroundColor: isOverTarget
                            ? "#ef4444"
                            : pct > 85
                              ? "#f59e0b"
                              : "#10b981",
                        }}
                      />
                    </div>
                  </div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 w-16 text-right shrink-0">
                    {t.avgHours}h / {t.target}h
                  </span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 w-8 text-right shrink-0">
                    ({t.volume})
                  </span>
                </div>
              );
            })}
          </div>
        </ChartCard>

        <ChartCard title="Sample Rejection Rate Trend">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={sampleRejectionRate}>
              <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
              />
              <YAxis
                tick={{ fontSize: 10, fill: cc.tickFill }}
                stroke={cc.axis}
                unit="%"
              />
              <Tooltip content={<ChartTooltip />} />
              <Line
                type="monotone"
                dataKey="rate"
                name="Rejection Rate (%)"
                stroke="#ef4444"
                strokeWidth={2}
                dot={{ r: 3, fill: "#ef4444" }}
              />
            </LineChart>
          </ResponsiveContainer>
          <div className="flex items-center justify-center gap-4 mt-2">
            <div className="text-center">
              <p
                className="text-lg text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {latestRejection.rate}%
              </p>
              <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                Current Rate
              </p>
            </div>
            <div className="w-px h-8 bg-gray-200 dark:bg-zinc-700" />
            <div className="text-center">
              <p
                className="text-lg text-green-600 dark:text-green-400"
                style={{ fontWeight: 600 }}
              >
                <TrendingDown className="w-3.5 h-3.5 inline mr-1" />
                0%
              </p>
              <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                vs Last Month
              </p>
            </div>
            <div className="w-px h-8 bg-gray-200 dark:bg-zinc-700" />
            <div className="text-center">
              <p
                className="text-lg text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {latestRejection.rejected}
              </p>
              <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                Rejected This Month
              </p>
            </div>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}

// ── Main Component ──

function GenericReportTab({ report }: { report: ReportType }) {
  return (
    <div className="p-4 space-y-4">
      <StatGrid tab={report} />
    </div>
  );
}

function ReportsAnalyticsShimmer() {
  return (
    <div className="p-4 space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={`report-stat-shimmer-${index}`}
            className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-3 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <Skeleton className="mx-auto mb-2 h-6 w-16" />
            <Skeleton className="mx-auto h-3 w-24" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-[278px] w-full rounded-lg" />
        <Skeleton className="h-[278px] w-full rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Skeleton className="h-[258px] w-full rounded-lg" />
        <Skeleton className="h-[258px] w-full rounded-lg" />
        <Skeleton className="h-[258px] w-full rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-[72px] w-full rounded-lg" />
        <Skeleton className="h-[72px] w-full rounded-lg" />
      </div>
    </div>
  );
}

function ReportDetailsTable({
  details,
  loading,
  emptyMessage = "No report rows found for the selected filters.",
  onPageChange,
}: {
  details: ReportDetailsData | null;
  loading: boolean;
  emptyMessage?: string;
  onPageChange: (page: number) => void;
}) {
  const columns = details?.columns ?? [];
  const rows = details?.data ?? [];
  const meta = details?.meta;

  return (
    <div className="mx-4 mb-6 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 flex items-center justify-between gap-3">
        <h3
          className="text-xs text-gray-900 dark:text-white uppercase tracking-wider"
          style={{ fontWeight: 600 }}
        >
          Detailed Rows
        </h3>
        {meta ? (
          <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            {meta.totalItems} rows
          </span>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr className="border-b border-gray-100 dark:border-zinc-800">
              {columns.map((column) => (
                <th
                  key={column.key}
                  className="text-left py-2.5 px-3 text-gray-600 dark:text-zinc-400 whitespace-nowrap"
                  style={{ fontWeight: 600 }}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }).map((_, rowIndex) => (
                <tr
                  key={`report-detail-shimmer-${rowIndex}`}
                  className="border-b border-gray-50 last:border-0 dark:border-zinc-800/50"
                >
                  {Array.from({ length: Math.max(columns.length, 5) }).map(
                    (__, columnIndex) => (
                      <td
                        key={`report-detail-shimmer-${rowIndex}-${columnIndex}`}
                        className="px-3 py-3"
                      >
                        <Skeleton className="h-3 w-full min-w-16" />
                      </td>
                    ),
                  )}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td
                  className="px-3 py-6 text-center text-gray-500 dark:text-zinc-400"
                  colSpan={Math.max(columns.length, 1)}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={index}
                  className="border-b border-gray-50 dark:border-zinc-800/50 last:border-0"
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className="py-2.5 px-3 text-gray-700 dark:text-zinc-300 whitespace-nowrap"
                    >
                      {row[column.key] ?? "--"}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {meta ? (
        <div className="px-4 py-3 border-t border-gray-100 dark:border-zinc-800/50 flex items-center justify-between gap-3">
          <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            Page {meta.currentPage} of {Math.max(meta.totalPages, 1)}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={meta.currentPage <= 1}
              onClick={() => onPageChange(meta.currentPage - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                meta.totalPages === 0 || meta.currentPage >= meta.totalPages
              }
              onClick={() => onPageChange(meta.currentPage + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AiChartBlock({
  block,
}: {
  block: Extract<AiReportBlock, { data: unknown[] }>;
}) {
  const data = block.data;
  const primaryKey = block.yKeys[0] ?? "value";

  if (block.type === "pie_chart") {
    return (
      <ResponsiveContainer width="100%" height={220}>
        <PieChart>
          <Pie
            data={data}
            dataKey={primaryKey}
            nameKey={block.xKey}
            outerRadius={72}
            label
          >
            {data.map((_, index) => (
              <Cell
                key={index}
                fill={AI_CHART_COLORS[index % AI_CHART_COLORS.length]}
              />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  const chartBody = block.yKeys.map((key, index) => {
    const color = AI_CHART_COLORS[index % AI_CHART_COLORS.length];
    if (block.type === "line_chart") {
      return (
        <Line
          key={key}
          type="monotone"
          dataKey={key}
          stroke={color}
          strokeWidth={2}
          dot={false}
        />
      );
    }
    if (block.type === "area_chart") {
      return (
        <Area
          key={key}
          type="monotone"
          dataKey={key}
          stroke={color}
          fill={color}
          fillOpacity={0.18}
        />
      );
    }
    return <Bar key={key} dataKey={key} fill={color} radius={[3, 3, 0, 0]} />;
  });

  const ChartComponent =
    block.type === "line_chart"
      ? LineChart
      : block.type === "area_chart"
        ? AreaChart
        : BarChart;

  return (
    <ResponsiveContainer width="100%" height={240}>
      <ChartComponent data={data}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey={block.xKey} tick={{ fontSize: 11 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip />
        {chartBody}
      </ChartComponent>
    </ResponsiveContainer>
  );
}

function AiReportBlockView({ block }: { block: AiReportBlock }) {
  if (block.type === "stat_cards") {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50 text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-zinc-300">
          {block.title}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          {block.cards.map((card, index) => (
            <div
              key={`${card.label}-${index}`}
              className="p-3 border-b sm:border-r border-gray-100 dark:border-zinc-800/50"
            >
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                {card.label}
              </p>
              <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">
                {card.value}
              </p>
              {card.trendValue ? (
                <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-1">
                  {card.trendValue}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (block.type === "table") {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50 text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-zinc-300">
          {block.title}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 dark:bg-zinc-900">
              <tr className="border-b border-gray-100 dark:border-zinc-800">
                {block.columns.map((column) => (
                  <th
                    key={column.key}
                    className="text-left py-2.5 px-3 text-gray-600 dark:text-zinc-400 whitespace-nowrap"
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                <tr
                  key={index}
                  className="border-b border-gray-50 dark:border-zinc-800/50 last:border-0"
                >
                  {block.columns.map((column) => (
                    <td
                      key={column.key}
                      className="py-2.5 px-3 text-gray-700 dark:text-zinc-300 whitespace-nowrap"
                    >
                      {row[column.key] ?? "--"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-zinc-300 mb-3">
        {block.title}
      </h4>
      <AiChartBlock block={block} />
    </div>
  );
}

function AiInsightsPanel({ filters }: { filters: ReportsAnalyticsFilters }) {
  // Asking and clearing write to /reports/ai/threads, which accepts
  // ai_reporting:update (not :read) or any report / dashboard permission.
  const { can } = useAuth();
  const canAskAi =
    can("ai_reporting", "update") ||
    can("analytics.reports", ["operations", "patients", "revenue"]) ||
    can("dashboard", "read");
  const [threads, setThreads] = useState<AiReportThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiReportMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [sending, setSending] = useState(false);
  const form = useForm<AiQuestionFormValues>({
    resolver: zodResolver(aiQuestionSchema),
    defaultValues: { question: "" },
  });

  const loadThreads = useCallback((options: { selectFirst?: boolean } = {}) => {
    setLoadingThreads(true);
    reportsService
      .listAiThreads()
      .then((data) => {
        setThreads(data);
        if (options.selectFirst && data[0]) {
          setActiveThreadId((current) => current ?? data[0].id);
        }
      })
      .catch((error: unknown) => {
        if (isLiveReportsCompatibilityError(error)) {
          setThreads([]);
          toast.error(AI_REPORT_UNAVAILABLE_MESSAGE);
          return;
        }

        toast.error(
          error instanceof Error ? error.message : "Failed to load AI threads",
        );
      })
      .finally(() => setLoadingThreads(false));
  }, []);

  // Arriving with `?chat=new` (Quick Search's "Go to AI Report") means the
  // person came here to ask something new — list the saved threads in the
  // sidebar, but leave the chat itself blank instead of reopening the last one.
  const [startsOnNewChat] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("chat") === "new",
  );

  useEffect(() => {
    loadThreads({ selectFirst: !startsOnNewChat });
  }, [loadThreads, startsOnNewChat]);

  useEffect(() => {
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    reportsService
      .getAiThread(activeThreadId)
      .then((thread) => {
        setMessages(thread.messages ?? []);
      })
      .catch((error: unknown) => {
        if (isLiveReportsCompatibilityError(error)) {
          toast.error(AI_REPORT_UNAVAILABLE_MESSAGE);
          return;
        }

        toast.error(
          error instanceof Error ? error.message : "Failed to load AI thread",
        );
      });
  }, [activeThreadId]);

  const sendQuestion = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || sending) {
        return;
      }
      setSending(true);
      try {
        let threadId = activeThreadId;
        if (!threadId) {
          const thread = await reportsService
            .createAiThread({ filters })
            .catch((error: unknown) => {
              if (isLiveReportsCompatibilityError(error)) {
                throw new Error(AI_REPORT_UNAVAILABLE_MESSAGE);
              }
              throw error;
            });
          if (!thread) {
            return;
          }
          threadId = thread.id;
          setActiveThreadId(thread.id);
          setThreads((current) => [thread, ...current]);
        }

        const userMessage: AiReportMessage = {
          id: `local-${Date.now()}`,
          threadId,
          role: "user",
          content: trimmed,
          blocks: [],
          citations: [],
          followUpSuggestions: [],
          metadata: { filters },
          status: "success",
          createdAt: new Date().toISOString(),
        };
        setMessages((current) => [...current, userMessage]);
        form.reset({ question: "" });

        const assistantMessage = await reportsService
          .sendAiMessage(threadId, {
            question: trimmed,
            filters,
          })
          .catch((error: unknown) => {
            if (isLiveReportsCompatibilityError(error)) {
              throw new Error(AI_REPORT_UNAVAILABLE_MESSAGE);
            }
            throw error;
          });
        setMessages((current) => [...current, assistantMessage]);
        loadThreads();
      } catch (error: unknown) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to generate AI report insight",
        );
      } finally {
        setSending(false);
      }
    },
    [activeThreadId, filters, form, loadThreads, sending],
  );

  const onSubmit = form.handleSubmit((values) => sendQuestion(values.question));

  const deleteThread = async () => {
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    const confirmed = await confirmAction({
      title: "Delete this conversation?",
      description: "The questions and answers in it are deleted. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    try {
      await reportsService.deleteAiThread(activeThreadId);
      setThreads((current) =>
        current.filter((thread) => thread.id !== activeThreadId),
      );
      setActiveThreadId(null);
      setMessages([]);
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete AI thread",
      );
    }
  };

  const suggestions = [
    "Summarize this report for the selected filters",
    "Show the top risks in this report",
    "Create a chart for the strongest trend",
  ];
  const activeThread = threads.find((thread) => thread.id === activeThreadId);

  return (
    <div className="px-4 pt-2">
      <div className="h-[calc(100vh-160px)] min-h-[590px] overflow-hidden rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="grid h-full min-h-0 grid-cols-1 grid-rows-[auto_1fr] xl:grid-cols-[280px_1fr] xl:grid-rows-1">
          <aside className="flex max-h-[230px] min-h-0 flex-col border-b xl:max-h-none xl:border-b-0 xl:border-r border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60">
            <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-gray-200 dark:border-zinc-800 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Bot className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                  <h3 className="text-xs font-semibold text-gray-900 dark:text-white">
                    AI Report
                  </h3>
                </div>
                <p className="mt-0.5 text-[0.625rem] leading-none text-gray-500 dark:text-zinc-500">
                  {threads.length} saved thread{threads.length === 1 ? "" : "s"}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  setActiveThreadId(null);
                  setMessages([]);
                  form.reset({ question: "" });
                }}
              >
                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                New
              </Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <div className="text-[0.625rem] uppercase tracking-wider font-semibold text-gray-500 dark:text-zinc-500 mb-2">
                Recent
              </div>
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                {loadingThreads ? (
                  <>
                    <div className="h-12 rounded-md bg-white dark:bg-zinc-900 animate-pulse" />
                    <div className="h-12 rounded-md bg-white dark:bg-zinc-900 animate-pulse" />
                  </>
                ) : threads.length === 0 ? (
                  <div className="rounded-md border border-dashed border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-3 py-6 text-center">
                    <MessageSquare className="h-5 w-5 mx-auto text-gray-300 dark:text-zinc-700" />
                    <p className="text-xs text-gray-500 dark:text-zinc-400 mt-2">
                      No saved chats yet
                    </p>
                  </div>
                ) : (
                  threads.map((thread) => (
                    <button
                      key={thread.id}
                      type="button"
                      className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                        activeThreadId === thread.id
                          ? "bg-white dark:bg-zinc-900 border-[var(--brand-primary)]/40 text-gray-900 dark:text-white shadow-sm"
                          : "bg-transparent border-transparent text-gray-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-900"
                      }`}
                      onClick={() => {
                        setActiveThreadId(thread.id);
                        form.reset({ question: "" });
                      }}
                    >
                      <span className="block text-xs font-medium line-clamp-2">
                        {thread.title}
                      </span>
                      <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-1">
                        {new Date(thread.updatedAt).toLocaleDateString()}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </aside>

          <section className="flex min-h-0 flex-col bg-white dark:bg-black">
            <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-gray-200 dark:border-zinc-800 px-3 py-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
                  <Bot className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-xs font-semibold text-gray-900 dark:text-white">
                    {activeThread?.title ?? "New AI report chat"}
                  </h3>
                </div>
              </div>
              {canAskAi ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={deleteThread}
                disabled={!activeThreadId}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Clear
              </Button>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50 dark:bg-zinc-950 px-4 py-4">
              {messages.length === 0 ? (
                <div className="mx-auto flex min-h-[360px] max-w-3xl flex-col items-center justify-center text-center">
                  <div className="h-12 w-12 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-gray-900 dark:text-white">
                    Ask for a report breakdown
                  </h3>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {canAskAi && suggestions.map((suggestion) => (
                      <Button
                        key={suggestion}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 bg-white dark:bg-black"
                        onClick={() => sendQuestion(suggestion)}
                      >
                        {suggestion}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {messages.map((message) => {
                    const isUser = message.role === "user";

                    return (
                      <div
                        key={message.id}
                        className={`flex gap-2 ${isUser ? "justify-end" : "justify-start"}`}
                      >
                        {!isUser ? (
                          <div className="mt-1 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-white">
                            <Bot className="h-3.5 w-3.5" />
                          </div>
                        ) : null}
                        <div
                          className={`max-w-[min(920px,86%)] ${isUser ? "items-end" : "items-start"} flex flex-col`}
                        >
                          <div
                            className={`rounded-2xl px-3 py-2 text-sm leading-relaxed shadow-sm ${
                              isUser
                                ? "rounded-tr-sm bg-[var(--brand-primary)] text-white"
                                : "rounded-tl-sm border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black text-gray-800 dark:text-zinc-200"
                            }`}
                          >
                            {isUser ? (
                              <p className="whitespace-pre-wrap">
                                {message.content}
                              </p>
                            ) : (
                              <AiMarkdownMessage content={message.content} />
                            )}
                          </div>
                          {message.role === "assistant" ? (
                            <div className="mt-2 w-full space-y-3">
                              {message.blocks.map((block, index) => (
                                <AiReportBlockView key={index} block={block} />
                              ))}
                              {message.citations.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {message.citations.map((citation) => (
                                    <span
                                      key={`${citation.source}-${citation.label}`}
                                      className="text-[0.6875rem] px-2 py-1 rounded-full bg-white dark:bg-black border border-gray-200 dark:border-zinc-800 text-gray-600 dark:text-zinc-300"
                                    >
                                      {citation.label}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {sending ? (
                <div className="mt-4 flex gap-2">
                  <div className="mt-1 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-white">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                  <div className="rounded-2xl rounded-tl-sm border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3 shadow-sm">
                    <div className="flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-400 dark:bg-zinc-500 animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-400 dark:bg-zinc-500 animate-bounce [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-400 dark:bg-zinc-500 animate-bounce [animation-delay:300ms]" />
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {canAskAi ? (
            <form
              className="flex-shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3"
              onSubmit={onSubmit}
            >
              <div className="flex items-center gap-2">
                <Input
                  className="h-10 text-sm bg-gray-50 dark:bg-zinc-950"
                  placeholder="Ask about revenue, appointments, lab, pharmacy, audit..."
                  {...form.register("question")}
                  disabled={sending}
                />
                <Button
                  type="submit"
                  className="h-10 bg-[var(--brand-primary)] hover:bg-[#1f86aa] text-white"
                  disabled={sending}
                >
                  <Send className="h-4 w-4 mr-1.5" />
                  Ask
                </Button>
              </div>
            </form>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

export function ReportsPage() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canExportReports = can("analytics.reports", "export");
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const searchParams = useSearchParams();

  const routeReport =
    REPORT_TYPES.find((tab) => pathname.includes(`/reports/${tab}`)) ??
    (pathname.includes("/reports/activity") ||
    pathname.includes("/reports/data-changes") ||
    pathname.includes("/reports/login-history")
      ? "audit"
      : null);
  const isAiReportTab =
    pathname.includes("/reports/ai") || activeTab?.id === "ai";
  const routeDefaultReport = toReportType(
    routeReport || activeTab?.id,
    "overview",
  );
  const [report, setReport] = useState<ReportType>(() =>
    toReportType(searchParams.get("report"), routeDefaultReport),
  );
  const [period, setPeriod] = useState<ReportPeriod>(() => {
    const raw = searchParams.get("period");
    return raw === "daily" || raw === "weekly" || raw === "custom"
      ? raw
      : "monthly";
  });
  const [dateFrom, setDateFrom] = useState(
    searchParams.get("dateFrom") ?? todayKey(),
  );
  const [dateTo, setDateTo] = useState(
    searchParams.get("dateTo") ?? todayKey(),
  );
  const [branchId, setBranchId] = useState(
    searchParams.get("branchId") ?? "all",
  );
  const [departmentId, setDepartmentId] = useState(
    searchParams.get("departmentId") ?? "all",
  );
  const [doctorId, setDoctorId] = useState(
    searchParams.get("doctorId") ?? "all",
  );
  const [patientId, setPatientId] = useState(
    searchParams.get("patientId") ?? "all",
  );
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [paymentMethod, setPaymentMethod] = useState(
    searchParams.get("paymentMethod") ?? "",
  );
  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  const [page, setPage] = useState(Number(searchParams.get("page") ?? 1));
  const [catalog, setCatalog] = useState<ReportCatalogData | null>(null);
  const [analytics, setAnalytics] = useState<ReportsAnalyticsData>(
    EMPTY_REPORTS_ANALYTICS,
  );
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [details, setDetails] = useState<ReportDetailsData | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const baseReportFilters = useMemo<ReportsAnalyticsFilters>(
    () => ({
      report,
      period,
      ...(period === "custom" ? { dateFrom, dateTo } : {}),
      ...(branchId !== "all" ? { branchId } : {}),
      ...(departmentId !== "all" ? { departmentId } : {}),
      ...(doctorId !== "all" ? { doctorId } : {}),
      ...(patientId !== "all" ? { patientId } : {}),
      ...(status.trim() ? { status: status.trim() } : {}),
      ...(paymentMethod.trim() ? { paymentMethod: paymentMethod.trim() } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    }),
    [
      branchId,
      dateFrom,
      dateTo,
      departmentId,
      doctorId,
      patientId,
      paymentMethod,
      period,
      report,
      search,
      status,
    ],
  );
  const reportFilters = useMemo<ReportsAnalyticsFilters>(
    () => ({
      ...baseReportFilters,
      page,
      limit: 25,
    }),
    [baseReportFilters, page],
  );
  const shouldLoadDetails = useMemo(
    () =>
      report !== "overview" ||
      page > 1 ||
      branchId !== "all" ||
      departmentId !== "all" ||
      doctorId !== "all" ||
      patientId !== "all" ||
      Boolean(status.trim()) ||
      Boolean(paymentMethod.trim()) ||
      Boolean(search.trim()),
    [
      branchId,
      departmentId,
      doctorId,
      page,
      patientId,
      paymentMethod,
      report,
      search,
      status,
    ],
  );

  useEffect(() => {
    reportsService
      .getCatalog()
      .then(setCatalog)
      .catch((error: unknown) => {
        if (isLiveReportsCompatibilityError(error)) {
          return;
        }

        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load report filters",
        );
      });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set("report", report);
    params.set("period", period);
    if (period === "custom") {
      params.set("dateFrom", dateFrom);
      params.set("dateTo", dateTo);
    }
    if (branchId !== "all") params.set("branchId", branchId);
    if (departmentId !== "all") params.set("departmentId", departmentId);
    if (doctorId !== "all") params.set("doctorId", doctorId);
    if (patientId !== "all") params.set("patientId", patientId);
    if (status.trim()) params.set("status", status.trim());
    if (paymentMethod.trim()) params.set("paymentMethod", paymentMethod.trim());
    if (search.trim()) params.set("search", search.trim());
    if (page > 1) params.set("page", String(page));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [
    branchId,
    dateFrom,
    dateTo,
    departmentId,
    doctorId,
    page,
    patientId,
    paymentMethod,
    period,
    report,
    router,
    pathname,
    search,
    status,
  ]);

  useEffect(() => {
    let isCurrent = true;

    if (isAiReportTab) {
      return () => {
        isCurrent = false;
      };
    }

    const cachedAnalytics =
      reportsService.getCachedAnalytics(baseReportFilters);
    if (cachedAnalytics) {
      queueMicrotask(() => {
        if (isCurrent) {
          setAnalytics(normalizeReportsAnalyticsData(cachedAnalytics));
          setAnalyticsLoading(false);
        }
      });
    } else {
      queueMicrotask(() => {
        if (isCurrent) {
          setAnalyticsLoading(true);
        }
      });
    }

    const loadAnalytics = async () => {
      try {
        return await reportsService.getAnalytics(baseReportFilters, {
          forceRefresh: Boolean(cachedAnalytics),
        });
      } catch (error) {
        if (!isLiveReportsCompatibilityError(error)) {
          throw error;
        }

        return reportsService.getAnalytics(
          buildLegacyAnalyticsFilters(baseReportFilters),
        );
      }
    };

    const loadDetails = async () => {
      try {
        return await reportsService.getDetails(reportFilters);
      } catch (error) {
        if (isLiveReportsCompatibilityError(error)) {
          return null;
        }

        throw error;
      }
    };

    loadAnalytics()
      .then((analyticsData) => {
        if (isCurrent) {
          setAnalytics(normalizeReportsAnalyticsData(analyticsData));
        }
      })
      .catch((error: unknown) => {
        if (isCurrent) {
          setAnalytics(EMPTY_REPORTS_ANALYTICS);
          toast.error(
            error instanceof Error ? error.message : "Failed to load reports",
          );
        }
      })
      .finally(() => {
        if (isCurrent) {
          setAnalyticsLoading(false);
        }
      });

    if (!shouldLoadDetails) {
      queueMicrotask(() => {
        if (isCurrent) {
          setDetails(null);
          setDetailsLoading(false);
        }
      });
    } else {
      queueMicrotask(() => {
        if (isCurrent) setDetailsLoading(true);
      });
      loadDetails()
        .then((detailsData) => {
          if (isCurrent) {
            setDetails(detailsData);
          }
        })
        .catch((error: unknown) => {
          if (isCurrent) {
            setDetails(null);
            toast.error(
              error instanceof Error
                ? error.message
                : "Failed to load report details",
            );
          }
        })
        .finally(() => {
          if (isCurrent) setDetailsLoading(false);
        });
    }

    return () => {
      isCurrent = false;
    };
  }, [baseReportFilters, isAiReportTab, reportFilters, shouldLoadDetails]);

  const handleExport = useCallback(
    (format: "csv" | "pdf") => {
      window.open(
        reportsService.getExportUrl(baseReportFilters, format),
        "_blank",
        "noopener,noreferrer",
      );
    },
    [baseReportFilters],
  );

  const resetFilters = useCallback(() => {
    setPeriod("monthly");
    setDateFrom(todayKey());
    setDateTo(todayKey());
    setBranchId("all");
    setDepartmentId("all");
    setDoctorId("all");
    setPatientId("all");
    setStatus("");
    setPaymentMethod("");
    setSearch("");
    setPage(1);
  }, []);

  const reportOptions =
    catalog?.reports ??
    REPORT_TYPES.map((id) => ({
      id,
      label: DEFAULT_REPORT_LABELS[id],
      description: "",
      permission: "",
    }));
  const activeReportLabel = isAiReportTab
    ? "AI Report"
    : (reportOptions.find((option) => option.id === report)?.label ??
      DEFAULT_REPORT_LABELS[report]);
  const shouldShowAnalyticsShimmer =
    !isAiReportTab && analyticsLoading && !hasReportsAnalyticsData(analytics);
  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col md:flex-row gap-3">
          <Select
            value={report}
            onValueChange={(value) => {
              setReport(value as ReportType);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full md:w-[190px] h-9 text-sm">
              <SelectValue placeholder="Report" />
            </SelectTrigger>
            <SelectContent>
              {reportOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={period}
            onValueChange={(value) => {
              setPeriod(value as ReportPeriod);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
              <SelectValue placeholder="Period" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(PERIOD_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {period === "custom" ? (
            <>
              <Input
                className="w-full md:w-[160px] h-9 text-sm"
                type="date"
                value={dateFrom}
                onChange={(event) => {
                  setDateFrom(event.target.value);
                  setPage(1);
                }}
              />
              <Input
                className="w-full md:w-[160px] h-9 text-sm"
                type="date"
                value={dateTo}
                onChange={(event) => {
                  setDateTo(event.target.value);
                  setPage(1);
                }}
              />
            </>
          ) : null}
          <Input
            className="flex-1 min-w-[220px] h-9 text-sm"
            placeholder="Search reports"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full md:w-auto"
            onClick={resetFilters}
          >
            Reset
          </Button>
        </div>
        <div className="flex flex-col md:flex-row gap-3">
          <Select
            value={branchId}
            onValueChange={(value) => {
              setBranchId(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
              <SelectValue placeholder="Branch" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {(catalog?.filterOptions.branches ?? []).map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={departmentId}
            onValueChange={(value) => {
              setDepartmentId(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
              <SelectValue placeholder="Department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Departments</SelectItem>
              {(catalog?.filterOptions.departments ?? []).map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={doctorId}
            onValueChange={(value) => {
              setDoctorId(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
              <SelectValue placeholder="Doctor" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Doctors</SelectItem>
              {(catalog?.filterOptions.doctors ?? []).map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={patientId}
            onValueChange={(value) => {
              setPatientId(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
              <SelectValue placeholder="Patient" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Patients</SelectItem>
              {(catalog?.filterOptions.patients ?? []).map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            className="w-full md:w-[160px] h-9 text-sm"
            placeholder="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          />
          <Input
            className="w-full md:w-[170px] h-9 text-sm"
            placeholder="Payment method"
            value={paymentMethod}
            onChange={(event) => {
              setPaymentMethod(event.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
    </Card>
  );

  return (
    <ReportsAnalyticsContext.Provider value={analytics}>
      <PageHeader
        title="Reports & Analytics"
        breadcrumbs={[{ label: "Reports" }, { label: activeReportLabel }]}
        actions={[
          ...(isAiReportTab || !canExportReports
            ? []
            : [
                {
                  label: "Export PDF",
                  icon: Download,
                  onClick: () => handleExport("pdf"),
                  variant: "outline" as const,
                },
              ]),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        // The AI tab is a conversation, not a table: the report/period/branch
        // row filters nothing on screen there, so it is left off rather than
        // sitting above the chat implying it does something.
        filterPanel={isAiReportTab ? undefined : filterPanel}
      />

      {isAiReportTab ? (
        <AiInsightsPanel filters={baseReportFilters} />
      ) : shouldShowAnalyticsShimmer ? (
        <>
          <ReportsAnalyticsShimmer />
          <ReportDetailsTable details={null} loading onPageChange={setPage} />
        </>
      ) : (
        <>
          {report === "overview" && <OverviewTab />}
          {report === "revenue" && <RevenueTab />}
          {report === "patients" && <PatientsTab />}
          {report === "appointments" && <AppointmentsTab />}
          {report === "lab" && <LabAnalyticsTab />}
          {["pharmacy", "procedures", "communications", "audit"].includes(
            report,
          ) && <GenericReportTab report={report} />}
          <ReportDetailsTable
            details={details}
            loading={detailsLoading}
            emptyMessage={
              shouldLoadDetails
                ? "No report rows found for the selected filters."
                : "Detailed rows load when you open a focused report or apply filters."
            }
            onPageChange={setPage}
          />
        </>
      )}
    </ReportsAnalyticsContext.Provider>
  );
}
