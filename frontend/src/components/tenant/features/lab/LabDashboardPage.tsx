"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  FlaskConical,
  TrendingUp,
  Clock,
  CheckCircle,
  AlertTriangle,
  Microscope,
  FileText,
  Droplets,
  Activity,
  ClipboardList,
  Timer,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { LAB_SHIMMER_MIN_VISIBLE_MS, LabPageSkeleton } from "@/components/tenant/features/lab/LabPageSkeleton";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { useChartColors } from "@/components/tenant/dashboard/hooks/useChartColors";
import { labService, LabDashboard } from "@/services/lab.service";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1" style={{ fontWeight: 500 }}>{label}</p>
      {payload.map((entry: any, index: number) => (
        <p key={index} className="text-xs" style={{ color: entry.color, fontWeight: 600 }}>
          {entry.name}: {entry.value}
        </p>
      ))}
    </div>
  );
};

export function LabDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: POST orders is tenant:diagnostics.laboratory:orders;
  // the dashboard itself also opens to :results holders.
  const canCreateOrder = can("diagnostics.laboratory", "orders");
  const cc = useChartColors();
  const [dashboard, setDashboard] = useState<LabDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadDashboard = async () => {
      const startedAt = Date.now();
      try {
        setDashboard(await labService.getDashboard());
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load lab dashboard");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };
    void loadDashboard();
  }, []);

  const distribution = useMemo(
    () =>
      (dashboard?.testCategoryDistribution ?? []).map((item: any, index: number) => ({
        ...item,
        color: ["var(--brand-primary)", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#6b7280"][index % 6],
      })),
    [dashboard],
  );

  if (loading) {
    return (
      <>
        <PageHeader
          title="Lab Dashboard"
          breadcrumbs={[{ label: "Lab & Diagnostics" }, { label: "Dashboard" }]}
          actions={canCreateOrder ? [
            {
              label: "New Lab Order",
              icon: FlaskConical,
              onClick: () => navigateTo("/lab/orders/create"),
              variant: "primary" as const,
            },
          ] : []}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <LabPageSkeleton variant="dashboard" />
      </>
    );
  }

  if (!dashboard) {
    return null;
  }

  return (
    <>
      <PageHeader
        title="Lab Dashboard"
        breadcrumbs={[{ label: "Lab & Diagnostics" }, { label: "Dashboard" }]}
        actions={canCreateOrder ? [
          {
            label: "New Lab Order",
            icon: FlaskConical,
            onClick: () => navigateTo("/lab/orders/create"),
            variant: "primary" as const,
          },
        ] : []}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricCard label="Today's Orders" value={String(dashboard.todaysOrders)} icon={ClipboardList} accent="var(--brand-primary)" sub={<><TrendingUp className="w-3 h-3" /> Live</>} />
          <MetricCard label="Pending Reports" value={String(dashboard.pendingReports)} icon={Clock} accent="#f59e0b" sub={`${dashboard.pendingReports} pending`} />
          <MetricCard label="Avg TAT" value={`${dashboard.averageTatHours}`} suffix="hrs" icon={Timer} accent="#8b5cf6" sub="Computed from live tests" />
          <MetricCard label="Completed Today" value={String(dashboard.completedToday)} icon={CheckCircle} accent="#10b981" sub="Verified + delivered" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SmallStat label="Active Tests" value={String(dashboard.activeTests)} icon={Microscope} color="var(--brand-primary)" />
          <SmallStat label="Samples In-Transit" value={String(dashboard.samplesInTransit)} icon={Droplets} color="#8b5cf6" />
          <SmallStat label="Critical Results" value={String(dashboard.criticalResults)} icon={AlertTriangle} color="#ef4444" />
          <SmallStat label="Today Revenue" value={`₹${dashboard.todayRevenue.toLocaleString("en-IN")}`} icon={Activity} color="#10b981" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Test Catalog", icon: Microscope, path: "/lab/tests", color: "text-[var(--brand-primary)]", bg: "bg-[var(--brand-primary)]/10" },
            { label: "Lab Orders", icon: ClipboardList, path: "/lab/orders", color: "text-green-500", bg: "bg-green-500/10" },
            { label: "Sample Tracking", icon: Droplets, path: "/lab/sample-tracking", color: "text-amber-500", bg: "bg-amber-500/10" },
            { label: "Result Entry", icon: FileText, path: "/lab/result-entry", color: "text-violet-500", bg: "bg-violet-500/10" },
          ].map((item) => (
            <Button
              key={item.label}
              variant="outline"
              className="h-auto py-3 px-4 justify-start gap-3 border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
              onClick={() => navigateTo(item.path)}
            >
              <div className={`w-9 h-9 rounded-lg ${item.bg} flex items-center justify-center shrink-0`}>
                <item.icon className={`w-4.5 h-4.5 ${item.color}`} />
              </div>
              <div className="text-left">
                <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 500 }}>{item.label}</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">View →</span>
              </div>
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Orders & Completions — Last 7 Days</h3>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700">Weekly</Badge>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dashboard.ordersTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                  <XAxis dataKey="date" stroke={cc.axis} fontSize={11} />
                  <YAxis stroke={cc.axis} fontSize={11} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="orders" stroke="var(--brand-primary)" fill="color-mix(in srgb, var(--brand-primary) 15%, transparent)" name="Orders" />
                  <Area type="monotone" dataKey="completed" stroke="#10b981" fill="rgba(16,185,129,0.12)" name="Completed" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Test Category Mix</h3>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700">Live</Badge>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={distribution} dataKey="value" nameKey="name" innerRadius={48} outerRadius={82}>
                    {distribution.map((entry: any) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Average TAT by Category</h3>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700">Hours</Badge>
            </div>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dashboard.tatByCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                  <XAxis dataKey="category" stroke={cc.axis} fontSize={10} angle={-15} textAnchor="end" height={50} />
                  <YAxis stroke={cc.axis} fontSize={11} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="avgTAT" fill="var(--brand-primary)" radius={[6, 6, 0, 0]} name="Avg TAT" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Pending Reports</h3>
              <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/lab/orders")}>
                View all
              </Button>
            </div>
            <div className="space-y-2">
              {(dashboard.pendingReportItems ?? []).map((item: any) => (
                <div key={item.id} className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{item.patient}</p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">{item.test}</p>
                    </div>
                    <Badge variant="outline" className="text-[0.625rem] border-0 px-1.5 py-0" style={{ backgroundColor: item.priority === "Urgent" || item.priority === "STAT" ? "rgba(245,158,11,0.1)" : "rgba(107,114,128,0.1)", color: item.priority === "Urgent" || item.priority === "STAT" ? "#f59e0b" : "#6b7280" }}>
                      {item.priority}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.sample}</span>
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.time}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  accent,
  sub,
  suffix,
}: {
  label: string;
  value: string;
  icon: any;
  accent: string;
  sub: React.ReactNode;
  suffix?: string;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>{label}</span>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `color-mix(in srgb, ${accent} 13%, transparent)` }}>
          <Icon className="w-4 h-4" style={{ color: accent }} />
        </div>
      </div>
      <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
        {value}
        {suffix ? <span className="text-sm text-gray-400 dark:text-zinc-500 ml-1">{suffix}</span> : null}
      </div>
      <div className="flex items-center gap-1 mt-0.5 text-xs text-gray-400 dark:text-zinc-500">
        {sub}
      </div>
    </div>
  );
}

function SmallStat({ label, value, icon: Icon, color }: { label: string; value: string; icon: any; color: string }) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4 shrink-0" style={{ color }} />
        <div>
          <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{value}</div>
          <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">{label}</span>
        </div>
      </div>
    </div>
  );
}
