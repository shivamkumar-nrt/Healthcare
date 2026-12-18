"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { ConsultQueueCard } from "./ConsultQueueCard";
import { KitchenSlipDialog } from "./DietPanel";
import { InfectionControlDialog } from "./InfectionPanel";
import {
  BedDouble,
  Users,
  TrendingUp,
  TrendingDown,
  Clock,
  Activity,
  CalendarCheck,
  AlertCircle,
  IndianRupee,
  ArrowUpRight,
  UserPlus,
  LogOut,
  ArrowRightLeft,
  ChevronRight,
  Stethoscope,
  MoreHorizontal,
  Eye,
  ClipboardList,
  Syringe,
  Utensils,
  ShieldAlert,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { NewAdmissionModal } from "@/components/tenant/features/ipd/NewAdmissionPage";
import { AdmissionSuccessDialog } from "@/components/tenant/features/ipd/AdmissionSuccessDialog";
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
import { buildDashboardStats, timeAgo } from "@/components/tenant/features/ipd/dashboard-stats";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import {
  ipdAdmissionsService,
  calculateAdmissionStayDays,
  type AdmissionResponseDto,
  type IpdOccupancySummary,
} from "@/services/ipd-admissions.service";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

// ── Chart colours ──
const DEPARTMENT_COLORS = ["#915287", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#0ea5e9", "#6b7280"];

// ── Helpers ──
const formatINR = (val: number) => "₹" + val.toLocaleString("en-IN");

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1" style={{ fontWeight: 500 }}>{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} className="text-xs" style={{ color: p.color, fontWeight: 600 }}>
          {p.name}: {p.value}
        </p>
      ))}
    </div>
  );
};

