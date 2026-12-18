"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  Users,
  CalendarCheck,
  IndianRupee,
  TrendingUp,
  TrendingDown,
  Clock,
  Star,
  Activity,
  UserPlus,
  CalendarClock,
  Stethoscope,
  AlertCircle,
  CheckCircle2,
  XCircle,
  MoreHorizontal,
  ChevronRight,
  Wallet,
  Eye,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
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
import { useAuth } from "@/contexts/AuthContext";
import { tenantDashboardService } from "@/services/tenant-dashboard.service";
import { isDoctorRoleName } from "@/lib/tenant-doctor-role";
import {
  EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA,
  normalizeTenantDashboardOverviewData,
  type NormalizedTenantDashboardOverviewData,
} from "./tenant-overview.helpers";
import { ScheduleCalendarPage } from "@/components/tenant/features/schedule/ScheduleCalendarPage";

const formatINR = (val: number) => "₹" + val.toLocaleString("en-IN");

const statusConfig: Record<
  string,
  { bg: string; text: string; icon: typeof CheckCircle2 }
> = {
  Completed: {
    bg: "bg-green-100 dark:bg-green-900/20",
    text: "text-green-700 dark:text-green-400",
    icon: CheckCircle2,
  },
  "In Progress": {
    bg: "bg-blue-100 dark:bg-blue-900/20",
    text: "text-blue-700 dark:text-blue-400",
    icon: Activity,
  },
  Waiting: {
    bg: "bg-amber-100 dark:bg-amber-900/20",
    text: "text-amber-700 dark:text-amber-400",
    icon: Clock,
  },
  Upcoming: {
    bg: "bg-gray-100 dark:bg-zinc-800",
    text: "text-gray-600 dark:text-zinc-400",
    icon: CalendarClock,
  },
};

const formatCompactINR = (value: number) => {
  if (value >= 10000000) {
    return `\u20b9${(value / 10000000).toFixed(2)}Cr`;
  }
  if (value >= 100000) {
    return `\u20b9${(value / 100000).toFixed(2)}L`;
  }
  if (value >= 1000) {
    return `\u20b9${(value / 1000).toFixed(1)}K`;
  }
  return formatINR(value);
};

const activityConfig: Record<string, { icon: typeof Activity; color: string }> =
  {
    appointment: { icon: CalendarCheck, color: "text-[var(--brand-primary)]" },
    completed: { icon: CheckCircle2, color: "text-blue-500" },
    cancelled: { icon: XCircle, color: "text-red-500" },
    progress: { icon: Activity, color: "text-purple-500" },
    payment: { icon: IndianRupee, color: "text-emerald-500" },
    new: { icon: UserPlus, color: "text-green-500" },
  };

// ── Custom tooltip ──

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
          p.name.toLowerCase().includes("revenue")
            ? formatINR(p.value)
            : p.value}
        </p>
      ))}
    </div>
  );
};

function getInitials(name: string): string {
  const normalized = name
    .split(" ")
    .map((part) => part.trim().charAt(0))
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return normalized || "NA";
}

// ── Component ──

