"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  Heart,
  Thermometer,
  Droplets,
  Weight,
  Pill,
  Syringe,
  FileText,
  Users,
  AlertCircle,
  CheckCircle2,
  Clock,
  TrendingDown,
  TrendingUp,
  CalendarDays,
  Building2,
  Stethoscope,
  ChevronDown,
  ChevronUp,
  Download,
  ShieldCheck,
  Wind,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { PortalPageHead } from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PortalChips,
  PortalDesktopShell,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { downloadPdf } from "@/lib/document-pdf";
import { toHumanReadableEmrText } from "@/lib/emr-note-display";
import { getPatientEmrPdfUrl } from "@/services/patient-portal.service";
import { motion, AnimatePresence } from "motion/react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  AreaChart,
} from "recharts";
import { useChartColors } from "../../hooks/useChartColors";

const conditionStatusConfig: Record<
  string,
  { bg: string; text: string; dot: string }
> = {
  Active: {
    bg: "bg-red-50 dark:bg-red-900/20",
    text: "text-red-600 dark:text-red-400",
    dot: "bg-red-500",
  },
  Resolved: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    text: "text-emerald-600 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  Improving: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    text: "text-amber-600 dark:text-amber-400",
    dot: "bg-amber-500",
  },
};

const tabs = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "conditions", label: "Conditions", icon: Heart },
  { id: "medications", label: "Medications", icon: Pill },
  { id: "visits", label: "Visit Notes", icon: FileText },
  { id: "immunizations", label: "Immunizations", icon: Syringe },
  { id: "family", label: "Family History", icon: Users },
];

function isRefillSoon(
  refillDate: string | null,
  referenceDate = new Date(),
  daysAhead = 7,
): boolean {
  if (!refillDate) {
    return false;
  }

  const refill = new Date(`${refillDate}T00:00:00`);
  if (Number.isNaN(refill.getTime())) {
    return false;
  }

  const start = new Date(referenceDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + daysAhead);

  return refill >= start && refill <= end;
}

