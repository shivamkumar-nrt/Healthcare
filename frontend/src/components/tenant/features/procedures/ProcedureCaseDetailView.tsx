"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  DoorOpen,
  FileText,
  FlaskConical,
  History,
  Lock,
  MapPin,
  NotebookPen,
  PenLine,
  Phone,
  Receipt,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Timer,
  User,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/components/ui/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { buildConsultationEmrHref } from "@/components/tenant/features/patients/patient-emr-entry.helpers";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { formatCurrencyAmount } from "@/lib/currency-format";
import {
  procedureRecordService,
  type ProcedureCaseDetail,
} from "@/services/procedure-record.service";
import { SectionCard } from "./procedure-record-ui";
import {
  activeFlags,
  consumableRows,
  durationSourceLabel,
  followUpSummary,
  formatDurationMinutes,
  generalDetailRows,
  personName,
  resolveSittingDuration,
  responseSummary,
  signOffRows,
  sittingBillingLines,
  templateParameterGroups,
  timelineSteps,
  withOtherText,
  type DetailRow,
} from "./procedure-case-detail.helpers";

const STATUS_COLOR: Record<string, string> = {
  Scheduled: "var(--cal-status-scheduled)",
  "Pre-Op": "var(--cal-status-pre-op)",
  Engaged: "var(--cal-status-engaged)",
  "Checked Out": "var(--cal-status-checked-out)",
  Cancelled: "var(--cal-status-cancelled)",
  "Not Available": "var(--cal-status-not-available)",
};

/*
 * The calendar's status tokens, pulled toward the text colour. The raw
 * "Checked Out" grey is tuned for a light surface and all but vanishes on a
 * dark one; mixed with --foreground it reads in both themes.
 */
function statusColor(status: string) {
  const token = STATUS_COLOR[status] ?? "var(--cal-status-scheduled)";
  return `color-mix(in srgb, ${token} 55%, var(--foreground))`;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value,
  );
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function initials(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/* ───────────────────────────── Small pieces ───────────────────────────── */

function MetaItem({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="text-foreground">{children}</span>
    </span>
  );
}

function StatTile({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: "default" | "alert" | "ok" | "muted";
}) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card px-4 py-3",
        tone === "alert"
          ? "border-amber-300 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-500/10"
          : "border-border",
      )}
    >
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-lg font-semibold",
          tone === "alert"
            ? "text-amber-700 dark:text-amber-400"
            : tone === "ok"
              ? "text-emerald-700 dark:text-emerald-400"
              : tone === "muted"
                ? "text-muted-foreground"
                : "text-foreground",
        )}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function PersonCard({
  role,
  name,
  icon: Icon,
  note,
}: {
  role: string;
  name: string | null;
  icon: React.ComponentType<{ className?: string }>;
  note?: string | null;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
          name
            ? "bg-primary/10 text-primary"
            : "bg-muted text-muted-foreground",
        )}
      >
        {name ? initials(name) : <Icon className="h-4 w-4" />}
      </span>
      <div className="min-w-0">
        <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
          {role}
        </p>
        <p
          className={cn(
            "truncate text-sm",
            name
              ? "font-medium text-foreground"
              : "italic text-muted-foreground",
          )}
        >
          {name ?? "Not recorded"}
        </p>
        {note ? (
          <p className="truncate text-[0.6875rem] text-muted-foreground">
            {note}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Pills({
  values,
  tone = "default",
}: {
  values: string[];
  tone?: "default" | "alert" | "ok";
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <span
          key={value}
          className={cn(
            "rounded-full border px-2.5 py-0.5 text-xs font-medium",
            tone === "alert"
              ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
              : tone === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-border bg-muted/50 text-foreground",
          )}
        >
          {value}
        </span>
      ))}
    </div>
  );
}

