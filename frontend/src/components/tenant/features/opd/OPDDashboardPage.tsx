"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import {
  CalendarClock,
  Users,
  Clock,
  TrendingUp,
  TrendingDown,
  Stethoscope,
  IndianRupee,
  ChevronRight,
  MoreHorizontal,
  Eye,
  Pill,
  FileText,
  CalendarCheck,
  UserPlus,
  Video,
  AlertCircle,
  CheckCircle,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_WIDE_SIZE_CLASS,
} from "@/components/ui/dialog";
import { ReceptionBookingWizard } from "@/components/tenant/features/booking/ReceptionBookingWizard";
import { receptionFontClass } from "@/components/tenant/features/booking/reception/booking-fonts";
import { formatDateInputValue } from "@/components/tenant/features/booking/reception/reception-booking.helpers";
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
import { appointmentsService } from "@/services/appointments.service";
import {
  EMPTY_OPD_DASHBOARD_DATA,
  getPatientInitials,
  normalizeOpdDashboardData,
} from "@/components/tenant/features/opd/opd-dashboard.helpers";
import { toast } from "sonner";

const formatINR = (val: number) => "\u20B9" + val.toLocaleString("en-IN");

const ACTIVITY_ICON_MAP = {
  completed: { icon: CheckCircle, color: "text-green-500" },
  confirmed: { icon: CalendarCheck, color: "text-violet-500" },
  checked_in: { icon: UserPlus, color: "text-[var(--brand-primary)]" },
  in_consultation: { icon: Stethoscope, color: "text-blue-500" },
  prescribed: { icon: FileText, color: "text-blue-500" },
  no_show: { icon: XCircle, color: "text-red-500" },
  cancelled: { icon: AlertCircle, color: "text-gray-500" },
} as const;

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1" style={{ fontWeight: 500 }}>
        {label}
      </p>
      {payload.map((p: any, i: number) => (
        <p key={i} className="text-xs" style={{ color: p.color, fontWeight: 600 }}>
          {p.name}: {p.value}
        </p>
      ))}
    </div>
  );
};

