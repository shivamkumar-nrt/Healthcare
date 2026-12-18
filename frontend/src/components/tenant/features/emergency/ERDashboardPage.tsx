"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useState } from "react";
import {
  AlertTriangle,
  Activity,
  Users,
  Clock,
  Ambulance,
  BedDouble,
  Heart,
  Siren,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  ChevronRight,
  MoreHorizontal,
  Eye,
  Stethoscope,
  FileText,
  UserPlus,
  Timer,
  Zap,
  Thermometer,
  ClipboardList,
  CheckCircle,
  AlertCircle,
  XCircle,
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
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { erPatientsData, triageLevelConfig, type TriageLevel } from "@/components/tenant/features/emergency/data/emergency";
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

// ── Chart Data ──
const hourlyArrivals = [
  { hour: "6AM", arrivals: 2 },
  { hour: "8AM", arrivals: 5 },
  { hour: "10AM", arrivals: 8 },
  { hour: "12PM", arrivals: 6 },
  { hour: "2PM", arrivals: 9 },
  { hour: "4PM", arrivals: 7 },
  { hour: "6PM", arrivals: 11 },
  { hour: "8PM", arrivals: 13 },
  { hour: "10PM", arrivals: 10 },
  { hour: "12AM", arrivals: 4 },
];

const weeklyTrend = [
  { date: "12 Mar", patients: 28, discharged: 24, admitted: 4 },
  { date: "13 Mar", patients: 32, discharged: 27, admitted: 5 },
  { date: "14 Mar", patients: 26, discharged: 22, admitted: 4 },
  { date: "15 Mar", patients: 35, discharged: 30, admitted: 5 },
  { date: "16 Mar", patients: 30, discharged: 25, admitted: 5 },
  { date: "17 Mar", patients: 38, discharged: 32, admitted: 6 },
  { date: "18 Mar", patients: 24, discharged: 18, admitted: 3 },
];

const dispositionData = [
  { name: "Discharged", value: 42, color: "#22c55e" },
  { name: "Admitted", value: 12, color: "var(--brand-primary)" },
  { name: "Referred", value: 5, color: "#f59e0b" },
  { name: "LAMA", value: 3, color: "#ef4444" },
  { name: "Under Obs.", value: 8, color: "#8b5cf6" },
];

const recentActivity = [
  { id: 1, action: "Critical patient stabilized", detail: "Ramesh Kumar — Red triage → ICU admission", time: "8 min ago", icon: Heart, color: "text-red-500" },
  { id: 2, action: "New ER registration", detail: "Priya Sharma — Chest pain, Ambulance arrival", time: "15 min ago", icon: UserPlus, color: "text-[var(--brand-primary)]" },
  { id: 3, action: "Patient discharged", detail: "Anil Verma — Minor laceration, wound sutured", time: "22 min ago", icon: CheckCircle, color: "text-green-500" },
  { id: 4, action: "MLC case registered", detail: "Unknown male — Road accident, Police notified", time: "35 min ago", icon: ShieldAlert, color: "text-amber-500" },
  { id: 5, action: "Triage reassessment", detail: "Kavitha Reddy — Yellow → Orange (deteriorating)", time: "42 min ago", icon: AlertCircle, color: "text-orange-500" },
  { id: 6, action: "Patient referred out", detail: "Sunita Devi — Neurosurgery, transferred to Apollo", time: "1 hr ago", icon: Ambulance, color: "text-purple-500" },
];

// ── Helpers ──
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

export function ERDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const cc = useChartColors();

  const today = erPatientsData.filter((p) => p.arrivalTime.startsWith("2026-03-18"));
  const activePatients = today.filter((p) => ["Waiting", "Under Treatment", "Stabilized"].includes(p.status));
  const waitingCount = today.filter((p) => p.status === "Waiting").length;
  const criticalCount = today.filter((p) => p.triageLevel === "Red" && p.status !== "Discharged").length;
  const mlcCount = today.filter((p) => p.mlcCase).length;
  const underTreatment = today.filter((p) => p.status === "Under Treatment").length;
  const avgWaitTime = 12; // mock minutes
  const bedsAvailable = 6; // mock
  const totalBeds = 20; // mock
  const ambulanceArrivals = today.filter((p) => p.modeOfArrival === "Ambulance").length;
  const dischargedToday = today.filter((p) => p.status === "Discharged").length;

  // Triage distribution for pie chart
  const triageDist = (["Red", "Orange", "Yellow", "Green", "Blue"] as TriageLevel[]).map((level) => ({
    level,
    count: today.filter((p) => p.triageLevel === level).length,
    config: triageLevelConfig[level],
  }));

  const triagePieData = triageDist
    .filter((t) => t.count > 0)
    .map((t) => ({
      name: t.config.label,
      value: t.count,
      color: t.config.color,
    }));

  return (
    <>
      <PageHeader
        title="Emergency Dashboard"
        actions={[
          {
            label: "New ER Registration",
            icon: Siren,
            onClick: () => navigateTo("/emergency/register"),
            variant: "primary",
          },
        ]}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* ── KPI Cards ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Active ER Patients */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Active Patients</span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <Users className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{activePatients.length}</div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="text-xs text-amber-600 dark:text-amber-400" style={{ fontWeight: 500 }}>{underTreatment} in treatment</span>
            </div>
          </div>

          {/* Waiting */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Waiting</span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <Clock className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{waitingCount}</div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="text-xs text-gray-500 dark:text-zinc-400">Avg wait: </span>
              <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-0.5" style={{ fontWeight: 500 }}>
                <TrendingDown className="w-3 h-3" />{avgWaitTime} min
              </span>
            </div>
          </div>

          {/* Critical (Red) */}
          <div className={`rounded-lg border bg-white dark:bg-black px-4 py-3.5 ${criticalCount > 0 ? "border-red-200 dark:border-red-800" : "border-gray-200 dark:border-zinc-800"}`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Critical (Red)</span>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${criticalCount > 0 ? "bg-red-100 dark:bg-red-900/20" : "bg-gray-100 dark:bg-zinc-900"}`}>
                <Heart className={`w-4 h-4 ${criticalCount > 0 ? "text-red-500" : "text-gray-400"}`} />
              </div>
            </div>
            <div className={`text-2xl ${criticalCount > 0 ? "text-red-500" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 700 }}>{criticalCount}</div>
            <span className="text-xs text-red-500/70" style={{ fontWeight: 500 }}>Immediate attention</span>
          </div>

          {/* Beds Available */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>ER Beds</span>
              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                <BedDouble className="w-4 h-4 text-green-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {bedsAvailable}<span className="text-sm text-gray-400 dark:text-zinc-500 ml-1">/ {totalBeds}</span>
            </div>
            <span className="text-xs text-green-600 dark:text-green-400" style={{ fontWeight: 500 }}>{Math.round((bedsAvailable / totalBeds) * 100)}% available</span>
          </div>
        </div>

        {/* ── Secondary Stats Row ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <Ambulance className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{ambulanceArrivals}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Ambulance Arrivals</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{mlcCount}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">MLC Cases</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{dischargedToday}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Discharged Today</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-purple-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{today.length}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Total Today</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Quick Navigation ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "ER Patients", icon: Users, path: "/emergency/patients", color: "text-[var(--brand-primary)]", bg: "bg-[var(--brand-primary)]/10" },
            { label: "Triage Queue", icon: Timer, path: "/emergency/triage", color: "text-amber-500", bg: "bg-amber-500/10" },
            { label: "New Registration", icon: ClipboardList, path: "/emergency/register", color: "text-green-500", bg: "bg-green-500/10" },
            { label: "Trauma Sheets", icon: Zap, path: "/emergency/patients", color: "text-red-500", bg: "bg-red-500/10" },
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
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">View &rarr;</span>
              </div>
            </Button>
          ))}
        </div>

        {/* ── Triage Distribution (Visual Bar) ── */}
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
          <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Live Triage Distribution</h3>
          <div className="space-y-3">
            {triageDist.map((t) => {
              const maxCount = Math.max(...triageDist.map((d) => d.count), 1);
              const pct = (t.count / maxCount) * 100;
              return (
                <div key={t.level} className="flex items-center gap-3">
                  <div className="w-20 flex items-center gap-2 shrink-0">
                    <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.config.color }} />
                    <span className="text-xs text-gray-600 dark:text-zinc-400 truncate">{t.config.label}</span>
                  </div>
                  <div className="flex-1 h-7 bg-gray-100 dark:bg-zinc-900 rounded-md overflow-hidden relative">
                    <div
                      className="h-full rounded-md transition-all duration-500 flex items-center px-2"
                      style={{ width: `${Math.max(pct, 8)}%`, backgroundColor: t.config.color + "30" }}
                    >
                      <span className="text-xs" style={{ color: t.config.color, fontWeight: 600 }}>{t.count}</span>
                    </div>
                  </div>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 w-12 text-right shrink-0">{t.config.responseTime}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Charts Row ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Patient Flow Trend */}
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>ER Patient Flow — Last 7 Days</h3>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700">Weekly</Badge>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={weeklyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} width={30} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="patients" name="Total" stackId="1" stroke="var(--brand-primary)" fill="var(--brand-primary)" fillOpacity={0.15} strokeWidth={2} />
                  <Area type="monotone" dataKey="discharged" name="Discharged" stroke="#22c55e" fill="#22c55e" fillOpacity={0.1} strokeWidth={2} />
                  <Area type="monotone" dataKey="admitted" name="Admitted" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.1} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Disposition Breakdown */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Disposition Breakdown</h3>
            <div className="h-[160px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={dispositionData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={65}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {dispositionData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-2">
              {dispositionData.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate">{d.name}</span>
                  <span className="text-[0.625rem] text-gray-900 dark:text-white ml-auto" style={{ fontWeight: 600 }}>{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Hourly Arrivals + Recent Activity ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Hourly Arrivals */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Hourly Arrivals</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hourlyArrivals}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 10, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} width={25} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="arrivals" name="Arrivals" fill="var(--brand-primary)" radius={[4, 4, 0, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Recent Activity */}
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Recent ER Activity</h3>
              <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/emergency/patients")}>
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

        {/* ── Active ER Patients Table ── */}
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-3">
            <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Active ER Patients</h3>
            <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/emergency/patients")}>
              View All<ChevronRight className="w-3 h-3 ml-0.5" />
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-zinc-900">
                <tr className="border-y border-gray-200 dark:border-zinc-800">
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Patient</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Triage</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Complaint</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Doctor</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Status</th>
                  <th className="text-left py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Arrival</th>
                  <th className="text-right py-2.5 px-4 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}></th>
                </tr>
              </thead>
              <tbody>
                {activePatients.slice(0, 8).map((patient) => {
                  const tConfig = triageLevelConfig[patient.triageLevel];
                  const initials = patient.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
                  return (
                    <tr
                      key={patient.id}
                      className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 cursor-pointer transition-colors"
                      onClick={() => navigateTo(`/emergency/patients/${patient.id}`)}
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-8 w-8 shrink-0">
                            <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: tConfig.color, fontWeight: 600 }}>{initials}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <span className="text-sm text-gray-900 dark:text-white block whitespace-nowrap" style={{ fontWeight: 500 }}>{patient.patientName}</span>
                            <span className="text-xs text-gray-500 dark:text-zinc-400">{patient.registrationNumber} · {patient.age}y/{patient.gender[0]}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${tConfig.bgClass} ${tConfig.textClass} ${tConfig.borderClass}`}>
                          <span className="w-2 h-2 rounded-full mr-1 inline-block" style={{ backgroundColor: tConfig.color }} />
                          {tConfig.label}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="min-w-0 max-w-[180px]">
                          <span className="text-sm text-gray-700 dark:text-zinc-300 truncate block">{patient.chiefComplaint}</span>
                          {patient.mlcCase && (
                            <Badge variant="outline" className="text-[0.5625rem] px-1 py-0 mt-0.5 bg-red-500/10 text-red-500 border-red-200 dark:border-red-800">MLC</Badge>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{patient.assignedDoctor}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                          patient.status === "Under Treatment" ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800" :
                          patient.status === "Waiting" ? "bg-red-500/10 text-red-500 border-red-200 dark:border-red-800" :
                          "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                        }`}>
                          {patient.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-sm text-gray-600 dark:text-zinc-400 whitespace-nowrap">
                          {new Date(patient.arrivalTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span className="text-xs text-gray-400 dark:text-zinc-500 block">{patient.modeOfArrival}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 dark:text-zinc-500" onClick={(e) => e.stopPropagation()}>
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
                            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); navigateTo(`/emergency/patients/${patient.id}`); }}>
                              <Eye className="w-4 h-4 mr-2" />View Details
                            </DropdownMenuItem>
                            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); }}>
                              <Stethoscope className="w-4 h-4 mr-2" />Start Treatment
                            </DropdownMenuItem>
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
    </>
  );
}