export function IPDDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canAdmit =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:create");
  const canRespondToConsults =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.consult:respond");
  const cc = useChartColors();
  const [occupancy, setOccupancy] = useState<IpdOccupancySummary | null>(null);

  const loadOccupancy = useCallback(() => {
    ipdAdmissionsService
      .getOccupancySummary(activeBranch?.id)
      .then(setOccupancy)
      .catch((error) => console.error("Failed to load bed occupancy", error));
  }, [activeBranch?.id]);

  useEffect(() => {
    loadOccupancy();
  }, [loadOccupancy]);
  const [isNewAdmissionOpen, setIsNewAdmissionOpen] = useState(false);
  const [isKitchenOpen, setIsKitchenOpen] = useState(false);
  const [isInfectionOpen, setIsInfectionOpen] = useState(false);
  const [admittedResult, setAdmittedResult] = useState<AdmissionResponseDto | null>(null);
  const [allAdmissions, setAllAdmissions] = useState<AdmissionResponseDto[]>([]);
  const [isLoadingActiveAdmissions, setIsLoadingActiveAdmissions] = useState(true);

  const loadActiveAdmissions = useCallback(async () => {
    try {
      setIsLoadingActiveAdmissions(true);
      // Every admission of the selected branch: today's figures, the 7-day
      // trend and the activity feed all come from this one list.
      const data = await ipdAdmissionsService.listAdmissions(
        activeBranch?.id ? { branchId: activeBranch.id } : {},
      );
      setAllAdmissions(data);
    } catch (error) {
      console.error("Failed to load admissions", error);
      setAllAdmissions([]);
    } finally {
      setIsLoadingActiveAdmissions(false);
    }
  }, [activeBranch?.id]);

  useEffect(() => {
    loadActiveAdmissions();
  }, [loadActiveAdmissions]);

  const activeAdmissionsList = useMemo(
    () => allAdmissions.filter((a) => a.status === "Active"),
    [allAdmissions],
  );
  const stats = useMemo(() => buildDashboardStats(allAdmissions), [allAdmissions]);

  // Derived stats
  const activeAdmissions = stats.activeCount;
  const totalBeds = occupancy?.totalBeds ?? 0;
  const occupiedBeds = occupancy?.occupied ?? 0;
  const occupancyRate = occupancy?.occupancyRate ?? 0;
  // Same ward name in two buildings stays two bars.
  const wardOccupancy = (occupancy?.wards ?? []).map((ward, _i, all) => ({
    ward:
      all.filter((w) => w.wardName === ward.wardName).length > 1
        ? `${ward.wardName} (${ward.buildingName})`
        : ward.wardName,
    occupied: ward.occupied,
    total: ward.total,
  }));
  const departmentDistribution = stats.departments.map((d, i) => ({
    ...d,
    color: DEPARTMENT_COLORS[i % DEPARTMENT_COLORS.length],
  }));
  const criticalPatients = activeAdmissionsList.filter((a) => /icu/i.test(`${a.ward} ${a.bedType}`)).length;

  return (
    <>
      <PageHeader
        title="IPD Dashboard"
        breadcrumbs={[{ label: "IPD" }, { label: "Dashboard" }]}
        actions={[
          ...(canAdmit
            ? [
                {
                  label: "New Admission",
                  icon: UserPlus,
                  onClick: () => setIsNewAdmissionOpen(true),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {occupancy && occupancy.totalBeds === 0 ? (
          <SetupRequiredNotice
            message="No IPD beds are set up for this branch yet, so no one can be admitted. Add a building, its floors and wards (with a daily rate), then rooms and beds."
            link={IPD_SETUP_LINKS.hospitalInfrastructure}
          />
        ) : null}
        {/* ── KPI Cards ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Active Admissions */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Active Admissions</span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <BedDouble className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {activeAdmissions}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                Avg stay {stats.avgStayDays ? `${stats.avgStayDays} ${stats.avgStayDays === 1 ? "day" : "days"}` : "-"}
                {criticalPatients > 0 ? ` · ${criticalPatients} in ICU` : ""}
              </span>
            </div>
          </div>

          {/* Today's Admissions */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Today's Admissions</span>
              <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center">
                <UserPlus className="w-4 h-4 text-purple-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {stats.admittedToday}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                {stats.admittedToday === 0
                  ? "None yet today"
                  : `${stats.admittedTodayEmergency} emergency, ${stats.admittedTodayPlanned} planned`}
                {stats.dischargedToday > 0 ? ` · ${stats.dischargedToday} discharged` : ""}
              </span>
            </div>
          </div>

          {/* Bed Occupancy */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Bed Occupancy</span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <Activity className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {occupancyRate}%
            </div>
            <div className="flex items-center gap-1 mt-1">
              <span className="text-xs text-gray-400 dark:text-zinc-500">{occupiedBeds}/{totalBeds} beds occupied</span>
            </div>
          </div>

          {/* Due for discharge */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Due for Discharge</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <LogOut className="w-4 h-4 text-emerald-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {stats.dueForDischarge}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <span className="text-xs text-gray-400 dark:text-zinc-500">Expected today or overdue</span>
            </div>
          </div>
        </div>

        {/* ── Quick Navigation ── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "Nursing Station", icon: ClipboardList, path: "/ipd/nursing-station", color: "text-teal-500", bg: "bg-teal-500/10" },
            // BR-07: not a page of its own; the kitchen slip opens over the dashboard.
            { label: "Diet & Kitchen", icon: Utensils, path: "", color: "text-lime-600", bg: "bg-lime-500/10" },
            // BRD 6.18: isolation, HAI surveillance and antibiotic use, over the dashboard.
            { label: "Infection Control", icon: ShieldAlert, path: "#infection", color: "text-rose-500", bg: "bg-rose-500/10" },
            { label: "OT Schedule", icon: Syringe, path: "/ipd/ot-schedule", color: "text-violet-500", bg: "bg-violet-500/10" },
            { label: "Discharges", icon: LogOut, path: "/ipd/discharges", color: "text-orange-500", bg: "bg-orange-500/10" },
            { label: "Bed Management", icon: BedDouble, path: "/ipd/beds", color: "text-[var(--brand-primary)]", bg: "bg-[var(--brand-primary)]/10" },
          ].map((item) => (
            <Button
              key={item.label}
              variant="outline"
              className="h-auto py-3 px-4 justify-start gap-3 border-gray-200 dark:border-zinc-800 bg-white dark:bg-black hover:bg-gray-50 dark:hover:bg-zinc-900"
              onClick={() =>
                item.path === "#infection"
                  ? setIsInfectionOpen(true)
                  : item.path
                    ? navigateTo(item.path)
                    : setIsKitchenOpen(true)
              }
            >
              <div className={`w-8 h-8 rounded-lg ${item.bg} flex items-center justify-center shrink-0`}>
                <item.icon className={`w-4 h-4 ${item.color}`} />
              </div>
              <span className="text-sm text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{item.label}</span>
              <ChevronRight className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 ml-auto" />
            </Button>
          ))}
        </div>

        {/* ── Consults asked of this doctor (BR-05.4) ── */}
        {canRespondToConsults ? <ConsultQueueCard /> : null}
        <KitchenSlipDialog open={isKitchenOpen} onOpenChange={setIsKitchenOpen} />
        <InfectionControlDialog open={isInfectionOpen} onOpenChange={setIsInfectionOpen} />

        {/* ── Charts Row ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Admissions vs Discharges Trend */}
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Admissions vs Discharges</h3>
              <span className="text-xs text-gray-400 dark:text-zinc-500">Last 7 days</span>
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={stats.trend}>
                <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: cc.tickFill }} axisLine={{ stroke: cc.grid }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: cc.tickFill }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} />
                <Area type="monotone" dataKey="admissions" stroke="#915287" fill="#915287" fillOpacity={0.15} strokeWidth={2} name="Admissions" />
                <Area type="monotone" dataKey="discharges" stroke="#10b981" fill="#10b981" fillOpacity={0.1} strokeWidth={2} name="Discharges" />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Department Distribution */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>By Department</h3>
            {departmentDistribution.length === 0 && (
              <p className="py-12 text-center text-xs text-gray-400 dark:text-zinc-500">No active admissions</p>
            )}
            <ResponsiveContainer width="100%" height={departmentDistribution.length === 0 ? 0 : 160}>
              <PieChart>
                <Pie data={departmentDistribution} cx="50%" cy="50%" innerRadius={40} outerRadius={65} dataKey="value" paddingAngle={2}>
                  {departmentDistribution.map((d, i) => (
                    <Cell key={i} fill={d.color} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2">
              {departmentDistribution.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400 truncate">{d.name}</span>
                  <span className="text-[0.625rem] text-gray-900 dark:text-white ml-auto" style={{ fontWeight: 600 }}>{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Ward Occupancy Bar + Recent Activity ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Ward Occupancy */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Ward-wise Occupancy</h3>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-[var(--brand-primary)] h-7 px-2"
                onClick={() => navigateTo("/ipd/beds")}
              >
                Bed Map
                <ChevronRight className="w-3 h-3 ml-0.5" />
              </Button>
            </div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={wardOccupancy} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: cc.tickFill }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="ward" tick={{ fontSize: 11, fill: cc.tickFill }} axisLine={false} tickLine={false} width={130} />
                <Tooltip content={<ChartTooltip />} />
                <Bar dataKey="occupied" fill="#915287" name="Occupied" radius={[0, 4, 4, 0]} barSize={14} />
                <Bar dataKey="total" fill={cc.isDark ? "#3f3f46" : "#e5e7eb"} name="Total" radius={[0, 4, 4, 0]} barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Recent Activity */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Recent Activity</h3>
              <span className="text-xs text-gray-400 dark:text-zinc-500">This branch</span>
            </div>
            <div className="space-y-3">
              {stats.recentActivity.length === 0 && (
                <p className="py-10 text-center text-xs text-gray-400 dark:text-zinc-500">No admissions or discharges yet</p>
              )}
              {stats.recentActivity.map((item) => {
                const Icon = item.kind === "admitted" ? UserPlus : LogOut;
                const color = item.kind === "admitted" ? "text-green-500" : "text-blue-500";
                return (
                  <div key={item.id} className="flex items-start gap-3">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${color} bg-gray-100 dark:bg-zinc-900`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.title}</p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">{item.detail}</p>
                    </div>
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 shrink-0">{timeAgo(item.at)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── Active Admissions Quick List ── */}
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
            <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Active Admissions</h3>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-[var(--brand-primary)] h-7 px-2"
              onClick={() => navigateTo("/ipd/admissions")}
            >
              View All
              <ChevronRight className="w-3 h-3 ml-0.5" />
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-zinc-900">
                <tr className="border-b border-gray-200 dark:border-zinc-800">
                  <th className="text-left py-2.5 px-3 text-[0.6875rem] font-medium text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap">Patient</th>
                  <th className="text-left py-2.5 px-3 text-[0.6875rem] font-medium text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap">Ward / Bed</th>
                  <th className="text-left py-2.5 px-3 text-[0.6875rem] font-medium text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap">Doctor</th>
                  <th className="text-left py-2.5 px-3 text-[0.6875rem] font-medium text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap">Diagnosis</th>
                  <th className="text-left py-2.5 px-3 text-[0.6875rem] font-medium text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap">Days</th>
                  <th className="text-left py-2.5 px-3 text-[0.6875rem] font-medium text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap">Type</th>
                </tr>
              </thead>
              <tbody>
                {isLoadingActiveAdmissions ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-3 text-center text-sm text-gray-500 dark:text-zinc-400">
                      Loading active admissions…
                    </td>
                  </tr>
                ) : activeAdmissionsList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-3 text-center text-sm text-gray-500 dark:text-zinc-400">
                      No active admissions
                    </td>
                  </tr>
                ) : (
                  activeAdmissionsList.slice(0, 5).map((adm) => {
                    const initials = adm.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
                    const durationDays = calculateAdmissionStayDays(adm.admittedOn);
                    return (
                      <tr
                        key={adm.id}
                        className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 cursor-pointer"
                        onClick={() => navigateTo(`/ipd/admissions/${adm.id}`)}
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar className="h-8 w-8 shrink-0">
                              <AvatarFallback
                                className="text-white text-[0.625rem]"
                                style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                              >
                                {initials}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div
                                className="text-sm text-gray-900 dark:text-white whitespace-nowrap hover:text-[var(--brand-primary)] hover:underline cursor-pointer"
                                style={{ fontWeight: 500 }}
                                onClick={(e) => { e.stopPropagation(); openPatientDetail(adm.patientId, adm.patientName); }}
                              >
                                {adm.patientName}
                              </div>
                              <div className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">{adm.patientUhid ?? "—"}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
                          {adm.ward} / {adm.bedNumber}
                        </td>
                        <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
                          {adm.doctorName}
                        </td>
                        <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap max-w-[200px] truncate">
                          {adm.provisionalDiagnosis}
                        </td>
                        <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
                          {durationDays}d
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className={`text-[0.625rem] px-1.5 py-0 ${
                              adm.admissionType === "Emergency"
                                ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800"
                                : adm.admissionType === "Planned"
                                ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                                : "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800"
                            }`}
                          >
                            {adm.admissionType}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Same modal content the standalone /ipd/admissions/new route renders,
          styled/sized like OPD's Book Appointment dialog. */}
      <Dialog open={isNewAdmissionOpen} onOpenChange={setIsNewAdmissionOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[92dvh] w-[min(1280px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
          // A half-filled admission is only closed through its own Cancel / X,
          // which asks before discarding.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogTitle className="sr-only">New Admission</DialogTitle>
          <DialogDescription className="sr-only">
            Admit a patient — search an existing record, assign a bed, and capture clinical &amp; payment details.
          </DialogDescription>
          {isNewAdmissionOpen ? (
            <NewAdmissionModal
              onClose={() => setIsNewAdmissionOpen(false)}
              onAdmitted={(result) => {
                setIsNewAdmissionOpen(false);
                setAdmittedResult(result);
                loadActiveAdmissions();
                loadOccupancy();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <AdmissionSuccessDialog
        admission={admittedResult}
        closeLabel="Done"
        onClose={() => setAdmittedResult(null)}
      />
    </>
  );
}