export function TenantDashboardHomePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  const { user, can } = useAuth();
  const canManageAppointments = can("opd.appointment", "booking");
  const canCancelAppointments = canManageAppointments;
  const cc = useChartColors();

  // Doctors (identified by role name, e.g. "Doctor" / "Dermatologist") get the
  // Appointments calendar rendered in place of the admin overview widgets on
  // this Dashboard page — a doctor's dashboard is their appointment schedule,
  // not clinic KPIs.
  const isDoctorByRole = isDoctorRoleName(user?.role?.name);

  const [revenuePeriod, setRevenuePeriod] = useState<"6m" | "3m">("6m");
  const [dashboardData, setDashboardData] =
    useState<NormalizedTenantDashboardOverviewData>(
      EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA,
    );
  const [dashboardStatus, setDashboardStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  // The API's own reason for refusing. Swallowing it left a 400 that said
  // exactly what was wrong ("Invalid branch filter") looking like an outage.
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  useEffect(() => {
    // Doctors render the Appointments calendar instead of these KPIs, so skip
    // the overview fetch entirely for them.
    if (isDoctorByRole) {
      return;
    }

    let isMounted = true;

    const loadOverview = async () => {
      setDashboardStatus("loading");
      try {
        const response = await tenantDashboardService.getOverview({
          branchId: activeBranch?.id,
        });
        if (!isMounted) {
          return;
        }
        setDashboardData(normalizeTenantDashboardOverviewData(response));
        setDashboardError(null);
        setDashboardStatus("ready");
      } catch (error) {
        if (!isMounted) {
          return;
        }
        setDashboardData(EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA);
        setDashboardError(
          error instanceof Error && error.message ? error.message : null,
        );
        setDashboardStatus("error");
      }
    };

    void loadOverview();

    return () => {
      isMounted = false;
    };
  }, [activeBranch?.id, isDoctorByRole]);

  const today = new Date();
  const greeting =
    today.getHours() < 12
      ? "Good Morning"
      : today.getHours() < 17
        ? "Good Afternoon"
        : "Good Evening";
  const dateStr = today.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const greetingName = (() => {
    const fullName =
      `${user?.profile?.firstName ?? ""} ${user?.profile?.lastName ?? ""}`.trim();
    if (fullName) {
      return fullName;
    }
    if (user?.email) {
      return user.email.split("@")[0] ?? "Admin";
    }
    return "Admin";
  })();

  const revenueData = dashboardData.revenueTrend;
  const weeklyAppointments = dashboardData.weeklyAppointments;
  const departmentDistribution = dashboardData.departmentDistribution;
  const todayAppointments = dashboardData.todaySchedule;
  const recentActivities = dashboardData.recentActivity;
  const topDoctors = dashboardData.topDoctors;

  const monthlyRevenueChangePercent = useMemo(() => {
    if (revenueData.length < 2) {
      return 0;
    }
    const current = revenueData[revenueData.length - 1]?.revenue ?? 0;
    const previous = revenueData[revenueData.length - 2]?.revenue ?? 0;
    if (previous <= 0) {
      return 0;
    }
    return Number((((current - previous) / previous) * 100).toFixed(1));
  }, [revenueData]);

  // For doctor-role accounts, the Dashboard IS the Appointments calendar.
  if (isDoctorByRole) {
    return <ScheduleCalendarPage />;
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        breadcrumbs={[{ label: "Dashboard" }, { label: "Overview" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* ── Greeting Banner ── */}
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gradient-to-r from-[var(--brand-primary)]/10 to-transparent dark:from-[var(--brand-primary)]/5 px-5 py-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
            <div>
              <h2
                className="text-lg text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {greeting}, {greetingName} {"\u{1F44B}"}
              </h2>
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                {dateStr}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge className="bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-0">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5 animate-pulse" />
                Clinic Open
              </Badge>
              <span className="text-xs text-gray-500 dark:text-zinc-500">
                {dashboardData.banner.completedToday} done ·{" "}
                {dashboardData.banner.inProgressToday} in progress ·{" "}
                {dashboardData.banner.upcomingToday} upcoming
              </span>
            </div>
          </div>
        </div>

        {/* ── KPI Cards ── */}
        {dashboardStatus === "error" ? (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-950/20 px-4 py-3 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
            <div>
              <p
                className="text-sm text-amber-800 dark:text-amber-300"
                style={{ fontWeight: 600 }}
              >
                Dashboard data could not be loaded
              </p>
              <p className="text-xs text-amber-700/80 dark:text-amber-400/80">
                {dashboardError ?? "Please refresh or try again after a moment."}
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Today's Appointments */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Today&apos;s Appointments
              </span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <CalendarCheck className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {dashboardData.summary.todayAppointments}
            </div>
            <div className="flex items-center gap-1 mt-1">
              {monthlyRevenueChangePercent >= 0 ? (
                <TrendingUp className="w-3 h-3 text-green-500" />
              ) : (
                <TrendingDown className="w-3 h-3 text-red-500" />
              )}
              <span
                className="text-xs text-green-600 dark:text-green-400"
                style={{ fontWeight: 500 }}
              >
                {dashboardData.banner.completedToday} completed
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                today
              </span>
            </div>
          </div>

          {/* Total Patients */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Total Patients
              </span>
              <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center">
                <Users className="w-4 h-4 text-purple-500" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {dashboardData.summary.totalPatients.toLocaleString("en-IN")}
            </div>
            <div className="flex items-center gap-1 mt-1">
              {monthlyRevenueChangePercent >= 0 ? (
                <TrendingUp className="w-3 h-3 text-green-500" />
              ) : (
                <TrendingDown className="w-3 h-3 text-red-500" />
              )}
              <span
                className="text-xs text-green-600 dark:text-green-400"
                style={{ fontWeight: 500 }}
              >
                +{dashboardData.footerStats.newPatientsThisWeek} new
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                this week
              </span>
            </div>
          </div>

          {/* Monthly Revenue */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Monthly Revenue
              </span>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <IndianRupee className="w-4 h-4 text-emerald-500" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {formatCompactINR(dashboardData.summary.monthlyRevenue)}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <TrendingUp className="w-3 h-3 text-green-500" />
              <span
                className={`text-xs ${
                  monthlyRevenueChangePercent >= 0
                    ? "text-green-600 dark:text-green-400"
                    : "text-red-600 dark:text-red-400"
                }`}
                style={{ fontWeight: 500 }}
              >
                {monthlyRevenueChangePercent >= 0 ? "+" : ""}
                {monthlyRevenueChangePercent}%
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                vs last month
              </span>
            </div>
          </div>

          {/* Active Doctors */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Active Doctors
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <Stethoscope className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {dashboardData.summary.activeDoctors}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                {dashboardData.summary.totalStaff} total staff
              </span>
            </div>
          </div>
        </div>

        {/* ── Charts Row ── */}
        <div className="grid lg:grid-cols-[1fr_340px] gap-4">
          {/* Revenue Trend */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Revenue Trend
              </h3>
              <div className="flex items-center gap-1 bg-gray-100 dark:bg-zinc-900 rounded-md p-0.5">
                <button
                  onClick={() => setRevenuePeriod("3m")}
                  className={`px-2.5 py-1 rounded text-xs transition-colors ${
                    revenuePeriod === "3m"
                      ? "bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
                  }`}
                  style={{ fontWeight: 500 }}
                >
                  3M
                </button>
                <button
                  onClick={() => setRevenuePeriod("6m")}
                  className={`px-2.5 py-1 rounded text-xs transition-colors ${
                    revenuePeriod === "6m"
                      ? "bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
                  }`}
                  style={{ fontWeight: 500 }}
                >
                  6M
                </button>
              </div>
            </div>
            <div className="px-4 py-3">
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart
                  data={
                    revenuePeriod === "6m" ? revenueData : revenueData.slice(-3)
                  }
                >
                  <defs>
                    <linearGradient
                      id="revenueGradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="var(--brand-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={cc.grid}
                    opacity={0.3}
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: cc.tickFill }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: cc.tickFill }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}K`}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="var(--brand-primary)"
                    strokeWidth={2}
                    fill="url(#revenueGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-4">
            {/* Department Distribution */}
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
                <h3
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  Patient Distribution
                </h3>
              </div>
              <div className="px-4 py-2">
                <ResponsiveContainer width="100%" height={140}>
                  <PieChart>
                    <Pie
                      data={departmentDistribution}
                      cx="50%"
                      cy="50%"
                      innerRadius={38}
                      outerRadius={62}
                      dataKey="value"
                      paddingAngle={2}
                      strokeWidth={0}
                    >
                      {departmentDistribution.map((entry) => (
                        <Cell key={`dept-${entry.name}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-1">
                  {departmentDistribution.map((dept) => (
                    <div key={dept.name} className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: dept.color }}
                      />
                      <span className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                        {dept.name}
                      </span>
                      <span
                        className="text-xs text-gray-900 dark:text-white ml-auto"
                        style={{ fontWeight: 600 }}
                      >
                        {dept.value}%
                      </span>
                    </div>
                  ))}
                </div>
                {departmentDistribution.length === 0 ? (
                  <div className="py-4 text-center text-sm text-gray-500 dark:text-zinc-400">
                    {dashboardStatus === "loading"
                      ? "Loading patient distribution..."
                      : "No patient distribution data."}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* ── Weekly Appointments Chart ── */}
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
            <h3
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              This Week&apos;s Appointments
            </h3>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--brand-primary)]" />
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Booked
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Completed
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-400" />
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Cancelled
                </span>
              </div>
            </div>
          </div>
          <div className="px-4 py-3">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart
                data={weeklyAppointments}
                barGap={2}
                barCategoryGap="20%"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={cc.grid}
                  opacity={0.3}
                />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: cc.tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: cc.tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<ChartTooltip />} />
                <Bar
                  dataKey="booked"
                  name="Booked"
                  fill="var(--brand-primary)"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="completed"
                  name="Completed"
                  fill="#10b981"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="cancelled"
                  name="Cancelled"
                  fill="#f87171"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* ── Bottom Grid: Today's Appointments + Activity + Tasks ── */}
        <div className="grid lg:grid-cols-3 gap-4">
          {/* Today's Appointments Table */}
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Today&apos;s Schedule
              </h3>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
                onClick={() => navigateTo("/tenant-dashboard/opd/appointments")}
              >
                View Calendar <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-zinc-800">
                    <th
                      className="text-left text-xs text-gray-500 dark:text-zinc-400 px-4 py-2.5 whitespace-nowrap"
                      style={{ fontWeight: 500 }}
                    >
                      Time
                    </th>
                    <th
                      className="text-left text-xs text-gray-500 dark:text-zinc-400 px-4 py-2.5 whitespace-nowrap"
                      style={{ fontWeight: 500 }}
                    >
                      Patient
                    </th>
                    <th
                      className="text-left text-xs text-gray-500 dark:text-zinc-400 px-4 py-2.5 whitespace-nowrap"
                      style={{ fontWeight: 500 }}
                    >
                      Doctor
                    </th>
                    <th
                      className="text-left text-xs text-gray-500 dark:text-zinc-400 px-4 py-2.5 whitespace-nowrap"
                      style={{ fontWeight: 500 }}
                    >
                      Type
                    </th>
                    <th
                      className="text-left text-xs text-gray-500 dark:text-zinc-400 px-4 py-2.5 whitespace-nowrap"
                      style={{ fontWeight: 500 }}
                    >
                      Status
                    </th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {todayAppointments.map((apt) => {
                    const sc =
                      statusConfig[apt.status] || statusConfig.Upcoming;
                    const StatusIcon = sc.icon;
                    return (
                      <tr
                        key={apt.id}
                        className="border-b border-gray-100 dark:border-zinc-800/60 last:border-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                      >
                        <td
                          className="px-4 py-2.5 text-sm text-gray-900 dark:text-white whitespace-nowrap"
                          style={{ fontWeight: 500 }}
                        >
                          <div className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                            {apt.time}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-sm text-gray-900 dark:text-white whitespace-nowrap">
                          {apt.patient}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-gray-600 dark:text-zinc-400 whitespace-nowrap">
                          {apt.doctor}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="text-xs text-gray-500 dark:text-zinc-400">
                            {apt.type}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <Badge
                            className={`${sc.bg} ${sc.text} border-0 text-xs gap-1`}
                          >
                            <StatusIcon className="w-3 h-3" />
                            {apt.status}
                          </Badge>
                        </td>
                        <td className="px-2 py-2.5">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <MoreHorizontal className="w-4 h-4 text-gray-400" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="w-40 bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
                            >
                              <DropdownMenuItem
                                className="text-sm text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                                onClick={() =>
                                  navigateTo(`/opd/consultations/${apt.id}/view`)
                                }
                              >
                                <Eye className="w-3.5 h-3.5 mr-2" /> View
                                Details
                              </DropdownMenuItem>
                              {canManageAppointments && (
                                <DropdownMenuItem className="text-sm text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer">
                                  <CheckCircle2 className="w-3.5 h-3.5 mr-2" />{" "}
                                  Mark Complete
                                </DropdownMenuItem>
                              )}
                              {canCancelAppointments && (
                                <DropdownMenuItem className="text-sm text-red-600 dark:text-red-400 hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer">
                                  <XCircle className="w-3.5 h-3.5 mr-2" /> Cancel
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
                  {todayAppointments.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-sm text-gray-500 dark:text-zinc-400"
                      >
                        {dashboardStatus === "loading"
                          ? "Loading today's schedule..."
                          : "No appointments scheduled today."}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Activity */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Recent Activity
              </h3>
            </div>
            <div className="divide-y divide-gray-100 dark:divide-zinc-800/60 max-h-[380px] overflow-y-auto">
              {recentActivities.map((activity) => {
                const config =
                  activityConfig[activity.type] || activityConfig.appointment;
                const Icon = config.icon;
                return (
                  <div
                    key={activity.id}
                    className="px-4 py-3 flex gap-3 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 bg-gray-100 dark:bg-zinc-800 ${config.color}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {activity.action}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 truncate">
                        {activity.detail}
                      </p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-0.5">
                        {activity.time}
                      </p>
                    </div>
                  </div>
                );
              })}
              {recentActivities.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-gray-500 dark:text-zinc-400">
                  {dashboardStatus === "loading"
                    ? "Loading recent activity..."
                    : "No recent dashboard activity."}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* ── Bottom Row: Top Doctors ── */}
        <div>
          {/* Top Doctors */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Top Doctors — This Month
              </h3>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
                onClick={() => navigateTo("/tenant-dashboard/team/staff")}
              >
                View All <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
              </Button>
            </div>
            <div className="divide-y divide-gray-100 dark:divide-zinc-800/60">
              {topDoctors.map((doc, idx) => (
                <div
                  key={doc.userId || doc.name}
                  className="px-4 py-3 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                >
                  <span
                    className="text-xs text-gray-400 dark:text-zinc-500 w-4 text-center"
                    style={{ fontWeight: 600 }}
                  >
                    {idx + 1}
                  </span>
                  <Avatar className="w-8 h-8">
                    <AvatarFallback
                      className="text-white text-xs"
                      style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                    >
                      {getInitials(doc.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-sm text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {doc.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {doc.department}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {formatINR(doc.revenue)}
                    </p>
                    <div className="flex items-center gap-1 justify-end">
                      <Users className="w-3 h-3 text-gray-400" />
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        {doc.patients}
                      </span>
                      <Star className="w-3 h-3 text-amber-400 ml-1" />
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        {doc.rating}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
              {topDoctors.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-gray-500 dark:text-zinc-400">
                  {dashboardStatus === "loading"
                    ? "Loading doctor performance..."
                    : "No doctor performance data for this month."}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* ── Quick Stats Footer ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-500/10 flex items-center justify-center">
              <Wallet className="w-4.5 h-4.5 text-blue-500" />
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Outstanding
              </p>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {formatINR(dashboardData.footerStats.outstandingAmount)}
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-green-500/10 flex items-center justify-center">
              <UserPlus className="w-4.5 h-4.5 text-green-500" />
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                New This Week
              </p>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {dashboardData.footerStats.newPatientsThisWeek} patients
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center">
              <AlertCircle className="w-4.5 h-4.5 text-amber-500" />
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Cancellation Rate
              </p>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {dashboardData.footerStats.cancellationRate}%
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-purple-500/10 flex items-center justify-center">
              <Star className="w-4.5 h-4.5 text-purple-500" />
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Avg. Rating
              </p>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {dashboardData.footerStats.averageDoctorRating} / 5.0
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
