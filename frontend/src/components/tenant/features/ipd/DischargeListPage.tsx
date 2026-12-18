"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarClock, Eye, Loader2, LogOut, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  calculateAdmissionStayDays,
  ipdAdmissionsService,
  type AdmissionResponseDto,
} from "@/services/ipd-admissions.service";
import {
  DischargeAdmissionDialog,
  dischargeTargetFromAdmission,
  type DischargeTarget,
} from "./beds/DischargeAdmissionDialog";

type Tab = "due" | "done";

const OUTCOME_STYLE: Record<string, string> = {
  Discharged: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  LAMA: "border-rose-200 bg-rose-500/10 text-rose-700 dark:border-rose-900 dark:text-rose-400",
  Expired: "border-gray-300 bg-gray-500/10 text-gray-700 dark:border-zinc-700 dark:text-zinc-300",
  Transferred: "border-sky-200 bg-sky-500/10 text-sky-700 dark:border-sky-900 dark:text-sky-400",
};

const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/** Today's date in the browser's zone, as YYYY-MM-DD, to compare with expectedDischarge. */
function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Who is due to go home, and who has gone. Discharging closes the admission's
 * bed stay and sends the bed to housekeeping.
 */
export function DischargeListPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canDischarge =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:discharge");

  const [admissions, setAdmissions] = useState<AdmissionResponseDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("due");
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<DischargeTarget | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setAdmissions(
        await ipdAdmissionsService.listAdmissions(
          activeBranch?.id ? { branchId: activeBranch.id } : {},
        ),
      );
    } catch (error) {
      console.error("Failed to load admissions", error);
    } finally {
      setIsLoading(false);
    }
  }, [activeBranch?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const today = todayIso();
  const due = useMemo(
    () =>
      admissions
        .filter((a) => a.status === "Active")
        // Overdue first, then due today, then by expected date, then the rest.
        .sort((a, b) => (a.expectedDischarge ?? "9999").localeCompare(b.expectedDischarge ?? "9999")),
    [admissions],
  );
  const done = useMemo(
    () =>
      admissions
        .filter((a) => a.status !== "Active")
        .sort((a, b) => (b.dischargedOn ?? "").localeCompare(a.dischargedOn ?? "")),
    [admissions],
  );
  const dueToday = due.filter((a) => a.expectedDischarge && a.expectedDischarge <= today).length;
  const dischargedToday = done.filter((a) => a.dischargedOn?.slice(0, 10) === today).length;

  const rows = (tab === "due" ? due : done).filter((a) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [a.patientName, a.patientUhid, a.admissionNumber, a.ward, a.bedNumber, a.doctorName]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(term);
  });

  return (
    <>
      <PageHeader
        title="Discharges"
        breadcrumbs={[{ label: "IPD" }, { label: "Discharges" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load()}
        isReloading={isLoading}
      />

      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "In-patients", value: due.length },
            { label: "Due today / overdue", value: dueToday, tone: "text-amber-600 dark:text-amber-400" },
            { label: "Discharged today", value: dischargedToday, tone: "text-emerald-600 dark:text-emerald-400" },
            { label: "Discharged (all)", value: done.length },
          ].map((stat) => (
            <div key={stat.label} className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
              <div className="text-xs text-gray-500 dark:text-zinc-400">{stat.label}</div>
              <div className={`text-2xl ${stat.tone ?? "text-gray-900 dark:text-white"}`} style={{ fontWeight: 700 }}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-gray-200 p-0.5 dark:border-zinc-800">
            {([
              ["due", `Due for discharge (${due.length})`],
              ["done", `Discharged (${done.length})`],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={`rounded px-3 py-1.5 text-xs ${
                  tab === value
                    ? "bg-gray-100 text-gray-900 dark:bg-zinc-800 dark:text-white"
                    : "text-gray-500 dark:text-zinc-400"
                }`}
                style={tab === value ? { fontWeight: 600 } : undefined}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative ml-auto w-full max-w-xs">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
            <Input
              className="h-9 pl-8"
              placeholder="Search patient, UHID, admission, bed"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading...
            </div>
          ) : rows.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-500 dark:text-zinc-400">
              {tab === "due" ? "No patients are admitted right now." : "No discharges yet."}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Patient</th>
                  <th className="px-3 py-2 text-left font-medium">Ward / Bed</th>
                  <th className="px-3 py-2 text-left font-medium">Admitted</th>
                  <th className="px-3 py-2 text-left font-medium">
                    {tab === "due" ? "Expected discharge" : "Discharged"}
                  </th>
                  <th className="px-3 py-2 text-left font-medium">Doctor</th>
                  <th className="px-3 py-2 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-900">
                {rows.map((a) => {
                  const overdue = tab === "due" && !!a.expectedDischarge && a.expectedDischarge < today;
                  const dueNow = tab === "due" && a.expectedDischarge === today;
                  return (
                    <tr key={a.id} className="hover:bg-gray-50 dark:hover:bg-zinc-900/50">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => openPatientDetail(a.patientId, a.patientName)}
                          className="text-left text-gray-900 hover:underline dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {a.patientName}
                        </button>
                        <div className="text-xs text-gray-500 dark:text-zinc-400">
                          {a.admissionNumber}
                          {a.patientUhid ? ` · UHID ${a.patientUhid}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-gray-700 dark:text-zinc-300">
                        {a.ward} / {a.bedNumber}
                        <div className="text-xs text-gray-500 dark:text-zinc-400">{a.roomName}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-gray-700 dark:text-zinc-300">
                        {dateLabel(a.admittedOn)}
                        <div className="text-xs text-gray-500 dark:text-zinc-400">
                          {calculateAdmissionStayDays(a.admittedOn, a.dischargedOn)} days
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {tab === "due" ? (
                          a.expectedDischarge ? (
                            <span
                              className={`flex items-center gap-1 ${
                                overdue
                                  ? "text-rose-600 dark:text-rose-400"
                                  : dueNow
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-gray-700 dark:text-zinc-300"
                              }`}
                            >
                              {overdue ? <AlertCircle className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
                              {dateLabel(a.expectedDischarge)}
                              {overdue ? " (overdue)" : dueNow ? " (today)" : ""}
                            </span>
                          ) : (
                            <span className="text-gray-400">Not set</span>
                          )
                        ) : (
                          <span className="flex items-center gap-2">
                            {a.dischargedOn ? dateLabel(a.dischargedOn) : "-"}
                            <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${OUTCOME_STYLE[a.status] ?? ""}`}>
                              {a.status === "Transferred" ? "Referred out" : a.status}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-gray-700 dark:text-zinc-300">{a.doctorName}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => navigateTo(`/ipd/admissions/${a.id}`)}
                        >
                          <Eye className="mr-1 h-3.5 w-3.5" /> View
                        </Button>
                        {tab === "due" && canDischarge && (
                          <Button
                            size="sm"
                            className="ml-1 h-8 text-xs text-white"
                            style={{ backgroundColor: "var(--brand-primary)" }}
                            onClick={() => setTarget(dischargeTargetFromAdmission(a))}
                          >
                            <LogOut className="mr-1 h-3.5 w-3.5" /> Discharge
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <DischargeAdmissionDialog
        target={target}
        onClose={() => setTarget(null)}
        onDischarged={(updated) => {
          setAdmissions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          setTarget(null);
        }}
      />
    </>
  );
}