function DefinitionGrid({ rows }: { rows: DetailRow[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <div key={row.label} className="min-w-0">
          <dt className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
            {row.label}
          </dt>
          <dd className="mt-1 text-sm text-foreground">
            {row.values?.length ? <Pills values={row.values} /> : row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h3>
  );
}

function NoteBlock({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <SubHeading>{label}</SubHeading>
      <p className="whitespace-pre-wrap rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-foreground">
        {text}
      </p>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Skeleton className="h-36 w-full rounded-xl" />
      <div className="grid gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-20 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

/* ───────────────────────────── The view ───────────────────────────── */

/**
 * The read-only account of one performed sitting, opened from the Procedure
 * Log's "View Details" and from a finished sitting's deep link.
 *
 * It shows what the Procedure Record documents — who did it, the parameters
 * under their template labels, consumables, the response, sign-offs — beside
 * the booking it was performed under. Nothing here is editable: corrections to
 * a locked record are amendments, made on the record itself.
 */
export function ProcedureCaseDetailView({
  scheduledCaseId,
  onClose,
}: {
  scheduledCaseId: string;
  /** Closes the dialog hosting this view before navigating elsewhere. */
  onClose?: () => void;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const { canOpenProcedureRecord, canOpenConsultationRecord } =
    useClinicalRecordAccess();
  const { openPatientDetail } = usePatientDetailModal();
  /** The last answer, tagged with the sitting it is for. */
  const [result, setResult] = useState<{
    id: string;
    detail: ProcedureCaseDetail | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void procedureRecordService
      .getCaseDetail(scheduledCaseId)
      .then((data) => {
        if (active) {
          setResult({ id: scheduledCaseId, detail: data, error: null });
        }
      })
      .catch((reason: unknown) => {
        if (!active) return;
        const message =
          reason instanceof Error
            ? reason.message
            : "Failed to load procedure details";
        setResult({ id: scheduledCaseId, detail: null, error: message });
        toast.error(message);
      });
    return () => {
      active = false;
    };
  }, [scheduledCaseId]);

  // Loading until the answer for *this* sitting is in, so switching sittings
  // never shows the previous one's details.
  const loading = result?.id !== scheduledCaseId;
  const detail = loading ? null : (result?.detail ?? null);
  const error = loading ? null : (result?.error ?? null);

  const view = useMemo(() => {
    if (!detail) return null;
    const { sitting, record, people, timeline } = detail;
    const details = record?.procedureDetails ?? {};
    const steps = timelineSteps(timeline, sitting.status, people);
    const engagedAt = steps.find((step) => step.status === "Engaged")?.at;
    const checkedOutAt = steps.find(
      (step) => step.status === "Checked Out",
    )?.at;
    const duration = resolveSittingDuration({
      recordedDuration:
        typeof details.duration === "string" ? details.duration : null,
      actualDurationMinutes: sitting.actualDurationMinutes,
      engagedAt,
      checkedOutAt,
    });
    return {
      steps,
      duration,
      response: record ? responseSummary(record.immediateResponse) : null,
      consumables: consumableRows(record?.consumables, people),
      billing: sittingBillingLines(sitting),
      general: generalDetailRows(details),
      parameters: record
        ? templateParameterGroups(
            record.procedureCategory,
            details.categorySpecific as Record<string, unknown> | undefined,
          )
        : [],
      diagnosis: withOtherText(record?.diagnosis, details.diagnosisOther),
      areas: withOtherText(record?.areaTreated, details.areaOther),
      preFlags: activeFlags(record?.preFlags),
      postFlags: activeFlags(record?.postFlags),
      screeningPositive: activeFlags(record?.screeningFlags),
      followUp: record ? followUpSummary(record) : null,
      signOffs: record ? signOffRows(record, people) : [],
      treatingDoctor: record
        ? personName(people, record.treatingDoctorId)
        : null,
      performedBy: record
        ? personName(people, record.performedByStaffId)
        : null,
      assistedBy: record ? personName(people, record.assistedByStaffId) : null,
    };
  }, [detail]);

  if (loading) return <DetailSkeleton />;
  if (error || !detail || !view) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground">
        {error ?? "This procedure could not be found."}
      </div>
    );
  }

  const { sitting, patient, record, invoice, people } = detail;
  const color = statusColor(sitting.status);
  const canCreateRecord =
    permissionsLoading ||
    hasPermissionSlug(permissionSlugs, "tenant:procedure.workflow:create");
  const canUpdateRecord =
    permissionsLoading ||
    hasPermissionSlug(permissionSlugs, "tenant:procedure.workflow:update");
  const notPerformed =
    sitting.status === "Cancelled" || sitting.status === "Not Available";
  const recordAction =
    !canOpenProcedureRecord || notPerformed
      ? null
      : !record
        ? canCreateRecord
          ? "Open procedure record"
          : null
        : record.status === "draft" && canUpdateRecord
          ? "Continue documenting"
          : null;

  const openRecord = () => {
    const params = new URLSearchParams({
      patientId: sitting.patientId,
      patientName: patient.fullName,
      scheduledCaseId: sitting.id,
      procedureName: sitting.procedureName,
      date: sitting.scheduledDate,
      step: "record",
    });
    if (sitting.consultingDoctorId) {
      params.set("doctorId", sitting.consultingDoctorId);
    }
    onClose?.();
    navigateTo(`/procedures/record?${params.toString()}`);
  };

  const openEmr = () => {
    if (!sitting.consultationAppointmentId) return;
    onClose?.();
    navigateTo(buildConsultationEmrHref(sitting.consultationAppointmentId));
  };

  const complication = view.response?.complication ?? "not-recorded";
  const consentTakenOnRecord = view.preFlags.includes("Consent taken");

  return (
    <div className="space-y-4 p-4 sm:p-6">
      {/* ── Header ── */}
      <header className="relative overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="h-1 w-full" style={{ backgroundColor: color }} />
        <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {sitting.procedureCode ? (
                <span className="rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                  {sitting.procedureCode}
                </span>
              ) : null}
              {[sitting.procedureCategory, sitting.departmentName]
                .filter(Boolean)
                .map((label) => (
                  <span
                    key={label}
                    className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {label}
                  </span>
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-semibold text-foreground sm:text-2xl">
                {sitting.procedureName}
              </h1>
              <Badge
                variant="outline"
                className="border-0"
                style={{
                  color,
                  backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`,
                }}
              >
                {sitting.status}
              </Badge>
              {record ? (
                record.status === "locked" ? (
                  <Badge
                    variant="outline"
                    className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                  >
                    <Lock className="h-3 w-3" /> Record locked
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="gap-1 border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                  >
                    <PenLine className="h-3 w-3" /> Record draft
                  </Badge>
                )
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  Not documented
                </Badge>
              )}
              {sitting.packageName ? (
                <Badge variant="secondary" className="gap-1">
                  <Sparkles className="h-3 w-3" />
                  {sitting.packageName}
                  {sitting.packageItemIndex !== null
                    ? ` · sitting ${sitting.packageItemIndex + 1}`
                    : ""}
                </Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <MetaItem icon={CalendarDays}>
                {formatDate(sitting.scheduledDate)}
              </MetaItem>
              <MetaItem icon={Clock}>
                {formatTime(sitting.scheduledTime)}
              </MetaItem>
              {sitting.branchName ? (
                <MetaItem icon={MapPin}>{sitting.branchName}</MetaItem>
              ) : null}
              {sitting.roomLabel ? (
                <MetaItem icon={DoorOpen}>{sitting.roomLabel}</MetaItem>
              ) : null}
              {record && record.recordDate !== sitting.scheduledDate ? (
                <MetaItem icon={FileText}>
                  Recorded {formatDate(record.recordDate)}
                </MetaItem>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => openPatientDetail(patient.id, patient.fullName)}
            >
              <User className="h-3.5 w-3.5" /> Patient summary
            </Button>
            {canOpenConsultationRecord && sitting.consultationAppointmentId ? (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={openEmr}
              >
                <FileText className="h-3.5 w-3.5" /> EMR
              </Button>
            ) : null}
            {recordAction && record ? (
              <Button size="sm" className="gap-1.5" onClick={openRecord}>
                <NotebookPen className="h-3.5 w-3.5" /> {recordAction}
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      {/* ── At a glance ── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Duration"
          value={formatDurationMinutes(view.duration.minutes)}
          hint={
            view.duration.source
              ? durationSourceLabel(view.duration.source)
              : sitting.estimatedDurationMinutes
                ? `Estimated ${sitting.estimatedDurationMinutes} min`
                : "Not recorded"
          }
          tone={view.duration.minutes === null ? "muted" : "default"}
        />
        <StatTile
          label="Complications"
          value={
            complication === "yes"
              ? "Yes"
              : complication === "no"
                ? "None"
                : "Not recorded"
          }
          hint={
            !record
              ? "Procedure not documented"
              : complication === "yes"
                ? "Doctor review mandatory"
                : undefined
          }
          tone={
            complication === "yes"
              ? "alert"
              : complication === "no"
                ? "ok"
                : "muted"
          }
        />
        <StatTile
          label="Consent"
          value={sitting.consentStatus || "Not recorded"}
          hint={
            consentTakenOnRecord
              ? "Confirmed on pre-procedure checklist"
              : "As set on the booking"
          }
          tone={
            sitting.consentStatus === "Signed" ||
            sitting.consentStatus === "Waived"
              ? "ok"
              : "alert"
          }
        />
        <StatTile
          label="Sitting charge"
          value={formatCurrencyAmount(view.billing.total)}
          hint={
            invoice
              ? `${invoice.invoiceNumber} · ${invoice.status}`
              : "No invoice linked"
          }
        />
      </div>

      {/* ── People ── */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <div className="flex flex-col justify-center gap-1.5 rounded-xl border border-border bg-card px-4 py-3 sm:col-span-2">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
              {initials(patient.fullName)}
            </span>
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => openPatientDetail(patient.id, patient.fullName)}
                className="truncate text-left text-sm font-semibold text-foreground hover:text-primary hover:underline"
              >
                {patient.fullName}
              </button>
              <p className="truncate text-xs text-muted-foreground">
                {[
                  patient.patientNumber,
                  [
                    patient.age !== null ? `${patient.age} y` : null,
                    patient.gender,
                  ]
                    .filter(Boolean)
                    .join(" / "),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[3.25rem] text-xs">
            {patient.phone ? (
              <a
                href={`tel:${patient.phone}`}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary"
              >
                <Phone className="h-3 w-3" /> {patient.phone}
              </a>
            ) : null}
            {patient.allergies.length ? (
              <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                <AlertTriangle className="h-3 w-3" />
                Allergies: {patient.allergies.join(", ")}
              </span>
            ) : null}
          </div>
        </div>
        <PersonCard
          role="Treating doctor"
          name={view.treatingDoctor}
          icon={Stethoscope}
        />
        <PersonCard
          role="Performed by"
          name={view.performedBy}
          icon={UserCheck}
          note={
            !view.performedBy && sitting.bookedProviderName
              ? `Booked with ${sitting.bookedProviderName}`
              : null
          }
        />
        <PersonCard role="Assisted by" name={view.assistedBy} icon={Users} />
        <PersonCard
          role="Consulting doctor"
          name={sitting.consultingDoctorName}
          icon={Stethoscope}
        />
      </div>

      {/* ── Timeline ── */}
      <section className="rounded-xl border border-border bg-card px-4 py-4 shadow-sm">
        <ol className="grid gap-4 sm:grid-cols-4 sm:gap-0">
          {view.steps.map((step, index) => {
            const stepColor = statusColor(step.status);
            const time = formatDateTime(step.at);
            const last = index === view.steps.length - 1;
            return (
              <li key={step.status} className="relative flex gap-3 sm:block">
                {!last ? (
                  <span
                    aria-hidden
                    className="absolute left-[0.6875rem] top-6 h-[calc(100%-0.5rem)] w-px bg-border sm:left-6 sm:right-0 sm:top-[0.6875rem] sm:h-px sm:w-auto"
                    style={
                      step.reached && view.steps[index + 1]?.reached
                        ? { backgroundColor: stepColor }
                        : undefined
                    }
                  />
                ) : null}
                <span
                  className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 bg-card"
                  style={{
                    borderColor: step.reached ? stepColor : "var(--border)",
                    color: step.reached ? stepColor : "var(--muted-foreground)",
                  }}
                >
                  {step.reached ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Circle className="h-3 w-3" />
                  )}
                </span>
                <div className="sm:mt-2 sm:pr-4">
                  <p
                    className={cn(
                      "text-xs font-semibold uppercase tracking-wide",
                      step.reached
                        ? "text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {step.status === "Scheduled" ? "Booked" : step.status}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {time ?? (step.reached ? "Time not logged" : "—")}
                  </p>
                  {step.by ? (
                    <p className="text-[0.6875rem] text-muted-foreground">
                      by {step.by}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {!record ? (
        <section className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {notPerformed
                  ? `Sitting ${sitting.status.toLowerCase()} — not performed`
                  : "Procedure not documented yet"}
              </p>
              <p className="mt-0.5 max-w-xl text-sm text-muted-foreground">
                {notPerformed
                  ? "No procedure was performed on this sitting, so there is no procedure record. Only the booking facts are shown."
                  : "No procedure record is linked to this sitting, so the parameters, consumables, response and sign-offs are not available. Only the booking facts are shown."}
              </p>
            </div>
          </div>
          {recordAction ? (
            <Button className="gap-1.5" onClick={openRecord}>
              <NotebookPen className="h-4 w-4" /> {recordAction}
            </Button>
          ) : null}
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* ── Main column ── */}
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {record &&
          (view.diagnosis.length ||
            view.areas.length ||
            record.fitzpatrickType ||
            record.glogauType ||
            record.concernZones.length ||
            record.patientExpectation ||
            record.areaFindings ||
            record.treatmentsTried ||
            record.timelineDriver ||
            view.screeningPositive.length) ? (
            <SectionCard icon={<Stethoscope />} title="Clinical assessment">
              <div className="space-y-4">
                <DefinitionGrid
                  rows={[
                    ...(record.fitzpatrickType
                      ? [
                          {
                            label: "Fitzpatrick type",
                            value: `Type ${record.fitzpatrickType}`,
                          },
                        ]
                      : []),
                    ...(record.glogauType
                      ? [
                          {
                            label: "Glogau type",
                            value: `Type ${record.glogauType}`,
                          },
                        ]
                      : []),
                    ...(view.diagnosis.length
                      ? [
                          {
                            label: "Diagnosis / indication",
                            value: view.diagnosis.join(", "),
                            values: view.diagnosis,
                          },
                        ]
                      : []),
                    ...(view.areas.length
                      ? [
                          {
                            label: "Area treated",
                            value: view.areas.join(", "),
                            values: view.areas,
                          },
                        ]
                      : []),
                    ...(record.concernZones.length
                      ? [
                          {
                            label: "Concern zones",
                            value: record.concernZones.join(", "),
                            values: record.concernZones,
                          },
                        ]
                      : []),
                    ...(record.timelineDriver
                      ? [
                          {
                            label: "Timeline driver",
                            value: record.timelineDriver,
                          },
                        ]
                      : []),
                  ]}
                />
                {record.patientExpectation ? (
                  <blockquote className="border-l-2 border-primary/60 pl-3 text-sm italic text-foreground">
                    “{record.patientExpectation}”
                    <span className="mt-0.5 block text-[0.6875rem] not-italic text-muted-foreground">
                      Patient expectation
                    </span>
                  </blockquote>
                ) : null}
                {record.areaFindings ? (
                  <NoteBlock label="Findings" text={record.areaFindings} />
                ) : null}
                {record.treatmentsTried ? (
                  <NoteBlock
                    label="Treatments tried"
                    text={record.treatmentsTried}
                  />
                ) : null}
                {view.screeningPositive.length ? (
                  <div>
                    <SubHeading>Screening — answered yes</SubHeading>
                    <Pills values={view.screeningPositive} tone="alert" />
                  </div>
                ) : null}
              </div>
            </SectionCard>
          ) : null}

          {record && (view.general.length || view.parameters.length) ? (
            <SectionCard
              icon={<FlaskConical />}
              title="Procedure parameters"
              aside={
                <span className="text-[0.6875rem] text-muted-foreground">
                  {record.procedureCategory}
                </span>
              }
            >
              <div className="space-y-5">
                {view.general.length ? (
                  <DefinitionGrid rows={view.general} />
                ) : null}
                {view.parameters.map((group) => (
                  <div
                    key={group.title}
                    className="rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <SubHeading>{group.title}</SubHeading>
                    {/* A group of one question named like the group (e.g.
                        "Peel end point") prints its answer, not the label twice. */}
                    {group.rows.length === 1 &&
                    group.rows[0].label === group.title ? (
                      group.rows[0].values?.length ? (
                        <Pills values={group.rows[0].values} />
                      ) : (
                        <p className="text-sm text-foreground">
                          {group.rows[0].value}
                        </p>
                      )
                    ) : (
                      <DefinitionGrid rows={group.rows} />
                    )}
                  </div>
                ))}
              </div>
            </SectionCard>
          ) : null}

          {record &&
          (view.consumables.rows.length || record.equipmentUsed.length) ? (
            <SectionCard
              icon={<Wrench />}
              title="Consumables & equipment"
              aside={
                view.consumables.total !== null ? (
                  <span className="text-xs font-semibold text-foreground">
                    {formatCurrencyAmount(view.consumables.total)}
                  </span>
                ) : null
              }
            >
              <div className="space-y-4">
                {view.consumables.rows.length ? (
                  <div className="-mx-4 overflow-x-auto px-4">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                          <th className="py-2 pr-3 font-semibold">Item</th>
                          <th className="py-2 pr-3 text-right font-semibold">
                            Qty
                          </th>
                          <th className="py-2 pr-3 font-semibold">Batch</th>
                          <th className="py-2 pr-3 text-right font-semibold">
                            Unit cost
                          </th>
                          <th className="py-2 pr-3 text-right font-semibold">
                            Amount
                          </th>
                          <th className="py-2 font-semibold">
                            Opened / verified by
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {view.consumables.rows.map((row, index) => (
                          <tr
                            key={`${row.name}-${index}`}
                            className="border-b border-border/60 last:border-0"
                          >
                            <td className="py-2 pr-3 font-medium text-foreground">
                              {row.name}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {row.qty}
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">
                              {row.batchNo ?? "—"}
                              {row.expiry ? (
                                <span className="block text-[0.6875rem]">
                                  Exp {formatDate(row.expiry)}
                                </span>
                              ) : null}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">
                              {row.unitCost !== null
                                ? formatCurrencyAmount(row.unitCost)
                                : "—"}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {row.lineTotal !== null
                                ? formatCurrencyAmount(row.lineTotal)
                                : "—"}
                            </td>
                            <td className="py-2 text-xs text-muted-foreground">
                              {[row.openedBy, row.verifiedBy]
                                .map((name) => name ?? "—")
                                .join(" / ")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {view.consumables.total !== null ? (
                        <tfoot>
                          <tr className="border-t border-border">
                            <td
                              colSpan={4}
                              className="py-2 pr-3 text-right text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                            >
                              Consumables total
                            </td>
                            <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                              {formatCurrencyAmount(view.consumables.total)}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                ) : null}
                {record.equipmentUsed.length ? (
                  <div>
                    <SubHeading>Equipment used</SubHeading>
                    <Pills
                      values={record.equipmentUsed.map((item) => item.label)}
                    />
                  </div>
                ) : null}
              </div>
            </SectionCard>
          ) : null}

          {record ? (
            <SectionCard icon={<NotebookPen />} title="Notes & outcome">
              <div className="space-y-4">
                {view.preFlags.length ? (
                  <div>
                    <SubHeading>Pre-procedure checklist</SubHeading>
                    <Pills values={view.preFlags} tone="ok" />
                  </div>
                ) : null}
                {record.preNotes ? (
                  <NoteBlock
                    label="Pre-procedure notes"
                    text={record.preNotes}
                  />
                ) : null}
                <div>
                  <SubHeading>Immediate response</SubHeading>
                  {view.response?.observed.length ||
                  view.response?.absent.length ? (
                    <div className="space-y-2">
                      {view.response.observed.length ? (
                        <Pills values={view.response.observed} />
                      ) : null}
                      {view.response.absent.length ? (
                        <p className="text-xs text-muted-foreground">
                          Not seen: {view.response.absent.join(", ")}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm italic text-muted-foreground">
                      Response not recorded
                    </p>
                  )}
                </div>
                <div
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm",
                    complication === "yes"
                      ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
                      : complication === "no"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
                        : "border-border bg-muted/30 text-muted-foreground",
                  )}
                >
                  {complication === "yes" ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div>
                    <p className="font-semibold">
                      {complication === "yes"
                        ? "Complication / adverse event recorded"
                        : complication === "no"
                          ? "No complication"
                          : "Complications not recorded"}
                    </p>
                    {view.response?.details ? (
                      <p className="mt-0.5 whitespace-pre-wrap">
                        {view.response.details}
                      </p>
                    ) : null}
                  </div>
                </div>
                {view.postFlags.length ? (
                  <div>
                    <SubHeading>Post-procedure</SubHeading>
                    <Pills values={view.postFlags} tone="ok" />
                  </div>
                ) : null}
                {record.postNotes ? (
                  <NoteBlock
                    label="Post-procedure notes & instructions"
                    text={record.postNotes}
                  />
                ) : null}
              </div>
            </SectionCard>
          ) : null}

          {view.followUp ? (
            <SectionCard
              icon={<CalendarDays />}
              title="Next session & follow-up"
            >
              <DefinitionGrid
                rows={[
                  ...(view.followUp.nextSessionAfter
                    ? [
                        {
                          label: "Next session after",
                          value: view.followUp.nextSessionAfter,
                        },
                      ]
                    : []),
                  ...(view.followUp.followUpDate
                    ? [
                        {
                          label: "Follow-up date",
                          value: formatDate(view.followUp.followUpDate),
                        },
                      ]
                    : []),
                  ...(view.followUp.doctorReviewRequired
                    ? [
                        {
                          label: "Doctor review required",
                          value: view.followUp.doctorReviewRequired,
                        },
                      ]
                    : []),
                ]}
              />
              {view.followUp.plan ? (
                <div className="mt-4">
                  <NoteBlock label="Follow-up plan" text={view.followUp.plan} />
                </div>
              ) : null}
            </SectionCard>
          ) : null}

          {/* What older sittings carried on the booking itself, before the
              procedure record existed. Shown only when written. */}
          {sitting.specialInstructions ||
          sitting.procedureNotes ||
          sitting.postOpNotes ||
          sitting.complications ? (
            <SectionCard icon={<ClipboardList />} title="Booking notes">
              <div className="space-y-4">
                {sitting.specialInstructions ? (
                  <NoteBlock
                    label="Special instructions"
                    text={sitting.specialInstructions}
                  />
                ) : null}
                {sitting.procedureNotes ? (
                  <NoteBlock
                    label="Procedure notes"
                    text={sitting.procedureNotes}
                  />
                ) : null}
                {sitting.complications ? (
                  <NoteBlock
                    label="Complications (on booking)"
                    text={sitting.complications}
                  />
                ) : null}
                {sitting.postOpNotes ? (
                  <NoteBlock label="Post-op notes" text={sitting.postOpNotes} />
                ) : null}
              </div>
            </SectionCard>
          ) : null}
        </div>

        {/* ── Side column ── */}
        <div className="min-w-0 space-y-4">
          <SectionCard icon={<ShieldCheck />} title="Consent & safety">
            <dl className="space-y-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">Consent</dt>
                <dd className="text-right font-medium text-foreground">
                  {sitting.consentStatus || "Not recorded"}
                  <span className="block text-[0.6875rem] font-normal text-muted-foreground">
                    {consentTakenOnRecord
                      ? "Ticked on the record's checklist"
                      : record
                        ? "Not ticked on the record's checklist"
                        : "From the booking"}
                  </span>
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">Anaesthesia</dt>
                <dd className="text-right font-medium text-foreground">
                  {typeof record?.procedureDetails.anaesthesia === "string" &&
                  record.procedureDetails.anaesthesia
                    ? record.procedureDetails.anaesthesia
                    : sitting.anesthesiaType || "None"}
                  {sitting.anesthesiologist ? (
                    <span className="block text-[0.6875rem] font-normal text-muted-foreground">
                      {sitting.anesthesiologist}
                    </span>
                  ) : null}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">Allergies</dt>
                <dd
                  className={cn(
                    "text-right font-medium",
                    patient.allergies.length
                      ? "text-red-600 dark:text-red-400"
                      : "text-foreground",
                  )}
                >
                  {patient.allergies.length
                    ? patient.allergies.join(", ")
                    : "None on file"}
                </dd>
              </div>
            </dl>
          </SectionCard>

          <SectionCard
            icon={<Receipt />}
            title="Billing"
            aside={
              <span className="text-sm font-semibold text-foreground">
                {formatCurrencyAmount(view.billing.total)}
              </span>
            }
          >
            <ul className="space-y-2 text-sm">
              {view.billing.lines.map((line, index) => (
                <li
                  key={`${line.name}-${index}`}
                  className="flex items-start justify-between gap-3"
                >
                  <span className="text-foreground">
                    {line.name}
                    {line.quantity > 1 ? (
                      <span className="text-muted-foreground">
                        {" "}
                        × {line.quantity}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums text-foreground">
                    {formatCurrencyAmount(line.amount)}
                  </span>
                </li>
              ))}
              {view.consumables.total !== null ? (
                <li className="flex items-start justify-between gap-3 text-muted-foreground">
                  <span>Consumables used (cost)</span>
                  <span className="tabular-nums">
                    {formatCurrencyAmount(view.consumables.total)}
                  </span>
                </li>
              ) : null}
            </ul>
            {invoice ? (
              <div className="mt-4 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-foreground">
                    {invoice.invoiceNumber}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "capitalize",
                      invoice.status === "paid"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                        : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
                    )}
                  >
                    {invoice.status.replace(/_/g, " ")}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Visit bill {formatCurrencyAmount(invoice.total)} · paid{" "}
                  {formatCurrencyAmount(invoice.amountPaid)}
                  {invoice.amountDue > 0
                    ? ` · due ${formatCurrencyAmount(invoice.amountDue)}`
                    : ""}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                No invoice is linked to this sitting.
              </p>
            )}
          </SectionCard>

          {record ? (
            <SectionCard
              icon={<UserCheck />}
              title="Sign-offs"
              aside={
                record.lockedAt ? (
                  <span className="text-[0.6875rem] text-muted-foreground">
                    Locked {formatDateTime(record.lockedAt)}
                  </span>
                ) : null
              }
            >
              <ul className="space-y-3">
                {view.signOffs.map((row) => (
                  <li key={row.role} className="flex items-start gap-2.5">
                    {row.at ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0 text-sm">
                      <p className="font-medium text-foreground">{row.role}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.at
                          ? `${row.name ?? "Unknown user"} · ${formatDateTime(row.at)}`
                          : "Awaiting sign-off"}
                        {row.note ? ` · ${row.note}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </SectionCard>
          ) : null}

          {record?.amendments.length ? (
            <SectionCard icon={<History />} title="Amendments">
              <ol className="space-y-3">
                {record.amendments.map((amendment, index) => (
                  <li
                    key={`${amendment.at}-${index}`}
                    className="border-l-2 border-primary/40 pl-3 text-sm"
                  >
                    <p className="whitespace-pre-wrap text-foreground">
                      {amendment.summary}
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                      {personName(people, amendment.userId) ?? "Unknown user"} ·{" "}
                      {formatDateTime(amendment.at) ?? "—"}
                    </p>
                  </li>
                ))}
              </ol>
            </SectionCard>
          ) : null}

          {detail.otherRecordCount > 0 ? (
            <p className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
              <Timer className="h-3.5 w-3.5" />
              {detail.otherRecordCount} other record
              {detail.otherRecordCount === 1 ? " is" : "s are"} linked to this
              sitting; the {record?.status === "locked" ? "locked" : "latest"}{" "}
              one is shown.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