function OPDDashboardShimmer({ isHeaderPinned }: { isHeaderPinned: boolean }) {
  return (
    <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`opd-kpi-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5 space-y-2"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`opd-mini-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3"
          >
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-4 rounded" />
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-5 w-12" />
                <Skeleton className="h-2.5 w-20" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`opd-quicklink-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3"
          >
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-lg shrink-0" />
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-2.5 w-12" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4 space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-5 w-14" />
          </div>
          <Skeleton className="h-[220px] w-full" />
        </div>
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4 space-y-3">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-[160px] w-full" />
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <Skeleton key={`opd-pie-legend-shimmer-${idx}`} className="h-3 w-full" />
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={`opd-bottom-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4 space-y-3"
          >
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-[220px] w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function OPDDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canBookAppointments = can("opd.appointment", "booking");
  // View reads the consultation (EMR or View EMR); starting one is the EMR.
  const { canOpenConsultationRecord, canViewConsultationRecord } =
    useClinicalRecordAccess();
  const cc = useChartColors();
  const [dashboardData, setDashboardData] = useState(EMPTY_OPD_DASHBOARD_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const [isReloading, setIsReloading] = useState(false);
  // Book Appointment opens the same Reception Booking wizard the OPD calendar
  // uses — it has no route of its own, so every way in is a modal. Nothing is
  // known here beyond the day, so only today's date is seeded.
  const [isBookingOpen, setIsBookingOpen] = useState(false);

  const loadDashboard = useCallback(
    async (showFailureToast = true) => {
      try {
        const data = await appointmentsService.getDashboard();
        setDashboardData(normalizeOpdDashboardData(data));
      } catch (error) {
        setDashboardData(EMPTY_OPD_DASHBOARD_DATA);
        if (showFailureToast) {
          toast.error(error instanceof Error ? error.message : "Failed to load OPD dashboard");
        }
      }
    },
    [],
  );

  useEffect(() => {
    const run = async () => {
      setIsLoading(true);
      try {
        await loadDashboard();
      } finally {
        setIsLoading(false);
      }
    };

    void run();
  }, [loadDashboard]);

  const recentActivity = useMemo(
    () =>
      dashboardData.recentActivity.map((item) => {
        const mapped = ACTIVITY_ICON_MAP[item.type] || ACTIVITY_ICON_MAP.checked_in;
        return {
          ...item,
          icon: mapped.icon,
          color: mapped.color,
        };
      }),
    [dashboardData.recentActivity],
  );

  const todayConsultations = dashboardData.todayConsultations;
  const totalToday = dashboardData.kpis.totalToday;
  const completedToday = dashboardData.secondaryStats.completedToday;
  const inQueue = dashboardData.kpis.inQueue;
  const inProgress = dashboardData.kpis.inProgress;
  const avgWaitTime = dashboardData.kpis.avgWaitMinutes;
  const followUpsDue = dashboardData.secondaryStats.followUpsDue;
  const todayRevenue = dashboardData.kpis.todayRevenue;
  const noShows = dashboardData.secondaryStats.noShows;
  const teleconsultsToday = dashboardData.secondaryStats.teleconsultsToday;
  const dailyPatients = dashboardData.patientFlow7Days;
  const departmentLoad = dashboardData.departmentLoad;
  const consultTypeDistribution = dashboardData.visitTypeBreakdown;

  return (
    <>
      <PageHeader
        title="OPD Dashboard"
        breadcrumbs={[{ label: "OPD" }, { label: "Dashboard" }]}
        actions={[
          ...(canBookAppointments
            ? [
                {
                  label: "Book Appointment",
                  icon: CalendarClock,
                  onClick: () => setIsBookingOpen(true),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={async () => {
          setIsReloading(true);
          try {
            await loadDashboard();
          } finally {
            setIsReloading(false);
          }
        }}
        isReloading={isReloading}
      />

      {isLoading ? (
        <OPDDashboardShimmer isHeaderPinned={isHeaderPinned} />
      ) : (
      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
                Today's Patients
              </span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <CalendarClock className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{totalToday}</div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-0.5" style={{ fontWeight: 500 }}>
                <TrendingUp className="w-3 h-3" />+12%
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">vs last week</span>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>In Queue</span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <Users className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{inQueue}</div>
            <span className="text-xs text-amber-600 dark:text-amber-400" style={{ fontWeight: 500 }}>{inProgress} in consultation</span>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Avg Wait Time</span>
              <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center">
                <Clock className="w-4 h-4 text-purple-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {avgWaitTime}
              <span className="text-sm text-gray-400 dark:text-zinc-500 ml-1">min</span>
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-0.5" style={{ fontWeight: 500 }}>
                <TrendingDown className="w-3 h-3" />-3 min
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">from yesterday</span>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Today's Revenue</span>
              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                <IndianRupee className="w-4 h-4 text-green-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{formatINR(todayRevenue)}</div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-0.5" style={{ fontWeight: 500 }}>
                <TrendingUp className="w-3 h-3" />+8%
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">vs avg</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{completedToday}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Completed</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <CalendarCheck className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{followUpsDue}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Follow-ups Due</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-red-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{noShows}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">No-Shows</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <Video className="w-4 h-4 text-purple-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{teleconsultsToday}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Teleconsults</span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Appointments", icon: CalendarClock, path: "/opd/appointments", color: "text-[var(--brand-primary)]", bg: "bg-[var(--brand-primary)]/10" },
            { label: "Queue & Tokens", icon: Users, path: "/opd/queue", color: "text-amber-500", bg: "bg-amber-500/10" },
            { label: "Prescriptions", icon: Pill, path: "/opd/prescriptions", color: "text-green-500", bg: "bg-green-500/10" },
            { label: "Follow-ups", icon: CalendarCheck, path: "/opd/follow-ups", color: "text-violet-500", bg: "bg-violet-500/10" },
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
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">View -&gt;</span>
              </div>
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Patient Flow - Last 7 Days</h3>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700">Weekly</Badge>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyPatients}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} width={30} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="appointments" name="Appointments" stackId="1" stroke="var(--brand-primary)" fill="var(--brand-primary)" fillOpacity={0.15} strokeWidth={2} />
                  <Area type="monotone" dataKey="walkins" name="Walk-ins" stackId="1" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.15} strokeWidth={2} />
                  <Area type="monotone" dataKey="teleconsult" name="Teleconsult" stackId="1" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.15} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Visit Type Breakdown</h3>
            <div className="h-[160px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={consultTypeDistribution}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={65}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {consultTypeDistribution.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-2">
              {consultTypeDistribution.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate">{d.name}</span>
                  <span className="text-[0.625rem] text-gray-900 dark:text-white ml-auto" style={{ fontWeight: 600 }}>{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Department Load</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={departmentLoad} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                  <YAxis dataKey="dept" type="category" tick={{ fontSize: 10, fill: cc.tickFill }} tickLine={false} axisLine={false} width={70} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="patients" name="Patients" fill="var(--brand-primary)" radius={[0, 4, 4, 0]} barSize={16} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Recent Activity</h3>
              <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/opd/consultations")}>
                View All<ChevronRight className="w-3 h-3 ml-0.5" />
              </Button>
            </div>
            <div className="divide-y divide-gray-200 dark:divide-zinc-800">
              {recentActivity.map((item) => (
                <div key={item.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="w-8 h-8 rounded-full bg-gray-50 dark:bg-zinc-900 flex items-center justify-center shrink-0 mt-0.5">
                    <item.icon className={`w-4 h-4 ${item.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 500 }}>{item.action}</span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">{item.detail}</span>
                  </div>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 whitespace-nowrap shrink-0">{item.time}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-3">
            <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Today's Consultations</h3>
            <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/opd/consultations")}>
              View All<ChevronRight className="w-3 h-3 ml-0.5" />
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-zinc-900">
                <tr className="border-y border-gray-200 dark:border-zinc-800">
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Patient</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Doctor</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Type</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Status</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Fee</th>
                  <th className="text-right py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}></th>
                </tr>
              </thead>
              <tbody>
                {todayConsultations.slice(0, 6).map((c) => {
                  const initials = getPatientInitials(c.patientName);
                  const patientAge = c.patientAge == null ? "NA" : `${c.patientAge}y`;
                  const patientGenderInitial = c.patientGender?.charAt(0)?.toUpperCase() ?? "U";
                  return (
                    <tr
                      key={c.id}
                      className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 cursor-pointer transition-colors"
                      onClick={() => navigateTo(`/opd/consultations/${c.id}/view`)}
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-8 w-8 shrink-0">
                            <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <span className="text-sm text-gray-900 dark:text-white block whitespace-nowrap" style={{ fontWeight: 500 }}>{c.patientName}</span>
                            <span className="text-xs text-gray-500 dark:text-zinc-400">{c.tokenNo || "-"} - {patientAge}/{patientGenderInitial}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{c.doctorName}</span>
                        <span className="text-xs text-gray-500 dark:text-zinc-400 block">{c.department}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                          c.type === "Emergency"
                            ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800"
                            : c.type === "Follow-up"
                              ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                              : c.type === "Walk-in"
                                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                                : "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                        }`}>
                          {c.mode === "Video" && <Video className="w-3 h-3 mr-0.5" />}
                          {c.type}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                          c.status === "Completed"
                            ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                            : c.status === "In-Progress"
                              ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                              : c.status === "Waiting" || c.status === "Checked-In"
                                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                                : c.status === "Cancelled"
                                  ? "bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-zinc-700"
                                  : c.status === "No-Show"
                                    ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800"
                                    : "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                        }`}>
                          {c.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{formatINR(c.fee)}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400" onClick={(e) => e.stopPropagation()}>
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
                            {canViewConsultationRecord && (
                              <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer" onClick={(e) => { e.stopPropagation(); navigateTo(`/opd/consultations/${c.id}/view`); }}>
                                <Eye className="w-4 h-4 mr-2" />View
                              </DropdownMenuItem>
                            )}
                            {canOpenConsultationRecord && (c.status === "Waiting" || c.status === "Checked-In") && (
                              <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer" onClick={(e) => { e.stopPropagation(); navigateTo(`/opd/consultations/${c.id}/start`); }}>
                                <Stethoscope className="w-4 h-4 mr-2" />Start Consultation
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}

      {/* Same wizard the OPD calendar opens, so reception sees the patient
          snapshot and can add a procedure to the same visit before confirming. */}
      <Dialog open={isBookingOpen} onOpenChange={setIsBookingOpen}>
        <DialogContent
          showCloseButton={false}
          className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-hidden p-0`}
        >
          <DialogTitle className="sr-only">Reception Booking</DialogTitle>
          <DialogDescription className="sr-only">
            Book a consultation and/or a procedure in one visit.
          </DialogDescription>
          {isBookingOpen ? (
            <ReceptionBookingWizard
              fontVariableClass={receptionFontClass}
              onClose={() => setIsBookingOpen(false)}
              prefill={{ date: formatDateInputValue(new Date()) }}
              onBooked={(result) => {
                setIsBookingOpen(false);
                // Reception's next move after booking is the grid, not this
                // dashboard, so hand them the OPD calendar opened on the day
                // that was just booked.
                const bookedDate = (
                  result?.consult?.appointmentDate ??
                  result?.procedure?.scheduledDate ??
                  ""
                ).slice(0, 10);
                navigateTo(
                  bookedDate
                    ? `/opd/appointments?date=${bookedDate}`
                    : "/opd/appointments",
                );
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