export function PatientEMRPage({
  embedded = false,
}: {
  /** Shown inside Home's EMR view: the record alone, no strip or row. */
  embedded?: boolean;
} = {}) {
  const { portalData } = usePatientPortalData();
  const { patient, emr } = portalData;
  /**
   * Home's "Medications" tile deep-links here with `?tab=medications`, so the
   * mobile grid can point at a section of the record rather than needing a
   * separate route.
   */
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab = tabs.some((tab) => tab.id === requestedTab)
    ? (requestedTab as string)
    : "overview";
  const [activeTab, setActiveTab] = useState(initialTab);
  const [expandedVisit, setExpandedVisit] = useState<string | null>(
    emr.visitNotes[0]?.id || null,
  );
  const cc = useChartColors();
  const hasEmrData =
    emr.vitals.length > 0 ||
    emr.conditions.length > 0 ||
    emr.medications.length > 0 ||
    emr.immunizations.length > 0 ||
    emr.visitNotes.length > 0 ||
    emr.familyHistory.length > 0;

  if (!hasEmrData) {
    return (
      <PortalDesktopShell
        eyebrow="Health record"
        desktopOnly={false}
        bare={embedded}
      >
        <div className="rounded-[14px] border border-gray-200 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <FileText className="mx-auto mb-3 h-10 w-10 text-gray-300 dark:text-zinc-700" />
          <p className="text-[0.8125rem] text-gray-500 dark:text-zinc-400">
            Your vitals, conditions, medicines and visit notes will appear here
            once your clinic records them.
          </p>
        </div>
      </PortalDesktopShell>
    );
  }

  const latestVitals = emr.vitals[0] ?? null;
  const prevVitals = emr.vitals[1] ?? null;
  const hasVitals = emr.vitals.length > 0;

  // Chart data (reversed for chronological order)
  const chartData = [...emr.vitals].reverse().map((v) => ({
    date: new Date(v.date).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
    }),
    sugar: v.sugar,
    weight: v.weight,
    pulse: v.pulse,
    bpSys: parseInt(v.bp.split("/")[0]),
    bpDia: parseInt(v.bp.split("/")[1]),
  }));

  const activeMeds = emr.medications.filter((m) => m.status === "Active");
  const activeConditions = emr.conditions.filter((c) => c.status === "Active");
  const refillSoonCount = activeMeds.filter((m) =>
    isRefillSoon(m.refillDate),
  ).length;

  return (
    <PortalDesktopShell
      eyebrow="Health record"
      desktopOnly={false}
      bare={embedded}
      bareClassName="space-y-5"
      contentClassName="space-y-5 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-0 sm:px-6 lg:p-0"
      actions={
        <button
          className="whitespace-nowrap rounded-[20px] border border-white/40 bg-white/14 px-2.5 py-1 text-[0.6875rem] text-white transition-colors hover:bg-white/25"
          style={{ fontWeight: 500 }}
          onClick={() => downloadPdf(getPatientEmrPdfUrl())}
        >
          <Download className="mr-0.5 inline h-3 w-3 align-[-2px]" />
          Export
        </button>
      }
    >
      {/* ── Mobile page head (mockup .pagehead) ── */}
      <div className="-mx-4 lg:hidden">
        <PortalPageHead
          title={initialTab === "medications" ? "Medications" : "Health record"}
          backHref={patientPortalRoutes.home}
          action={
            <button
              type="button"
              aria-label="Export health report"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--journey-line)] bg-white text-[var(--brand-primary)] dark:bg-zinc-900"
              onClick={() => downloadPdf(getPatientEmrPdfUrl())}
            >
              <Download className="h-4 w-4" />
            </button>
          }
        />
      </div>

      {/* Patient banner — phone only: on desktop the shell's identity band
          already carries the name, UHID and allergy chips. */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-[14px] border border-gray-200 bg-white p-4 lg:hidden dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-3 flex-1">
            <Avatar className="w-12 h-12">
              <AvatarFallback
                className="text-white text-sm"
                style={{
                  backgroundColor: "var(--brand-primary)",
                  fontWeight: 600,
                }}
              >
                {patient.avatar}
              </AvatarFallback>
            </Avatar>
            <div>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {patient.name}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {patient.gender}, {patient.age} yrs &middot;{" "}
                {patient.bloodGroup} &middot; Patient #{patient.patientNumber}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {patient.allergies.map((a) => (
              <span
                key={a}
                className="text-[0.625rem] px-2 py-0.5 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-full border border-red-100 dark:border-red-800/30 flex items-center gap-1"
              >
                <AlertCircle className="w-2.5 h-2.5" /> {a}
              </span>
            ))}
            <Badge
              variant="outline"
              className="text-[0.625rem] border-violet-200 text-violet-600 bg-violet-50 dark:bg-violet-900/20 dark:border-violet-800"
            >
              <ShieldCheck className="w-3 h-3 mr-1" />{" "}
              {patient.insuranceProvider}
            </Badge>
          </div>
        </div>
      </motion.div>

      {/* Sections, as the portal's filter chips */}
      <PortalChips
        chips={tabs.map((tab) => ({ id: tab.id, label: tab.label }))}
        activeId={activeTab}
        onSelect={setActiveTab}
        className="flex flex-wrap gap-[7px]"
      />

      {/* === TAB CONTENT === */}
      <AnimatePresence mode="wait">
        {/* ── OVERVIEW TAB ── */}
        {activeTab === "overview" && (
          <motion.div
            key="overview"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-5"
          >
            {hasVitals ? (
              <>
                {/* Latest Vitals */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h2
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Latest Vitals
                    </h2>
                    <span className="text-[0.6875rem] text-gray-400">
                      Recorded{" "}
                      {new Date(latestVitals!.date).toLocaleDateString(
                        "en-IN",
                        { day: "2-digit", month: "short", year: "numeric" },
                      )}{" "}
                      at {latestVitals!.clinic}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                    {[
                      {
                        label: "Blood Pressure",
                        value: latestVitals!.bp,
                        unit: "mmHg",
                        icon: Heart,
                        color: "text-red-500",
                        bg: "bg-red-50 dark:bg-red-900/20",
                        prev: prevVitals?.bp,
                      },
                      {
                        label: "Pulse",
                        value: latestVitals!.pulse,
                        unit: "bpm",
                        icon: Activity,
                        color: "text-[var(--brand-primary)]",
                        bg: "bg-[var(--brand-primary)]/10",
                        prev: prevVitals?.pulse,
                      },
                      {
                        label: "SpO2",
                        value: latestVitals!.spo2,
                        unit: "%",
                        icon: Wind,
                        color: "text-violet-500",
                        bg: "bg-violet-50 dark:bg-violet-900/20",
                        prev: prevVitals?.spo2,
                      },
                      {
                        label: "Temperature",
                        value: latestVitals!.temp,
                        unit: "F",
                        icon: Thermometer,
                        color: "text-amber-500",
                        bg: "bg-amber-50 dark:bg-amber-900/20",
                        prev: prevVitals?.temp,
                      },
                      {
                        label: "Weight",
                        value: latestVitals!.weight,
                        unit: "kg",
                        icon: Weight,
                        color: "text-emerald-500",
                        bg: "bg-emerald-50 dark:bg-emerald-900/20",
                        prev: prevVitals?.weight,
                      },
                      {
                        label: "Blood Sugar",
                        value: latestVitals!.sugar ?? "--",
                        unit: "mg/dL",
                        icon: Droplets,
                        color: "text-rose-500",
                        bg: "bg-rose-50 dark:bg-rose-900/20",
                        prev: prevVitals?.sugar,
                      },
                    ].map((vital, i) => {
                      const numVal =
                        typeof vital.value === "number" ? vital.value : null;
                      const numPrev =
                        typeof vital.prev === "number" ? vital.prev : null;
                      const trend =
                        numVal !== null && numPrev !== null
                          ? numVal < numPrev
                            ? "down"
                            : numVal > numPrev
                              ? "up"
                              : null
                          : null;
                      return (
                        <motion.div
                          key={vital.label}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: i * 0.04, duration: 0.3 }}
                          className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-3.5"
                        >
                          <div className="flex items-center gap-2 mb-2">
                            <div
                              className={`w-7 h-7 rounded-lg ${vital.bg} flex items-center justify-center`}
                            >
                              <vital.icon
                                className={`w-3.5 h-3.5 ${vital.color}`}
                              />
                            </div>
                            <span
                              className="text-[0.625rem] text-gray-400 uppercase tracking-wider"
                              style={{ fontWeight: 600 }}
                            >
                              {vital.label}
                            </span>
                          </div>
                          <div className="flex items-end gap-1.5">
                            <span
                              className="text-xl text-gray-900 dark:text-white leading-none"
                              style={{ fontWeight: 700 }}
                            >
                              {vital.value}
                            </span>
                            <span className="text-[0.625rem] text-gray-400 mb-0.5">
                              {vital.unit}
                            </span>
                          </div>
                          {trend && (
                            <div
                              className={`flex items-center gap-0.5 mt-1.5 text-[0.625rem] ${trend === "down" ? "text-emerald-500" : "text-amber-500"}`}
                            >
                              {trend === "down" ? (
                                <TrendingDown className="w-3 h-3" />
                              ) : (
                                <TrendingUp className="w-3 h-3" />
                              )}
                              vs previous
                            </div>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                </div>

                {/* Charts */}
                <div className="grid lg:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4">
                    <h3
                      className="text-xs text-gray-900 dark:text-white mb-3"
                      style={{ fontWeight: 600 }}
                    >
                      Blood Sugar Trend
                    </h3>
                    <ResponsiveContainer width="100%" height={180}>
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient
                            id="sugarGrad"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="var(--brand-primary)"
                              stopOpacity={0.15}
                            />
                            <stop
                              offset="95%"
                              stopColor="var(--brand-primary)"
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={cc.grid}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 10, fill: cc.tickFill }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 10, fill: cc.tickFill }}
                          axisLine={false}
                          tickLine={false}
                          domain={[100, 200]}
                        />
                        <Tooltip
                          contentStyle={{
                            fontSize: 11,
                            borderRadius: 8,
                            border: `1px solid ${cc.tooltip.border}`,
                            backgroundColor: cc.tooltip.bg,
                            color: cc.tooltip.text,
                            boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                          }}
                          labelStyle={{
                            fontWeight: 600,
                            marginBottom: 4,
                            color: cc.tooltip.label,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="sugar"
                          stroke="var(--brand-primary)"
                          strokeWidth={2}
                          fill="url(#sugarGrad)"
                          dot={{ r: 3, fill: "var(--brand-primary)" }}
                          name="Sugar (mg/dL)"
                          connectNulls={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4">
                    <h3
                      className="text-xs text-gray-900 dark:text-white mb-3"
                      style={{ fontWeight: 600 }}
                    >
                      Blood Pressure Trend
                    </h3>
                    <ResponsiveContainer width="100%" height={180}>
                      <LineChart data={chartData}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={cc.grid}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 10, fill: cc.tickFill }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 10, fill: cc.tickFill }}
                          axisLine={false}
                          tickLine={false}
                          domain={[60, 150]}
                        />
                        <Tooltip
                          contentStyle={{
                            fontSize: 11,
                            borderRadius: 8,
                            border: `1px solid ${cc.tooltip.border}`,
                            backgroundColor: cc.tooltip.bg,
                            color: cc.tooltip.text,
                            boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                          }}
                          labelStyle={{
                            fontWeight: 600,
                            marginBottom: 4,
                            color: cc.tooltip.label,
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="bpSys"
                          stroke="#ef4444"
                          strokeWidth={2}
                          dot={{ r: 3, fill: "#ef4444" }}
                          name="Systolic"
                        />
                        <Line
                          type="monotone"
                          dataKey="bpDia"
                          stroke="#f59e0b"
                          strokeWidth={2}
                          dot={{ r: 3, fill: "#f59e0b" }}
                          name="Diastolic"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-6 text-center">
                <Activity className="w-8 h-8 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                <h2
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  No Vitals Recorded Yet
                </h2>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Conditions, medications, and visit notes are available, but
                  vitals history has not been recorded yet.
                </p>
              </div>
            )}

            {/* Active Conditions + Active Meds side by side */}
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
                  <Heart className="w-3.5 h-3.5 text-red-500" />
                  <span
                    className="text-[0.8125rem] text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Active Conditions ({activeConditions.length})
                  </span>
                </div>
                <div className="divide-y divide-gray-100 dark:divide-zinc-800/60">
                  {activeConditions.map((c) => (
                    <div
                      key={c.id}
                      className="px-4 py-3 flex items-center gap-3"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p
                          className="text-[0.8125rem] text-gray-900 dark:text-white truncate"
                          style={{ fontWeight: 500 }}
                        >
                          {c.name}
                        </p>
                        <p className="text-[0.6875rem] text-gray-400">
                          {c.severity} &middot; Since{" "}
                          {new Date(c.diagnosedDate).getFullYear()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
                  <Pill className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span
                    className="text-[0.8125rem] text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Active Medications ({activeMeds.length})
                  </span>
                </div>
                <div className="divide-y divide-gray-100 dark:divide-zinc-800/60">
                  {activeMeds.map((m) => (
                    <div
                      key={m.id}
                      className="px-4 py-3 flex items-center gap-3"
                    >
                      <div className="w-7 h-7 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                        <Pill className="w-3 h-3 text-[var(--brand-primary)]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p
                          className="text-[0.8125rem] text-gray-900 dark:text-white truncate"
                          style={{ fontWeight: 500 }}
                        >
                          {m.name}
                        </p>
                        <p className="text-[0.6875rem] text-gray-400">
                          {m.dosage} &middot; {m.frequency}
                        </p>
                      </div>
                      <span className="text-[0.625rem] text-gray-400 shrink-0">
                        {m.condition}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {hasVitals && (
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
                  <Activity className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span
                    className="text-[0.8125rem] text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Vitals History
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-gray-100 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-800/30">
                        {[
                          "Date",
                          "BP",
                          "Pulse",
                          "SpO2",
                          "Temp",
                          "Weight",
                          "BMI",
                          "Sugar",
                          "Clinic",
                        ].map((h) => (
                          <th
                            key={h}
                            className="px-4 py-2.5 text-[0.625rem] text-gray-400 uppercase tracking-wider text-left whitespace-nowrap"
                            style={{ fontWeight: 600 }}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-zinc-800/60">
                      {emr.vitals.map((v) => (
                        <tr
                          key={v.id}
                          className="hover:bg-gray-50/50 dark:hover:bg-zinc-800/20 transition-colors"
                        >
                          <td
                            className="px-4 py-2.5 text-[0.75rem] text-gray-900 dark:text-white whitespace-nowrap"
                            style={{ fontWeight: 500 }}
                          >
                            {new Date(v.date).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300 whitespace-nowrap">
                            {v.bp}
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300">
                            {v.pulse}
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300">
                            {v.spo2}%
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300">
                            {v.temp}F
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300">
                            {v.weight} kg
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300">
                            {v.bmi}
                          </td>
                          <td className="px-4 py-2.5 text-[0.75rem] text-gray-700 dark:text-zinc-300">
                            {v.sugar ?? "--"}
                          </td>
                          <td className="px-4 py-2.5 text-[0.6875rem] text-gray-400 whitespace-nowrap">
                            {v.clinic}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* ── CONDITIONS TAB ── */}
        {activeTab === "conditions" && (
          <motion.div
            key="conditions"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-3"
          >
            {emr.conditions.map((c, i) => {
              const sc =
                conditionStatusConfig[c.status] || conditionStatusConfig.Active;
              return (
                <motion.div
                  key={c.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04, duration: 0.3 }}
                  className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4 hover:shadow-md transition-shadow"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-lg ${sc.bg} flex items-center justify-center shrink-0`}
                    >
                      <Heart className={`w-4.5 h-4.5 ${sc.text}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {c.name}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 text-[0.625rem] px-2 py-0.5 rounded-full ${sc.bg} ${sc.text}`}
                          style={{ fontWeight: 500 }}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${sc.dot}`}
                          />
                          {c.status}
                        </span>
                      </div>
                      <p className="text-[0.75rem] text-gray-500 dark:text-zinc-400 mb-2 whitespace-pre-line">
                        {toHumanReadableEmrText(c.notes)}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-[0.6875rem] text-gray-400">
                        <span className="flex items-center gap-1">
                          <Stethoscope className="w-3 h-3" /> {c.doctor}
                        </span>
                        <span className="flex items-center gap-1">
                          <CalendarDays className="w-3 h-3" /> Diagnosed{" "}
                          {new Date(c.diagnosedDate).toLocaleDateString(
                            "en-IN",
                            { day: "2-digit", month: "short", year: "numeric" },
                          )}
                        </span>
                        <Badge variant="outline" className="text-[0.625rem]">
                          {c.severity}
                        </Badge>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}

        {/* ── MEDICATIONS TAB ── */}
        {activeTab === "medications" && (
          <motion.div
            key="medications"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-3"
          >
            {/* Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <Pill className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <span className="text-xs text-gray-500 dark:text-zinc-400">
                    Active
                  </span>
                </div>
                <p
                  className="text-xl text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {activeMeds.length}
                </p>
              </div>
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  </div>
                  <span className="text-xs text-gray-500 dark:text-zinc-400">
                    Completed
                  </span>
                </div>
                <p
                  className="text-xl text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {
                    emr.medications.filter((m) => m.status === "Completed")
                      .length
                  }
                </p>
              </div>
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4 col-span-2 sm:col-span-1">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center">
                    <Clock className="w-4 h-4 text-amber-600" />
                  </div>
                  <span className="text-xs text-gray-500 dark:text-zinc-400">
                    Refill Soon
                  </span>
                </div>
                <p
                  className="text-xl text-amber-600"
                  style={{ fontWeight: 700 }}
                >
                  {refillSoonCount}
                </p>
              </div>
            </div>

            {/* Medication Cards */}
            {emr.medications.map((m, i) => {
              const isActive = m.status === "Active";
              const needsRefill = isRefillSoon(m.refillDate);
              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04, duration: 0.3 }}
                  className={`bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4 hover:shadow-md transition-shadow ${!isActive ? "opacity-60" : ""}`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                      <Pill className="w-4.5 h-4.5 text-[var(--brand-primary)]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {m.name}
                        </p>
                        <Badge
                          variant="outline"
                          className={`text-[0.625rem] ${isActive ? "border-[var(--brand-primary)]/30 text-[var(--brand-primary)] bg-[var(--brand-primary)]/5" : "border-gray-200 dark:border-zinc-700 text-gray-500"}`}
                        >
                          {m.status}
                        </Badge>
                        {needsRefill && isActive && (
                          <span className="text-[0.625rem] px-1.5 py-0.5 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 rounded-full border border-amber-100 dark:border-amber-800/30">
                            Refill needed
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        {m.condition}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[0.6875rem] text-gray-400">
                        <span className="px-2 py-0.5 bg-gray-100 dark:bg-zinc-800 rounded-md">
                          {m.dosage}
                        </span>
                        <span>{m.frequency}</span>
                        <span className="flex items-center gap-1">
                          <Stethoscope className="w-3 h-3" /> {m.prescribedBy}
                        </span>
                        {m.refillDate && (
                          <span className="flex items-center gap-1">
                            <CalendarDays className="w-3 h-3" /> Refill:{" "}
                            {new Date(m.refillDate).toLocaleDateString(
                              "en-IN",
                              { day: "2-digit", month: "short" },
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}

        {/* ── VISIT NOTES TAB ── */}
        {activeTab === "visits" && (
          <motion.div
            key="visits"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-3"
          >
            {emr.visitNotes.map((vn, i) => {
              const isOpen = expandedVisit === vn.id;
              return (
                <motion.div
                  key={vn.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04, duration: 0.3 }}
                  className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden hover:shadow-md transition-shadow"
                >
                  <button
                    className="w-full flex items-center gap-4 p-4 text-left"
                    onClick={() => setExpandedVisit(isOpen ? null : vn.id)}
                  >
                    <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                      <FileText className="w-4.5 h-4.5 text-[var(--brand-primary)]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-sm text-gray-900 dark:text-white truncate"
                        style={{ fontWeight: 500 }}
                      >
                        {vn.chiefComplaint}
                      </p>
                      <div className="flex items-center gap-3 mt-1 text-[0.6875rem] text-gray-400">
                        <span className="flex items-center gap-1">
                          <Stethoscope className="w-3 h-3" /> {vn.doctor}
                        </span>
                        <Badge variant="outline" className="text-[0.625rem]">
                          {vn.department}
                        </Badge>
                        <span className="flex items-center gap-1">
                          <CalendarDays className="w-3 h-3" />
                          {new Date(vn.date).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                    )}
                  </button>

                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 pb-4 space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                          <div className="grid sm:grid-cols-2 gap-3">
                            {[
                              {
                                label: "Examination",
                                content: vn.examination,
                                color:
                                  "border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/[0.03]",
                              },
                              {
                                label: "Assessment",
                                content: vn.assessment,
                                color:
                                  "border-violet-100 dark:border-violet-800/30 bg-violet-50/50 dark:bg-violet-900/10",
                              },
                            ].map((s) => (
                              <div
                                key={s.label}
                                className={`rounded-lg p-3.5 border ${s.color}`}
                              >
                                <p
                                  className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1.5"
                                  style={{ fontWeight: 600 }}
                                >
                                  {s.label}
                                </p>
                                <p className="text-[0.75rem] text-gray-700 dark:text-zinc-300 leading-relaxed">
                                  {s.content}
                                </p>
                              </div>
                            ))}
                          </div>
                          <div className="rounded-lg p-3.5 border border-emerald-100 dark:border-emerald-800/30 bg-emerald-50/50 dark:bg-emerald-900/10">
                            <p
                              className="text-[0.625rem] uppercase tracking-wider text-emerald-600 mb-1.5"
                              style={{ fontWeight: 600 }}
                            >
                              Plan
                            </p>
                            <p className="text-[0.75rem] text-gray-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line">
                              {toHumanReadableEmrText(vn.plan)}
                            </p>
                          </div>
                          <div className="text-[0.6875rem] text-gray-400 flex items-center gap-1">
                            <Building2 className="w-3 h-3" /> {vn.clinic}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </motion.div>
        )}

        {/* ── IMMUNIZATIONS TAB ── */}
        {activeTab === "immunizations" && (
          <motion.div
            key="immunizations"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-3"
          >
            {emr.immunizations.map((imm, i) => (
              <motion.div
                key={imm.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04, duration: 0.3 }}
                className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4 hover:shadow-md transition-shadow"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 flex items-center justify-center shrink-0">
                    <Syringe className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {imm.name}
                      </p>
                      <Badge
                        variant="outline"
                        className="text-[0.625rem] border-emerald-200 text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-800"
                      >
                        {imm.dose}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 mt-1 text-[0.6875rem] text-gray-400">
                      <span className="flex items-center gap-1">
                        <CalendarDays className="w-3 h-3" />
                        {new Date(imm.date).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                      <span className="flex items-center gap-1">
                        <Building2 className="w-3 h-3" /> {imm.provider}
                      </span>
                      {imm.nextDue && (
                        <span className="text-amber-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Next:{" "}
                          {new Date(imm.nextDue).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}

        {/* ── FAMILY HISTORY TAB ── */}
        {activeTab === "family" && (
          <motion.div
            key="family"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-3"
          >
            {emr.familyHistory.map((fh, i) => (
              <motion.div
                key={fh.relation}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04, duration: 0.3 }}
                className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-4 hover:shadow-md transition-shadow"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                    <Users className="w-4.5 h-4.5 text-[var(--brand-primary)]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {fh.relation}
                      </p>
                      <span
                        className={`text-[0.625rem] px-2 py-0.5 rounded-full ${
                          fh.status === "Alive"
                            ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400"
                            : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
                        }`}
                        style={{ fontWeight: 500 }}
                      >
                        {fh.status}
                        {fh.age ? `, ${fh.age} yrs` : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {fh.conditions.map((c) => (
                        <span
                          key={c}
                          className="text-[0.625rem] px-2 py-0.5 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 rounded-full border border-amber-100 dark:border-amber-800/30"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </PortalDesktopShell>
  );
}
