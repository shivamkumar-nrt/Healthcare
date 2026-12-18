"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BedDouble,
  Play,
  Printer,
  Stethoscope,
  Activity,
  Pill,
  FlaskConical,
  CalendarClock,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Video,
  MapPin,
  Hash,
  Droplets,
  ArrowLeft,
  Ban,
  Heart,
  Thermometer,
  Wind,
  Weight,
  Ruler,
  Copy,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  FileText,
  Gauge,
  type LucideIcon,
} from "lucide-react";
import { useParams } from "next/navigation";
import { toast } from "sonner";

import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import type { ActionButton } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { useOpdConsultationRecord } from "@/components/tenant/features/consultations/consultation-records";
import { asLabFlag, LAB_FLAG_COLOR, LAB_FLAG_LETTER } from "@/components/tenant/features/lab/lab-flag";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  appointmentsService,
  type AppointmentDoctorNote,
  type AppointmentLinkedProcedure,
  type AppointmentPatientJourneyAiSummary,
  type AppointmentPatientSidebarHistory,
  type AppointmentPrescriptionDetail,
  type AppointmentStatusHistoryEvent,
  type ConsultationRecordExtras,
  type PrescriptionFulfilment,
} from "@/services/appointments.service";
import {
  getAppointmentGradings,
  type DiagnosisGrading,
} from "@/services/diagnosis-grading.service";
import { ipdAdmissionsService } from "@/services/ipd-admissions.service";
import { labService, type LabOrder } from "@/services/lab.service";
import {
  listPatientDocuments,
  type PatientDocument,
} from "@/services/patient-documents.service";
import {
  getAppointmentStatusMeta,
  mapApiStatusToUiStatus,
} from "@/components/tenant/features/schedule/appointment-status.helpers";
import { normalizeAssetUrl } from "@/lib/asset-url";
import { openInlinePdf } from "@/lib/document-pdf";

import {
  buildViewConsultationPatientSummary,
  buildViewConsultationTimeline,
  getActualConsultationWindow,
  getViewConsultationLabOrders,
  getViewConsultationNoteSections,
} from "./view-consultation.helpers";
import {
  buildRecordDiagnoses,
  buildRecordDispensing,
  buildRecordDocuments,
  buildRecordSymptoms,
  buildRecordVitals,
  formatRecordClock,
  formatRecordDate,
  formatRecordStamp,
  getBookingActor,
  getRecordVisitFlow,
  isGeneratedBookingReason,
  type RecordVitalReading,
} from "./consultation-record-view.helpers";
import { advisedProceduresFromDetail } from "./consultation-advised-procedures.helpers";
import { statusToneBadge } from "@/lib/status-tone";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { displayRef } from "@/lib/display-ref";

const FOLLOW_UP_FREQUENCY_LABELS: Record<string, string> = {
  daily: "day",
  weekly: "week",
  monthly: "month",
};

const VITAL_ICONS: Record<string, LucideIcon> = {
  bp: Heart,
  pulse: Activity,
  temp: Thermometer,
  spo2: Wind,
  respiratoryRate: Wind,
  weight: Weight,
  height: Ruler,
  bmi: Gauge,
  painScore: AlertTriangle,
};

/** The status as the OPD board names and colours it. */
function getStatusBadge(apiStatus: string) {
  const label = mapApiStatusToUiStatus(apiStatus);
  const meta = getAppointmentStatusMeta(label);
  const Icon =
    apiStatus === "completed"
      ? CheckCircle
      : apiStatus === "in_consultation"
        ? Activity
        : apiStatus === "cancelled"
          ? XCircle
          : apiStatus === "no_show"
            ? Ban
            : Clock;
  return (
    <Badge variant="outline" className={meta.badge}>
      <Icon className="w-3 h-3 mr-1" />
      {label}
    </Badge>
  );
}

function getModeBadge(mode: string) {
  return mode === "Video" ? (
    <Badge
      variant="outline"
      className="bg-purple-50 dark:bg-purple-900/10 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800"
    >
      <Video className="w-3 h-3 mr-1" />
      {mode}
    </Badge>
  ) : (
    <Badge
      variant="outline"
      className="bg-gray-50 dark:bg-zinc-900 text-gray-700 dark:text-zinc-300 border-gray-200 dark:border-zinc-700"
    >
      <MapPin className="w-3 h-3 mr-1" />
      {mode}
    </Badge>
  );
}

/**
 * Why the patient is here, from what the booking records (a follow-up booking,
 * a course, a procedure) rather than words found in the reason text.
 */
function getNatureBadge(nature: string) {
  const colors: Record<string, string> = {
    "New Consultation": statusToneBadge("brand"),
    "Follow-up":
      "bg-[var(--cal-nature-follow-up)]/10 text-[var(--cal-nature-follow-up-fg)] border-[var(--cal-nature-follow-up-line)]",
    Procedure: statusToneBadge("info"),
  };

  return (
    <Badge variant="outline" className={colors[nature] || ""}>
      {nature}
    </Badge>
  );
}

function formatClock(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date
    .toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
    .toUpperCase();
}

function formatMinutes(minutes: number) {
  if (minutes < 1) return "Under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function formatRupees(value: number) {
  return `₹${value.toLocaleString("en-IN")}`;
}

function normalizePaymentStatusLabel(value: string | null | undefined): string {
  switch ((value ?? "").trim().toLowerCase()) {
    case "paid":
      return "Paid";
    case "partial":
      return "Partial";
    case "pending":
      return "Pending";
    case "refunded_pending":
      return "Refund Pending";
    case "refunded":
      return "Refunded";
    case "cancelled":
      return "Cancelled";
    default:
      return value?.trim() || "Unknown";
  }
}

function getPaymentBadge(status: string) {
  const normalized = normalizePaymentStatusLabel(status);

  if (normalized === "Paid") {
    return (
      <Badge className="bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400">
        <CheckCircle className="w-3 h-3 mr-1" />
        {normalized}
      </Badge>
    );
  }

  return (
    <Badge className="bg-amber-100 dark:bg-amber-900/20 text-amber-800 dark:text-amber-400">
      <Clock className="w-3 h-3 mr-1" />
      {normalized}
    </Badge>
  );
}

/** A lab test's status coloured by where it stands, not always "pending". */
function getLabStatusBadge(status: string) {
  const value = status.toLowerCase();
  const tone =
    value.includes("complete") ||
    value.includes("deliver") ||
    value.includes("verified")
      ? "success"
      : value.includes("cancel") || value.includes("reject")
        ? "danger"
        : value.includes("process") || value.includes("collect")
          ? "info"
          : "warning";
  return (
    <Badge variant="outline" className={statusToneBadge(tone)}>
      {tone === "success" ? (
        <CheckCircle className="w-3 h-3 mr-1" />
      ) : (
        <Clock className="w-3 h-3 mr-1" />
      )}
      {status}
    </Badge>
  );
}

function Field({
  label,
  value,
  className = "",
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{label}</p>
      <p
        className="text-sm text-black dark:text-white"
        style={{ fontWeight: 500 }}
      >
        {value || "-"}
      </p>
    </div>
  );
}

/** A labelled block inside a section: the small grey label, then its content. */
function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">{label}</p>
      {children}
    </div>
  );
}

/** "Not recorded" where an absence is itself clinically meaningful. */
function NotRecorded({ children = "Not recorded" }: { children?: ReactNode }) {
  return <p className="text-sm text-gray-400 dark:text-zinc-500">{children}</p>;
}

function TextPanel({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "advice" | "follow-up" | "warning";
}) {
  const styles = {
    neutral:
      "bg-gray-50 dark:bg-zinc-900/50 border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300",
    advice:
      "bg-emerald-50/50 dark:bg-emerald-900/5 border-emerald-200/60 dark:border-emerald-800/30 text-emerald-800 dark:text-emerald-300",
    "follow-up":
      "bg-blue-50/50 dark:bg-blue-900/5 border-blue-200/60 dark:border-blue-800/30 text-blue-700 dark:text-blue-300",
    warning:
      "bg-amber-50/60 dark:bg-amber-900/5 border-amber-200/60 dark:border-amber-800/30 text-gray-900 dark:text-white",
  }[tone];
  return (
    <div className={`p-3 rounded-lg border ${styles}`}>
      <div className="text-sm leading-relaxed whitespace-pre-wrap">
        {children}
      </div>
    </div>
  );
}

function ChipList({
  items,
  className = "",
}: {
  items: string[];
  className?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => (
        <Badge
          key={item}
          variant="outline"
          className={`py-1 px-2.5 ${className}`}
        >
          {item}
        </Badge>
      ))}
    </div>
  );
}

/**
 * One collapsible section of the overview tab.
 *
 * Deliberately not the `SectionCard` the Start Consultation screen uses. That
 * one is a bordered card with an icon; this screen lays its sections out as a
 * description column beside a content column, and importing the other shape
 * here would redesign the page rather than make it collapsible. So this keeps
 * the exact grid, padding and divider the sections already had, and adds only
 * the disclosure control.
 *
 * Open by default, so the screen looks unchanged until someone chooses to
 * collapse something. The heading and its description stay visible when
 * collapsed — they are what tells you whether to open it again.
 */
function CollapsibleSection({
  id,
  title,
  description,
  isLast = false,
  defaultOpen = true,
  children,
}: {
  /** Anchor for the record's jump bar. */
  id?: string;
  title: string;
  description: ReactNode;
  isLast?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div
      id={id}
      data-record-section={id ? title : undefined}
      className={`scroll-mt-16 grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start${
        isLast ? "" : " border-b border-gray-100 dark:border-zinc-800/50"
      }`}
    >
      <div>
        <button
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen}
          aria-label={isOpen ? `Collapse ${title}` : `Expand ${title}`}
          className="mb-1 flex w-full items-center gap-1.5 text-left"
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-zinc-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-zinc-500" />
          )}
          <h3
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {title}
          </h3>
        </button>
        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
          {description}
        </p>
      </div>
      {isOpen ? <div className="min-w-0">{children}</div> : null}
    </div>
  );
}

/**
 * One procedure attached to this patient, in either of the two groups below.
 *
 * Extracted rather than repeated: the carried-forward list shows the same facts
 * as this consultation's own, and two copies of the markup would drift the first
 * time one of them gained a field.
 *
 * `carriedForward` only changes the treatment — an amber left bar, matching the
 * Procedure colour used on the calendar and in the appointment's service list —
 * because the distinction is where it came from, not what it is.
 */
function LinkedProcedureCard({
  item,
  carriedForward = false,
  onOpen,
}: {
  item: AppointmentLinkedProcedure;
  carriedForward?: boolean;
  onOpen: () => void;
}) {
  const scheduled = new Date(`${item.scheduledDate}T00:00:00`);
  const scheduledLabel = Number.isNaN(scheduled.getTime())
    ? item.scheduledDate
    : scheduled.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

  return (
    <div
      className={`p-3 rounded-lg border bg-gray-50 dark:bg-zinc-900/40 ${
        carriedForward
          ? "border-amber-200 border-l-[3px] border-l-amber-500 dark:border-amber-800/40"
          : "border-gray-200 dark:border-zinc-800"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {item.procedureName}
            </p>
            <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
              {item.status}
            </Badge>
            {item.consentStatus ? (
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1.5 py-0 text-gray-600 dark:text-zinc-400"
              >
                Consent: {item.consentStatus}
              </Badge>
            ) : null}
            {item.packageName ? (
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1.5 py-0 text-gray-600 dark:text-zinc-400"
              >
                {item.packageName}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
            {scheduledLabel} • {item.scheduledTime} • {item.doctorName} •{" "}
            {item.branchName}
            {item.roomLabel ? ` • ${item.roomLabel}` : ""}
          </p>
          {item.specialInstructions ? (
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 whitespace-pre-wrap">
              {item.specialInstructions}
            </p>
          ) : null}
        </div>
        {item.scheduledCaseId ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs gap-1.5 shrink-0"
            onClick={onOpen}
          >
            <ExternalLink className="w-3 h-3" />
            Open
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function VitalCard({ reading }: { reading: RecordVitalReading }) {
  const Icon = VITAL_ICONS[reading.key] ?? Activity;
  const alert = reading.status === "critical";
  const warn = reading.status === "warning";
  return (
    <div
      className={`flex items-center gap-3 p-3 rounded-lg border ${
        alert
          ? "border-red-200 dark:border-red-800/50 bg-red-50/50 dark:bg-red-900/5"
          : warn
            ? "border-amber-200 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-900/5"
            : "border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50"
      }`}
    >
      <div
        className={`w-9 h-9 rounded-lg flex items-center justify-center ${
          alert
            ? "bg-red-100 dark:bg-red-900/20"
            : warn
              ? "bg-amber-100 dark:bg-amber-900/20"
              : "bg-white dark:bg-zinc-800"
        }`}
      >
        <Icon
          className={`w-4 h-4 ${
            alert ? "text-red-500" : warn ? "text-amber-600" : "text-gray-500"
          }`}
        />
      </div>
      <div>
        <p
          className="text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
          style={{ fontWeight: 500 }}
        >
          {reading.label}
          {alert ? " · Abnormal" : warn ? " · Borderline" : ""}
        </p>
        <p
          className={`text-sm ${
            alert
              ? "text-red-600 dark:text-red-400"
              : warn
                ? "text-amber-700 dark:text-amber-400"
                : "text-gray-900 dark:text-white"
          }`}
          style={{ fontWeight: 600 }}
        >
          {reading.value}{" "}
          <span
            className="text-[0.625rem] text-gray-400 dark:text-zinc-500"
            style={{ fontWeight: 400 }}
          >
            {reading.unit}
          </span>
        </p>
      </div>
    </div>
  );
}

function LoadingEmptyState({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="py-16 text-center">
      <Icon className="w-12 h-12 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
      <p className="text-gray-400 dark:text-zinc-500">{title}</p>
      <p className="text-[0.6875rem] text-gray-300 dark:text-zinc-600 mt-1">
        {subtitle}
      </p>
    </div>
  );
}

const thClass =
  "text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider";

export function ViewConsultationPage() {
  const { id } = useParams();
  const consultationId = Array.isArray(id) ? (id[0] ?? "") : (id ?? "");
  // The patient's record opens over the consultation, not in place of it.
  const { openPatientDetail } = usePatientDetailModal();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  // Marking a lab report received is a lab permission (results or orders),
  // not one every role that can read this consultation holds.
  const { can } = useAuth();
  const canAcknowledgeLabReports = can("diagnostics.laboratory", [
    "results",
    "orders",
  ]);

  // The jump bar lists the sections the record actually shows. Read from the
  // page after every render, as sections come and go with the data loading;
  // the state only changes when that list does, so it settles.
  const recordRef = useRef<HTMLDivElement | null>(null);
  const [recordSections, setRecordSections] = useState<
    { id: string; title: string }[]
  >([]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  useEffect(() => {
    const found = Array.from(
      recordRef.current?.querySelectorAll<HTMLElement>("[data-record-section]") ??
        [],
    ).map((element) => ({
      id: element.id,
      title: element.dataset.recordSection ?? element.id,
    }));
    setRecordSections((current) =>
      current.map((s) => s.id).join("|") === found.map((s) => s.id).join("|")
        ? current
        : found,
    );
  });
  const [prescriptionDetail, setPrescriptionDetail] =
    useState<AppointmentPrescriptionDetail | null>(null);
  const [linkedProcedures, setLinkedProcedures] = useState<
    AppointmentLinkedProcedure[]
  >([]);
  // Still-open procedures from the patient's other visits, so a plan made at an
  // earlier consultation does not end when that consultation did.
  const [carriedForwardProcedures, setCarriedForwardProcedures] = useState<
    AppointmentLinkedProcedure[]
  >([]);
  const [patientSidebarHistory, setPatientSidebarHistory] =
    useState<AppointmentPatientSidebarHistory | null>(null);
  const [isSupplementaryLoading, setIsSupplementaryLoading] = useState(true);
  // Set while the admission draft is being created (BR-02.2), so the button
  // cannot be pressed twice into two half-filled forms.
  const [isStartingAdmission, setIsStartingAdmission] = useState(false);
  const [statusHistory, setStatusHistory] = useState<
    AppointmentStatusHistoryEvent[] | null
  >(null);
  const [labOrderRecords, setLabOrderRecords] = useState<LabOrder[]>([]);

  const [acknowledgingOrderId, setAcknowledgingOrderId] = useState<
    string | null
  >(null);
  /** The doctor marks a lab order's report received; the order is replaced
   *  with what the API returns, so the chip shows at once. */
  const handleAcknowledgeLabReport = async (orderId: string) => {
    setAcknowledgingOrderId(orderId);
    try {
      const updated = await labService.acknowledgeReport(orderId);
      setLabOrderRecords((current) =>
        current.map((order) => (order.id === updated.id ? updated : order)),
      );
      toast.success("Lab report marked received");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not mark the report received",
      );
    } finally {
      setAcknowledgingOrderId(null);
    }
  };
  const [record, setRecord] = useState<ConsultationRecordExtras | null>(null);
  const [gradings, setGradings] = useState<DiagnosisGrading[]>([]);
  const [fulfilment, setFulfilment] = useState<PrescriptionFulfilment | null>(
    null,
  );
  const [doctorNote, setDoctorNote] = useState<AppointmentDoctorNote | null>(
    null,
  );
  const [aiSummary, setAiSummary] =
    useState<AppointmentPatientJourneyAiSummary | null>(null);
  const [documents, setDocuments] = useState<PatientDocument[]>([]);

  const { consultation, isLoading } = useOpdConsultationRecord(consultationId);
  const patientId = consultation?.patientId ?? "";

  useEffect(() => {
    let isActive = true;

    async function loadSupplementaryData() {
      if (!consultationId) {
        if (isActive) {
          setPrescriptionDetail(null);
          setPatientSidebarHistory(null);
          setIsSupplementaryLoading(false);
        }
        return;
      }

      setIsSupplementaryLoading(true);

      // Each part is read on its own: one the user may not open (a 403) or
      // that fails leaves only its own section out.
      const [
        prescriptionResult,
        patientHistoryResult,
        proceduresResult,
        carriedForwardResult,
        historyResult,
        labOrdersResult,
        recordResult,
        gradingsResult,
        fulfilmentResult,
        doctorNoteResult,
        aiSummariesResult,
      ] = await Promise.allSettled([
        appointmentsService.getAppointmentPrescription(consultationId),
        appointmentsService.getConsultationPatientSidebarHistory(
          consultationId,
        ),
        appointmentsService.getAppointmentProcedures(consultationId),
        // Not loaded: sittings carried forward from other visits are not
        // this consultation's record (27-10-2026), and on an old visit the
        // list reflected today, later visits included.
        Promise.resolve([] as Awaited<
          ReturnType<typeof appointmentsService.getCarriedForwardProcedures>
        >),
        appointmentsService.getAppointmentStatusHistory(consultationId),
        labService.listOrders({ consultationId }),
        appointmentsService.getConsultationRecord(consultationId),
        getAppointmentGradings(consultationId),
        appointmentsService.getAppointmentPrescriptionFulfilment(
          consultationId,
        ),
        appointmentsService.getAppointmentDoctorNote(consultationId),
        appointmentsService.getPatientJourneyAiSummaries(
          consultationId,
          1,
          100,
        ),
      ]);

      if (!isActive) {
        return;
      }

      const value = <T,>(result: PromiseSettledResult<T>): T | null =>
        result.status === "fulfilled" ? result.value : null;

      setPrescriptionDetail(value(prescriptionResult));
      setPatientSidebarHistory(value(patientHistoryResult));
      setLinkedProcedures(value(proceduresResult) ?? []);
      setCarriedForwardProcedures(value(carriedForwardResult) ?? []);
      setStatusHistory(value(historyResult));
      setLabOrderRecords(value(labOrdersResult)?.data ?? []);
      setRecord(value(recordResult));
      setGradings(value(gradingsResult) ?? []);
      setFulfilment(value(fulfilmentResult));
      setDoctorNote(value(doctorNoteResult));
      setAiSummary(
        (value(aiSummariesResult)?.data ?? []).find(
          (item) =>
            item.appointmentId === consultationId &&
            (Boolean(item.summaryText?.trim()) ||
              item.sections.some((section) => section.values.length > 0)),
        ) ?? null,
      );
      setIsSupplementaryLoading(false);
    }

    void loadSupplementaryData();

    return () => {
      isActive = false;
    };
  }, [consultationId]);

  // The patient's documents, kept to the ones filed against this visit.
  useEffect(() => {
    let isActive = true;
    if (!patientId) {
      return undefined;
    }
    listPatientDocuments(patientId)
      .then((items) => {
        if (isActive) setDocuments(items);
      })
      .catch(() => {
        if (isActive) setDocuments([]);
      });
    return () => {
      isActive = false;
    };
  }, [patientId]);

  const noteSections = useMemo(
    () =>
      // Only the doctor's own notes. The booking's notes field is what the
      // desk wrote when booking, and is shown with the booking instead.
      getViewConsultationNoteSections({
        consultationNotes: "",
        additionalNotes: prescriptionDetail?.additionalNotes,
      }),
    [prescriptionDetail?.additionalNotes],
  );

  const savedDiagnosis = prescriptionDetail?.diagnosis;
  const bookingDiagnosis = consultation?.diagnosis;
  const diagnoses = useMemo(
    () =>
      buildRecordDiagnoses(
        savedDiagnosis?.length ? savedDiagnosis : (bookingDiagnosis ?? []),
        gradings,
      ),
    [bookingDiagnosis, gradings, savedDiagnosis],
  );
  const symptoms = useMemo(
    () => buildRecordSymptoms(noteSections.symptoms),
    [noteSections.symptoms],
  );
  const vitalsSource =
    prescriptionDetail?.context.vitalsSummary ??
    patientSidebarHistory?.currentAppointment?.vitals ??
    null;
  const vitalReadings = useMemo(
    () => buildRecordVitals(vitalsSource ?? consultation?.vitals ?? null),
    [consultation?.vitals, vitalsSource],
  );
  const advisedProcedures = useMemo(
    () => advisedProceduresFromDetail(prescriptionDetail),
    [prescriptionDetail],
  );
  const prescriptions = prescriptionDetail?.items ?? [];
  // The EMR's prescription table has no Route or Qty field, so those columns
  // appear only when some medicine actually carries one (a template or AI line).
  const showRouteColumn = prescriptions.some((item) =>
    Boolean(item.route?.trim()),
  );
  const showQtyColumn = prescriptions.some((item) =>
    Boolean(item.quantity?.trim()),
  );
  const labOrders = useMemo(
    () => getViewConsultationLabOrders(labOrderRecords),
    [labOrderRecords],
  );
  const dispensing = useMemo(
    () => buildRecordDispensing(fulfilment),
    [fulfilment],
  );
  const dispensedById = useMemo(
    () => new Map((fulfilment?.lines ?? []).map((line) => [line.id, line])),
    [fulfilment],
  );
  const visitDocuments = useMemo(
    () =>
      buildRecordDocuments({
        appointmentId: consultationId,
        documents,
        labOrders: labOrderRecords,
      }),
    [consultationId, documents, labOrderRecords],
  );
  const timeline = useMemo(
    () =>
      buildViewConsultationTimeline({
        history: statusHistory,
        prescriptionDetail,
        vitals:
          prescriptionDetail?.context.vitalsSummary ??
          patientSidebarHistory?.currentAppointment?.vitals ??
          consultation?.vitals ??
          null,
        labOrders: labOrderRecords,
        record,
      }),
    [
      consultation?.vitals,
      labOrderRecords,
      patientSidebarHistory,
      prescriptionDetail,
      record,
      statusHistory,
    ],
  );
  const actualWindow = useMemo(
    () => getActualConsultationWindow(statusHistory),
    [statusHistory],
  );
  const visitFlow = useMemo(
    () => getRecordVisitFlow(statusHistory),
    [statusHistory],
  );
  const bookingActor = useMemo(
    () => getBookingActor(statusHistory),
    [statusHistory],
  );

  const patientSummary = useMemo(() => {
    const sidebarPatient = patientSidebarHistory?.patient;
    const prescriptionPatient = prescriptionDetail?.patient;
    // Nothing from the patient's other visits: a consultation shows only its
    // own record (27-10-2026). The timeline held every other appointment,
    // later ones included, so an old visit listed later medicines as current.
    const mergedSummary = buildViewConsultationPatientSummary({
      sidebarPatient,
      prescriptionPatient,
      noteAllergies: noteSections.allergies,
      currentPrescriptionMedications: (prescriptionDetail?.items ?? []).map(
        (item) => [item.medication, item.dosage].filter(Boolean).join(" "),
      ),
    });

    return {
      allergies: mergedSummary.allergies,
      medicalHistory: mergedSummary.medicalHistory,
      currentMedications: mergedSummary.currentMedications,
      bloodGroup:
        sidebarPatient?.bloodGroup ?? prescriptionPatient?.bloodGroup ?? null,
      totalVisits: sidebarPatient?.totalVisits ?? 0,
      lastVisit: sidebarPatient?.lastVisit ?? null,
      nextBooking: sidebarPatient?.nextBooking ?? null,
    };
  }, [noteSections.allergies, patientSidebarHistory, prescriptionDetail]);

  // One medicines table, shown in the Treatment Plan and the Medications
  // tab alike (27-10-2026). Its first columns are the EMR prescription
  // table's, in its order and wording, so the record reads back what the
  // doctor entered; Route, Qty and Dispensed follow as extra detail.
  const renderMedicationsTable = () => (
    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-x-auto">
      <table className="w-full min-w-[720px]">
        <thead className="bg-gray-50 dark:bg-zinc-900/80">
          <tr className="border-b border-gray-200 dark:border-zinc-800">
            <th className={thClass} style={{ fontWeight: 500 }}>
              #
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Medicine
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Dose
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Frequency
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Timing
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Duration
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Start From
            </th>
            <th className={thClass} style={{ fontWeight: 500 }}>
              Instructions
            </th>
            {showRouteColumn ? (
              <th className={thClass} style={{ fontWeight: 500 }}>
                Route
              </th>
            ) : null}
            {showQtyColumn ? (
              <th className={thClass} style={{ fontWeight: 500 }}>
                Qty
              </th>
            ) : null}
            {fulfilment ? (
              <th
                className={thClass}
                style={{ fontWeight: 500 }}
              >
                Dispensed
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {prescriptions.map((item, index) => {
            const line = dispensedById.get(item.id);
            return (
              <tr
                key={item.id || `${item.medication}-${index}`}
                className="border-b border-gray-100 dark:border-zinc-800/50 last:border-0 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 align-top"
              >
                <td className="py-2.5 px-3 text-xs text-gray-400 dark:text-zinc-500">
                  {index + 1}
                </td>
                <td className="py-2.5 px-3">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 500 }}
                  >
                    {item.medication || "-"}
                  </p>
                  {item.type ? (
                    <Badge
                      variant="outline"
                      className="mt-1 text-[0.625rem] bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                    >
                      {item.type}
                    </Badge>
                  ) : null}
                </td>
                <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                  {item.dosage || "-"}
                </td>
                <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                  {item.frequency || "-"}
                </td>
                <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                  {item.timing || "-"}
                </td>
                <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                  {item.duration || "-"}
                </td>
                <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                  {item.startFrom || "-"}
                </td>
                <td className="py-2.5 px-3 text-xs text-gray-500 dark:text-zinc-500">
                  {item.instructions || item.rawText || "-"}
                </td>
                {showRouteColumn ? (
                  <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                    {item.route || "-"}
                  </td>
                ) : null}
                {showQtyColumn ? (
                  <td className="py-2.5 px-3 text-sm text-gray-700 dark:text-zinc-300">
                    {item.quantity || "-"}
                  </td>
                ) : null}
                {fulfilment ? (
                  <td className="py-2.5 px-3 text-xs text-gray-600 dark:text-zinc-400">
                    {line
                      ? `${line.dispensedQty} of ${line.prescribedQty}`
                      : "-"}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  if (isLoading) {
    return null;
  }

  if (!consultation) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <Stethoscope className="w-12 h-12 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
          <h2
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 600 }}
          >
            Consultation Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The consultation record you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => navigateTo("/opd/consultations")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Back to All Consultations
          </Button>
        </div>
      </div>
    );
  }

  const initials = consultation.patientName
    .split(" ")
    .map((name) => name[0])
    .join("")
    .slice(0, 2);
  const dateFormatted = new Date(consultation.date).toLocaleDateString(
    "en-IN",
    {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    },
  );
  const followUpDate =
    prescriptionDetail?.followUpDate ??
    patientSidebarHistory?.currentAppointment?.followUpDate ??
    null;
  // The bill as billing holds it. Until the record has loaded nothing is said;
  // once it has, no invoice means none was raised.
  const invoice = record?.invoice ?? null;
  const invoiceMethods = [
    ...new Set((invoice?.payments ?? []).map((payment) => payment.method)),
  ].filter(Boolean);
  const slotLabel = consultation.startTime
    ? `${consultation.startTime}${consultation.endTime ? ` - ${consultation.endTime}` : ""}`
    : null;
  const startedClock = formatClock(actualWindow.startedAt);
  const endedClock = formatClock(actualWindow.endedAt);
  const consultedLabel = startedClock
    ? endedClock
      ? `${startedClock} - ${endedClock}`
      : consultation.apiStatus === "in_consultation"
        ? `Since ${startedClock}`
        : startedClock
    : null;
  const consultedDuration =
    actualWindow.minutes !== null ? formatMinutes(actualWindow.minutes) : null;
  const ageGender = [
    consultation.patientGender !== "Unknown"
      ? consultation.patientGender
      : null,
    consultation.patientAge > 0 ? `${consultation.patientAge} years` : null,
  ]
    .filter(Boolean)
    .join(", ");

  const isCompleted = consultation.apiStatus === "completed";
  const isInProgress = consultation.apiStatus === "in_consultation";
  const hasStarted =
    Boolean(visitFlow.startedAt) || isCompleted || isInProgress;
  // A chief complaint is what the reason field holds now: written at booking
  // and replaced by the doctor's own wording when they edit it. The portal's
  // "<type> booking" placeholder is not a complaint.
  const chiefComplaint =
    consultation.chiefComplaint &&
    !isGeneratedBookingReason(consultation.chiefComplaint)
      ? consultation.chiefComplaint
      : null;
  const prescribedAt =
    record?.prescription?.prescribedAt ??
    prescriptionDetail?.context.prescribedAt ??
    null;
  const followUpCount = prescriptionDetail?.followUpCount ?? null;
  const followUpFrequency = prescriptionDetail?.followUpFrequency ?? null;
  // "1" and "Day" mean the follow-up is due after 1 day - not "1 visit,
  // every day" as it used to read (27-10-2026).
  const followUpUnit = followUpFrequency
    ? (FOLLOW_UP_FREQUENCY_LABELS[followUpFrequency] ?? followUpFrequency)
    : "";
  const followUpPlan =
    followUpCount && followUpFrequency
      ? `After ${followUpCount} ${followUpUnit}${followUpCount > 1 ? "s" : ""}`
      : null;
  const hasFollowUp = Boolean(
    followUpDate ||
    followUpPlan ||
    noteSections.followUpNotes ||
    record?.followUpAppointment ||
    (prescriptionDetail?.followUpTests?.length ?? 0) > 0 ||
    (prescriptionDetail?.followUpMonitoring?.length ?? 0) > 0,
  );
  const hasDiet = Boolean(
    (prescriptionDetail?.dietInclude?.length ?? 0) > 0 ||
    (prescriptionDetail?.dietAvoid?.length ?? 0) > 0 ||
    prescriptionDetail?.dietNotes?.trim(),
  );
  // Medicines and lab tests have their own sections now.
  const hasPlan = Boolean(
    advisedProcedures.length > 0 ||
    prescriptionDetail?.advice?.trim() ||
    prescriptionDetail?.generalInstructions?.trim() ||
    hasDiet ||
    (prescriptionDetail?.exercises?.length ?? 0) > 0 ||
    (prescriptionDetail?.precautions?.length ?? 0) > 0 ||
    (prescriptionDetail?.redFlags?.length ?? 0) > 0 ||
    hasFollowUp ||
    (record?.referrals.length ?? 0) > 0,
  );
  const doctorNoteItems = (doctorNote?.items ?? []).filter((item) =>
    item.trim(),
  );

  const headerActions: ActionButton[] = [];
  if (isInProgress) {
    headerActions.push({
      label: "Resume Consultation",
      icon: Play,
      onClick: () => navigateTo(`/opd/consultations/${consultationId}/start`),
      variant: "primary",
    });
  }
  if (isCompleted) {
    headerActions.push({
      label: "Print Summary",
      icon: Printer,
      onClick: () => navigateTo(`/opd/consultations/${consultationId}/summary`),
      variant: "primary",
    });
  }
  /*
   * Admit to IPD (BR-02.2). The consultation is where the decision to admit is
   * made, so this starts the admission here and hands the desk a form already
   * filled in from this visit. It does not admit anyone: the bed, the consent
   * and the attendant are still taken at the counter.
   */
  if ((isInProgress || isCompleted) && can("ipd.admission", "create")) {
    headerActions.push({
      label: "Admit to IPD",
      icon: BedDouble,
      onClick: () => void admitToIpd(),
      variant: "outline",
      disabled: isStartingAdmission,
    });
  }
  headerActions.push({
    label: "Copy Link",
    icon: Copy,
    onClick: () => {
      void navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied to clipboard");
    },
    variant: "outline",
  });

  const openVisit = (appointmentId: string) =>
    navigateTo(`/opd/consultations/${appointmentId}/view`);

  const admitToIpd = async () => {
    setIsStartingAdmission(true);
    try {
      const draft =
        await ipdAdmissionsService.startAdmissionFromAppointment(consultationId);
      navigateTo(`/ipd/admissions/new?draft=${draft.id}`);
    } catch (error) {
      // The server refuses a cancelled visit, another branch, or a patient who
      // is already on a ward, and says which; show that rather than a generic
      // failure the desk cannot act on.
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : "Could not start an admission from this consultation.",
      );
    } finally {
      setIsStartingAdmission(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Consultation Record"
        breadcrumbs={[
          { label: "OPD", onClick: () => navigateTo("/opd/dashboard") },
          {
            label: "Consultations",
            onClick: () => navigateTo("/opd/consultations"),
          },
          {
            label: "All Consultations",
            onClick: () => navigateTo("/opd/consultations"),
          },
          { label: consultation.displayId },
        ]}
        actions={headerActions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-start gap-4">
              <Avatar className="w-16 h-16 md:w-20 md:h-20 shrink-0">
                <AvatarFallback
                  className="text-white text-xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>

              <div className="flex-1 min-w-0">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-xl text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {consultation.patientName}
                  </h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    {getStatusBadge(consultation.apiStatus)}
                    {getNatureBadge(consultation.visitNature)}
                    {getModeBadge(consultation.mode)}
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {ageGender}
                  {patientSummary.bloodGroup ? (
                    <>
                      {" "}
                      · <Droplets className="w-3 h-3 inline" />{" "}
                      {patientSummary.bloodGroup}
                    </>
                  ) : null}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  <span className="inline-flex items-center gap-1">
                    <Hash className="w-3 h-3" />
                    {consultation.tokenNo}
                  </span>
                  <span className="mx-1.5 text-gray-300 dark:text-zinc-600">
                    ·
                  </span>
                  {consultation.patientCode}
                  <span className="mx-1.5 text-gray-300 dark:text-zinc-600">
                    ·
                  </span>
                  {consultation.doctorName}
                  <span className="mx-1.5 text-gray-300 dark:text-zinc-600">
                    ·
                  </span>
                  {consultation.department}
                </p>
              </div>

              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {dateFormatted.split(",")[0]?.trim()}
                  </div>
                  <div
                    className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 500 }}
                  >
                    {new Date(consultation.date).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                    })}
                  </div>
                </div>
                {consultedDuration ? (
                  <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {consultedDuration}
                    </div>
                    <div
                      className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                      style={{ fontWeight: 500 }}
                    >
                      Consulted
                    </div>
                  </div>
                ) : null}
                {invoice ? (
                  <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {formatRupees(invoice.total)}
                    </div>
                    <div
                      className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                      style={{ fontWeight: 500 }}
                    >
                      Invoice
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* The whole record on one page (27-10-2026), with a jump bar to
              each section that is on it. */}
          {recordSections.length > 1 ? (
            <nav
              aria-label="Record sections"
              className="sticky top-0 z-10 flex gap-1.5 overflow-x-auto border-b border-gray-200 bg-white/95 px-4 py-2 backdrop-blur md:px-6 dark:border-zinc-800 dark:bg-zinc-950/95"
            >
              {recordSections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  onClick={() =>
                    document
                      .getElementById(section.id)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  className="shrink-0 rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-600 transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] dark:border-zinc-700 dark:text-zinc-300"
                  style={{ fontWeight: 500 }}
                >
                  {section.title}
                </button>
              ))}
            </nav>
          ) : null}

          <div ref={recordRef}>
              {/* ── Booking ── */}
              <CollapsibleSection
                id="booking"
                title="Booking"
                description="How and when this visit was booked, and what was booked."
              >
                <div className="space-y-4">
                  <div className="grid md:grid-cols-3 gap-4">
                    <Field label="Visit Date" value={dateFormatted} />
                    <Field label="Booked Slot" value={slotLabel} />
                    <Field label="Visit Type" value={consultation.mode} />
                  </div>
                  {record || bookingActor.channel ? (
                    <div className="grid md:grid-cols-3 gap-4">
                      {record?.booking.bookedAt ? (
                        <Field
                          label="Booked On"
                          value={formatRecordStamp(record.booking.bookedAt)}
                        />
                      ) : null}
                      {bookingActor.channel ? (
                        <Field
                          label="Booked By"
                          value={
                            bookingActor.bookedBy
                              ? `${bookingActor.bookedBy} (${bookingActor.channel})`
                              : bookingActor.channel
                          }
                        />
                      ) : null}
                      {record?.booking.bookingReference ? (
                        <Field
                          label="Booking Reference"
                          value={record.booking.bookingReference}
                        />
                      ) : null}
                    </div>
                  ) : null}
                  {consultation.notes.trim() ? (
                    <Block label="Booking Notes">
                      <TextPanel>{consultation.notes}</TextPanel>
                    </Block>
                  ) : null}
                  {record?.booking.rescheduledFromAppointmentId ? (
                    <Block label="Rescheduled From">
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs gap-1.5"
                        onClick={() =>
                          openVisit(
                            record.booking.rescheduledFromAppointmentId ?? "",
                          )
                        }
                      >
                        <ExternalLink className="w-3 h-3" />
                        Earlier booking
                      </Button>
                    </Block>
                  ) : null}
                  {record && record.booking.services.length > 0 ? (
                    <Block label="Services Booked">
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        <table className="w-full">
                          <tbody>
                            {record.booking.services.map((line, index) => (
                              <tr
                                key={`${line.name}-${index}`}
                                className="border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                              >
                                <td className="py-2 px-3 text-sm text-gray-900 dark:text-white">
                                  {line.name}
                                  {line.quantity > 1
                                    ? ` × ${line.quantity}`
                                    : ""}
                                </td>
                                <td className="py-2 px-3 text-sm text-right text-gray-700 dark:text-zinc-300">
                                  {formatRupees(line.amount)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Block>
                  ) : consultation.services.length > 0 ? (
                    <Block label="Booked For">
                      <p className="text-sm text-gray-900 dark:text-white">
                        {consultation.services.join(", ")}
                      </p>
                    </Block>
                  ) : null}
                  {consultation.apiStatus === "cancelled" &&
                  consultation.cancellationReason ? (
                    <Block label="Cancellation Reason">
                      <p className="text-sm text-[var(--cal-status-cancelled-fg)]">
                        {consultation.cancellationReason}
                      </p>
                    </Block>
                  ) : null}
                </div>
              </CollapsibleSection>

              {/* ── Check-in and consultation ── */}
              <CollapsibleSection
                id="visit"
                title="Visit"
                description="Arrival, waiting time and the consultation itself, from the visit's change log."
              >
                <div className="space-y-4">
                  <div className="grid md:grid-cols-3 gap-4">
                    <Field label="Token No." value={consultation.tokenNo} />
                    <Field
                      label="Checked In"
                      value={
                        isSupplementaryLoading
                          ? "Loading..."
                          : visitFlow.checkedInAt
                            ? `${formatClock(visitFlow.checkedInAt)}${visitFlow.checkedInBy ? ` by ${visitFlow.checkedInBy}` : ""}`
                            : "Not recorded"
                      }
                    />
                    {visitFlow.waitMinutes !== null ? (
                      <Field
                        label="Waited"
                        value={formatMinutes(visitFlow.waitMinutes)}
                      />
                    ) : null}
                  </div>
                  <div className="grid md:grid-cols-3 gap-4">
                    <Field
                      label="Consultation"
                      value={
                        isSupplementaryLoading
                          ? "Loading..."
                          : consultedLabel
                            ? `${consultedLabel}${consultedDuration ? ` (${consultedDuration})` : ""}`
                            : "Not started"
                      }
                    />
                    <Field label="Doctor" value={consultation.doctorName} />
                    <Field label="Department" value={consultation.department} />
                  </div>
                  <div className="grid md:grid-cols-3 gap-4">
                    <Field label="Branch" value={consultation.branch} />
                    {visitFlow.completedAt ? (
                      <Field
                        label="Completed"
                        value={`${formatRecordStamp(visitFlow.completedAt)}${visitFlow.completedBy ? ` by ${visitFlow.completedBy}` : ""}`}
                      />
                    ) : null}
                  </div>
                  {record?.followUpOf ? (
                    <Block label="Follow-up Of">
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs gap-1.5"
                        onClick={() =>
                          openVisit(record.followUpOf?.appointmentId ?? "")
                        }
                      >
                        <ExternalLink className="w-3 h-3" />
                        Visit on{" "}
                        {formatRecordDate(record.followUpOf.appointmentDate)}
                        {record.followUpOf.doctorName
                          ? ` with ${record.followUpOf.doctorName}`
                          : ""}
                      </Button>
                    </Block>
                  ) : null}
                </div>
              </CollapsibleSection>

              {/* ── Clinical ── */}
              <CollapsibleSection
                id="findings"
                title="Clinical Findings"
                description="Complaint, symptoms, allergies, examination, diagnosis and notes, as the doctor recorded them."
              >
                <div className="space-y-4">
                  {chiefComplaint ? (
                    <Block label="Chief Complaint">
                      <TextPanel tone="warning">{chiefComplaint}</TextPanel>
                    </Block>
                  ) : null}

                  {symptoms.length > 0 ? (
                    <Block label={`Symptoms (${symptoms.length})`}>
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        <table className="w-full">
                          <thead className="bg-gray-50 dark:bg-zinc-900/80">
                            <tr className="border-b border-gray-200 dark:border-zinc-800">
                              <th
                                className={thClass}
                                style={{ fontWeight: 500 }}
                              >
                                Symptom
                              </th>
                              <th
                                className={thClass}
                                style={{ fontWeight: 500 }}
                              >
                                Location
                              </th>
                              <th
                                className={thClass}
                                style={{ fontWeight: 500 }}
                              >
                                Duration
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {symptoms.map((item, index) => (
                              <tr
                                key={`${item.name}-${index}`}
                                className="border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                              >
                                <td className="py-2 px-3 text-sm text-gray-900 dark:text-white">
                                  {item.name}
                                </td>
                                <td className="py-2 px-3 text-sm text-gray-700 dark:text-zinc-300">
                                  {item.location || "-"}
                                </td>
                                <td className="py-2 px-3 text-sm text-gray-700 dark:text-zinc-300">
                                  {item.duration || "-"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Block>
                  ) : null}

                  {hasStarted ? (
                    <Block label="Allergies (this visit)">
                      {noteSections.allergies.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {noteSections.allergies.map((item) => (
                            <Badge
                              key={item}
                              className="bg-red-100 dark:bg-red-900/20 text-red-700 dark:text-red-400"
                            >
                              <AlertTriangle className="w-3 h-3 mr-1" />
                              {item}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <NotRecorded />
                      )}
                    </Block>
                  ) : null}

                  {noteSections.examination ? (
                    <Block label="Examination">
                      <TextPanel>{noteSections.examination}</TextPanel>
                    </Block>
                  ) : null}

                  {diagnoses.length > 0 ? (
                    <Block label={`Diagnosis (${diagnoses.length})`}>
                      <div className="space-y-2">
                        {diagnoses.map((item, index) => (
                          <div
                            key={`${item.description}-${index}`}
                            className="p-3 rounded-lg border border-purple-200 dark:border-purple-800/50 bg-purple-50/50 dark:bg-purple-900/5"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <p
                                className="text-sm text-purple-800 dark:text-purple-300"
                                style={{ fontWeight: 600 }}
                              >
                                {item.description}
                              </p>
                              {item.code ? (
                                <Badge
                                  variant="outline"
                                  className="text-[0.625rem] px-1.5 py-0 font-mono"
                                >
                                  {item.code}
                                </Badge>
                              ) : null}
                              <Badge
                                variant="outline"
                                className={`text-[0.625rem] px-1.5 py-0 ${
                                  item.role === "Primary"
                                    ? statusToneBadge("brand")
                                    : ""
                                }`}
                              >
                                {item.role}
                              </Badge>
                              {item.grading?.severeByDefinition ? (
                                <Badge
                                  variant="outline"
                                  className={`text-[0.625rem] px-1.5 py-0 ${statusToneBadge("danger")}`}
                                >
                                  Severe by definition
                                </Badge>
                              ) : null}
                            </div>
                            {item.grading?.text ? (
                              <p className="text-xs text-gray-700 dark:text-zinc-300 mt-1.5">
                                <span className="text-gray-500 dark:text-zinc-500">
                                  Grading:{" "}
                                </span>
                                {item.grading.text}
                              </p>
                            ) : null}
                            {item.grading &&
                            item.grading.findings.length > 0 ? (
                              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-1">
                                Scores: {item.grading.findings.join(" · ")}
                              </p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </Block>
                  ) : isCompleted ? (
                    <Block label="Diagnosis">
                      <NotRecorded />
                    </Block>
                  ) : null}

                  {noteSections.clinicalNotes ? (
                    <Block label="Clinical Notes">
                      <TextPanel>{noteSections.clinicalNotes}</TextPanel>
                    </Block>
                  ) : null}

                  {!chiefComplaint &&
                  symptoms.length === 0 &&
                  !hasStarted &&
                  diagnoses.length === 0 &&
                  !noteSections.clinicalNotes &&
                  !noteSections.examination ? (
                    <NotRecorded>
                      Nothing recorded yet — the consultation has not started.
                    </NotRecorded>
                  ) : null}
                </div>
              </CollapsibleSection>

              <CollapsibleSection
                id="vitals"
                title="Vitals"
                description="Vital signs recorded for this visit, with readings outside the normal range flagged."
              >
                <div className="space-y-3">
                  {vitalReadings.length > 0 ? (
                    <>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        {vitalReadings.map((reading) => (
                          <VitalCard key={reading.key} reading={reading} />
                        ))}
                      </div>
                      {vitalsSource?.recordedAt ||
                      consultation.vitals?.recordedAt ? (
                        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                          Recorded{" "}
                          {formatRecordStamp(
                            vitalsSource?.recordedAt ??
                              consultation.vitals?.recordedAt,
                          )}
                          {(vitalsSource?.recordedBy ??
                          consultation.vitals?.recordedBy)
                            ? ` by ${vitalsSource?.recordedBy ?? consultation.vitals?.recordedBy}`
                            : ""}
                        </p>
                      ) : null}
                      {(vitalsSource?.notes ?? consultation.vitals?.notes) ? (
                        <TextPanel>
                          {vitalsSource?.notes ?? consultation.vitals?.notes}
                        </TextPanel>
                      ) : null}
                    </>
                  ) : (
                    <div className="py-8 text-center border border-dashed border-gray-200 dark:border-zinc-800 rounded-lg">
                      <Activity className="w-8 h-8 text-gray-200 dark:text-zinc-700 mx-auto mb-2" />
                      <p className="text-xs text-gray-400 dark:text-zinc-500">
                        {isCompleted
                          ? "Not recorded for this consultation"
                          : "No vitals recorded yet"}
                      </p>
                    </div>
                  )}
                </div>
              </CollapsibleSection>

              {/* ── Prescription ── */}
              <CollapsibleSection
                id="prescription"
                title="Prescription"
                description="The medicines prescribed on this visit, how to take them, and the general instructions."
              >
                <div>
                {isSupplementaryLoading ? (
                  <LoadingEmptyState
                    icon={Pill}
                    title="Loading prescriptions..."
                    subtitle="Fetching medication details for this consultation."
                  />
                ) : prescriptions.length > 0 ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {prescriptions.length} Medication
                          {prescriptions.length > 1 ? "s" : ""} Prescribed
                        </p>
                        {prescribedAt ||
                        record?.prescription?.prescribedByName ? (
                          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                            {[
                              record?.prescription?.prescribedByName
                                ? `By ${record.prescription.prescribedByName}`
                                : null,
                              formatRecordStamp(prescribedAt),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs border-gray-200 dark:border-zinc-700 gap-1.5"
                          onClick={() =>
                            openInlinePdf(
                              appointmentsService.getAppointmentPrescriptionPdfUrl(
                                consultationId,
                              ),
                            )
                          }
                        >
                          <Printer className="w-3 h-3" />
                          Print Rx
                        </Button>
                      </div>
                    </div>

                    {renderMedicationsTable()}

                    {/* Qualifies the whole table above it, so it reads directly
                        under it — the same place it prints on the patient's
                        copy. Absent on older records, which simply do not
                        render it. */}
                    {prescriptionDetail?.generalInstructions?.trim() ? (
                      <Block label="General Instructions">
                        <TextPanel>
                          {prescriptionDetail.generalInstructions}
                        </TextPanel>
                      </Block>
                    ) : null}
                  </div>
                ) : (
                  <LoadingEmptyState
                    icon={Pill}
                    title="No prescriptions for this consultation"
                    subtitle="Medications will appear here once prescribed by the doctor."
                  />
                )}
                </div>
              </CollapsibleSection>

              {/* ── Lab tests ── */}
              <CollapsibleSection
                id="lab-tests"
                title="Lab Tests & Results"
                description="Tests ordered on this visit, every result with its range and flag, and the lab's instructions and observations."
              >
                <div>
                {isSupplementaryLoading ? (
                  <LoadingEmptyState
                    icon={FlaskConical}
                    title="Loading lab orders..."
                    subtitle="Fetching diagnostic tests linked to this consultation."
                  />
                ) : labOrders.length > 0 ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {labOrders.length} Test{labOrders.length > 1 ? "s" : ""}{" "}
                        Ordered
                      </p>
                    </div>

                    <div className="space-y-3">
                      {labOrders.map((item) => (
                        <div
                          key={item.id}
                          className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-amber-100 dark:bg-amber-900/20">
                                <FlaskConical className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                              </div>
                              <div>
                                <p
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 500 }}
                                >
                                  {item.testName}
                                </p>
                                <div className="flex items-center gap-2 mt-1 flex-wrap">
                                  <Badge
                                    variant="outline"
                                    className="text-[0.625rem] bg-gray-50 dark:bg-zinc-900 text-gray-600 dark:text-zinc-400 border-gray-200 dark:border-zinc-700"
                                  >
                                    {item.priority}
                                  </Badge>
                                  {item.orderedAt ? (
                                    <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                                      Ordered{" "}
                                      {formatRecordStamp(item.orderedAt)}
                                    </span>
                                  ) : null}
                                  {item.specimen ? (
                                    <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                                      · Sample {item.specimen}
                                    </span>
                                  ) : null}
                                  {item.lab ? (
                                    <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                                      · Collected by {item.lab}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                            {getLabStatusBadge(item.status)}
                          </div>
                          {item.results.length > 0 ? (
                            <div className="mt-3 pt-3 border-t border-gray-100 dark:border-zinc-800/50">
                              <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">
                                Results
                              </p>
                              <div className="overflow-x-auto rounded-md border border-gray-100 dark:border-zinc-800">
                                <table className="w-full min-w-[420px]">
                                  <thead className="bg-gray-50 dark:bg-zinc-900/80">
                                    <tr>
                                      {["Parameter", "Value", "Unit", "Ref Range", "Flag"].map((heading) => (
                                        <th
                                          key={heading}
                                          className="px-3 py-1.5 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
                                          style={{ fontWeight: 600 }}
                                        >
                                          {heading}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {item.results.map((result, index) => {
                                      const flag = asLabFlag(result.flag);
                                      const color = LAB_FLAG_COLOR[flag];
                                      const abnormal = flag !== "Normal";
                                      return (
                                        <tr
                                          key={`${result.paramName}-${index}`}
                                          className="border-t border-gray-100 dark:border-zinc-800"
                                        >
                                          <td className="px-3 py-1.5 text-sm text-gray-700 dark:text-zinc-300">
                                            {result.paramName}
                                          </td>
                                          <td
                                            className="px-3 py-1.5 text-sm"
                                            style={{ fontWeight: 600, color: abnormal ? color : undefined }}
                                          >
                                            {result.value}
                                          </td>
                                          <td className="px-3 py-1.5 text-xs text-gray-500 dark:text-zinc-400">
                                            {result.unit || "-"}
                                          </td>
                                          <td className="px-3 py-1.5 text-xs text-gray-500 dark:text-zinc-400">
                                            {result.refRange || "-"}
                                          </td>
                                          <td className="px-3 py-1.5">
                                            {result.refRange ? (
                                              <span
                                                className="inline-flex rounded px-1.5 py-0.5 text-[0.625rem]"
                                                style={{
                                                  fontWeight: 700,
                                                  color,
                                                  backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                                                }}
                                              >
                                                {LAB_FLAG_LETTER[flag]}
                                              </span>
                                            ) : (
                                              <span className="text-xs text-gray-400">-</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ) : null}
                          {item.reportUrl ? (
                            <div className="mt-3">
                              <a
                                href={normalizeAssetUrl(item.reportUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline"
                              >
                                <FileText className="w-3 h-3" />
                                {item.reportName || "View report"}
                              </a>
                            </div>
                          ) : null}
                          {/* The doctor's side of the hand-off: once the lab
                              has a report, the doctor marks it received. The
                              lab's own status is left as it is. */}
                          {item.reportAcknowledgedAt ? (
                            <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                              <FileText className="w-3 h-3" />
                              Report received ·{" "}
                              {new Date(item.reportAcknowledgedAt).toLocaleString(
                                "en-IN",
                                {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                              {item.reportAcknowledgedByName
                                ? ` by ${item.reportAcknowledgedByName}`
                                : ""}
                            </p>
                          ) : item.canAcknowledge &&
                            canAcknowledgeLabReports ? (
                            <div className="mt-3">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={acknowledgingOrderId === item.orderId}
                                onClick={() =>
                                  void handleAcknowledgeLabReport(item.orderId)
                                }
                              >
                                {acknowledgingOrderId === item.orderId
                                  ? "Marking…"
                                  : "Mark report received"}
                              </Button>
                            </div>
                          ) : null}

                        </div>
                      ))}
                    </div>
                    {labOrderRecords
                      .filter(
                        (order) =>
                          order.notes?.trim() || order.labObservations?.trim(),
                      )
                      .map((order) => (
                        <div
                          key={`notes-${order.id}`}
                          className="space-y-2 rounded-lg border border-gray-200 bg-gray-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/30"
                        >
                          <p
                            className="text-xs text-gray-700 dark:text-zinc-300"
                            style={{ fontWeight: 600 }}
                          >
                            {displayRef(order.id)}
                          </p>
                          {order.notes?.trim() ? (
                            <Block label="Lab Instructions">
                              <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-zinc-300">
                                {order.notes}
                              </p>
                            </Block>
                          ) : null}
                          {order.labObservations?.trim() ? (
                            <Block label="Lab Observations">
                              <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-zinc-300">
                                {order.labObservations}
                              </p>
                            </Block>
                          ) : null}
                        </div>
                      ))}
                  </div>
                ) : (
                  <LoadingEmptyState
                    icon={FlaskConical}
                    title="No lab orders for this consultation"
                    subtitle="Lab tests will appear here once ordered by the doctor."
                  />
                )}
                </div>
              </CollapsibleSection>

              {/* ── Plan ── */}
              {hasPlan ? (
                <CollapsibleSection
                  id="plan"
                  title="Treatment Plan"
                  description="Advised procedures, advice, follow-up and referrals from this consultation."
                >
                  <div className="space-y-4">

                    {(prescriptionDetail?.followUpTests?.length ?? 0) > 0 ? (
                      <Block label="Investigations">
                        {(prescriptionDetail?.followUpTests?.length ?? 0) >
                        0 ? (
                          <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1.5">
                            Tests before follow-up:{" "}
                            {prescriptionDetail?.followUpTests.join(", ")}
                          </p>
                        ) : null}
                      </Block>
                    ) : null}

                    {advisedProcedures.length > 0 ? (
                      <Block label="Advised Procedures">
                        <div className="space-y-2">
                          {advisedProcedures.map((item, index) => (
                            <div
                              key={`${item.name}-${index}`}
                              className="p-3 rounded-lg border border-amber-200 dark:border-amber-800/40 bg-amber-50/40 dark:bg-amber-900/5"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <p
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 600 }}
                                >
                                  {item.name}
                                </p>
                                {item.date ? (
                                  <Badge
                                    variant="outline"
                                    className="text-[0.625rem] px-1.5 py-0"
                                  >
                                    <CalendarClock className="w-3 h-3 mr-1" />
                                    {formatRecordDate(item.date)}
                                  </Badge>
                                ) : null}
                              </div>
                              {item.instruction.trim() ? (
                                <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1 whitespace-pre-wrap">
                                  {item.instruction}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </Block>
                    ) : null}

                    {/* Advice reads from its own column. Nothing falls back to
                        the notes blob here, unlike the PDF: on screen an empty
                        advice field simply does not render. */}
                    {prescriptionDetail?.advice?.trim() ? (
                      <Block label="Advice">
                        <TextPanel tone="advice">
                          {prescriptionDetail.advice}
                        </TextPanel>
                      </Block>
                    ) : null}

                    {hasDiet ? (
                      <Block label="Diet">
                        <div className="space-y-1.5 text-sm text-gray-700 dark:text-zinc-300">
                          {(prescriptionDetail?.dietInclude?.length ?? 0) >
                          0 ? (
                            <p>
                              <span className="text-gray-500 dark:text-zinc-500">
                                Include:{" "}
                              </span>
                              {prescriptionDetail?.dietInclude.join(", ")}
                            </p>
                          ) : null}
                          {(prescriptionDetail?.dietAvoid?.length ?? 0) > 0 ? (
                            <p>
                              <span className="text-gray-500 dark:text-zinc-500">
                                Avoid:{" "}
                              </span>
                              {prescriptionDetail?.dietAvoid.join(", ")}
                            </p>
                          ) : null}
                          {prescriptionDetail?.dietNotes?.trim() ? (
                            <p className="whitespace-pre-wrap">
                              {prescriptionDetail.dietNotes}
                            </p>
                          ) : null}
                        </div>
                      </Block>
                    ) : null}

                    {(prescriptionDetail?.exercises?.length ?? 0) > 0 ? (
                      <Block label="Exercises">
                        <ul className="space-y-1">
                          {prescriptionDetail?.exercises.map((item, index) => (
                            <li
                              key={`${item.activity}-${index}`}
                              className="text-sm text-gray-700 dark:text-zinc-300"
                            >
                              {item.activity}
                              {item.detail ? ` — ${item.detail}` : ""}
                            </li>
                          ))}
                        </ul>
                      </Block>
                    ) : null}

                    {(prescriptionDetail?.precautions?.length ?? 0) > 0 ? (
                      <Block label="Precautions">
                        <ChipList
                          items={prescriptionDetail?.precautions ?? []}
                        />
                      </Block>
                    ) : null}

                    {(prescriptionDetail?.redFlags?.length ?? 0) > 0 ? (
                      <Block label="Return Immediately If">
                        <ChipList
                          items={prescriptionDetail?.redFlags ?? []}
                          className={statusToneBadge("danger")}
                        />
                      </Block>
                    ) : null}

                    {hasFollowUp ? (
                      <Block label="Follow-up">
                        <div className="space-y-2">
                          {followUpDate || followUpPlan ? (
                            <div className="inline-flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800/40">
                              <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                              <span
                                className="text-sm text-blue-700 dark:text-blue-300"
                                style={{ fontWeight: 500 }}
                              >
                                {[
                                  followUpPlan,
                                  formatRecordDate(followUpDate),
                                  formatRecordClock(
                                    prescriptionDetail?.followUpTime,
                                  ),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </div>
                          ) : null}
                          {record?.followUpAppointment ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs text-gray-600 dark:text-zinc-400">
                                Booked:{" "}
                                {formatRecordDate(
                                  record.followUpAppointment.appointmentDate,
                                )}
                                {", "}
                                {formatRecordClock(
                                  record.followUpAppointment.startTime,
                                )}
                                {record.followUpAppointment.doctorName
                                  ? ` with ${record.followUpAppointment.doctorName}`
                                  : ""}
                              </span>
                              {getStatusBadge(
                                record.followUpAppointment.status,
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-xs gap-1.5 h-7"
                                // The follow-up has not happened yet: it opens
                                // on the appointment calendar, on its day, not
                                // as a consultation record (27-10-2026).
                                onClick={() =>
                                  navigateTo(
                                    `/opd/appointments?date=${encodeURIComponent(
                                      (record.followUpAppointment?.appointmentDate ?? "").slice(0, 10),
                                    )}`,
                                  )
                                }
                              >
                                <ExternalLink className="w-3 h-3" />
                                Open in calendar
                              </Button>
                            </div>
                          ) : followUpDate ? (
                            <p className="text-xs text-gray-500 dark:text-zinc-500">
                              No follow-up visit booked yet.
                            </p>
                          ) : null}
                          {(prescriptionDetail?.followUpMonitoring?.length ??
                            0) > 0 ? (
                            <p className="text-xs text-gray-600 dark:text-zinc-400">
                              Monitor:{" "}
                              {prescriptionDetail?.followUpMonitoring.join(
                                ", ",
                              )}
                            </p>
                          ) : null}
                          {noteSections.followUpNotes ? (
                            <TextPanel tone="follow-up">
                              {noteSections.followUpNotes}
                            </TextPanel>
                          ) : null}
                        </div>
                      </Block>
                    ) : null}

                    {record && record.referrals.length > 0 ? (
                      <Block label={`Referrals (${record.referrals.length})`}>
                        <div className="space-y-2">
                          {record.referrals.map((referral) => (
                            <div
                              key={referral.id}
                              className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/40"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <p
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 600 }}
                                >
                                  {[
                                    referral.targetDoctorName,
                                    referral.targetDepartmentName,
                                    referral.targetHospitalName,
                                  ]
                                    .filter(Boolean)
                                    .join(", ") || referral.referralNumber}
                                </p>
                                <Badge
                                  variant="outline"
                                  className="text-[0.625rem] px-1.5 py-0 capitalize"
                                >
                                  {referral.referralType}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[0.625rem] px-1.5 py-0 capitalize ${
                                    referral.urgency.toLowerCase() === "routine"
                                      ? ""
                                      : statusToneBadge("danger")
                                  }`}
                                >
                                  {referral.urgency}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className="text-[0.625rem] px-1.5 py-0 capitalize"
                                >
                                  {referral.status.replace(/_/g, " ")}
                                </Badge>
                              </div>
                              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                                {referral.referralNumber} ·{" "}
                                {formatRecordDate(referral.referralDate)}
                                {referral.createdByName
                                  ? ` · by ${referral.createdByName}`
                                  : ""}
                                {referral.targetAppointmentDate
                                  ? ` · appointment ${formatRecordDate(referral.targetAppointmentDate)}`
                                  : ""}
                              </p>
                              {referral.reason ? (
                                <p className="text-xs text-gray-700 dark:text-zinc-300 mt-1">
                                  {referral.reason}
                                </p>
                              ) : null}
                              {referral.notes ? (
                                <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 whitespace-pre-wrap">
                                  {referral.notes}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </Block>
                    ) : null}
                  </div>
                </CollapsibleSection>
              ) : null}

              {linkedProcedures.length > 0 ||
              carriedForwardProcedures.length > 0 ? (
                <CollapsibleSection
                  id="procedures"
                  title="Linked Procedures"
                  description="Procedures scheduled from this consultation, plus anything still open from earlier visits."
                >
                  <div className="space-y-4">
                    {linkedProcedures.length > 0 ? (
                      <div className="space-y-3">
                        {linkedProcedures.map((item, index) => (
                          <LinkedProcedureCard
                            key={item.scheduledCaseId ?? `linked-${index}`}
                            item={item}
                            onOpen={() =>
                              navigateTo(
                                `/procedures/scheduled/${item.scheduledCaseId}`,
                              )
                            }
                          />
                        ))}
                      </div>
                    ) : null}

                    {/* Open work from other visits. Shown under its own
                        heading rather than mixed in, because "planned here"
                        and "still owed from last time" are different things
                        to a clinician reading this mid-consultation. */}
                    {carriedForwardProcedures.length > 0 ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                            aria-hidden="true"
                          />
                          <p
                            className="text-xs text-gray-600 dark:text-zinc-400"
                            style={{ fontWeight: 600 }}
                          >
                            Carried forward from earlier visits (
                            {carriedForwardProcedures.length})
                          </p>
                        </div>
                        <div className="space-y-3">
                          {carriedForwardProcedures.map((item, index) => (
                            <LinkedProcedureCard
                              key={item.scheduledCaseId ?? `carried-${index}`}
                              item={item}
                              carriedForward
                              onOpen={() =>
                                navigateTo(
                                  `/procedures/scheduled/${item.scheduledCaseId}`,
                                )
                              }
                            />
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </CollapsibleSection>
              ) : null}

              {visitDocuments.length > 0 ? (
                <CollapsibleSection
                  id="documents"
                  title="Documents & Images"
                  description="Files filed against this visit, including lab reports uploaded to its orders."
                >
                  <div className="grid sm:grid-cols-2 gap-3">
                    {visitDocuments.map((item) => (
                      <a
                        key={item.id}
                        href={
                          item.source === "lab-report"
                            ? normalizeAssetUrl(item.url)
                            : item.url
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/40 hover:bg-gray-100 dark:hover:bg-zinc-900"
                      >
                        <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-white dark:bg-zinc-800 shrink-0">
                          <FileText className="w-4 h-4 text-gray-500" />
                        </div>
                        <div className="min-w-0">
                          <p
                            className="text-sm text-gray-900 dark:text-white truncate"
                            style={{ fontWeight: 500 }}
                          >
                            {item.title}
                          </p>
                          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 capitalize">
                            {item.kind.replace(/_/g, " ")}
                            {item.createdAt
                              ? ` · ${formatRecordStamp(item.createdAt)}`
                              : ""}
                          </p>
                        </div>
                      </a>
                    ))}
                  </div>
                </CollapsibleSection>
              ) : null}

              {aiSummary ? (
                <CollapsibleSection
                  id="ai-summary"
                  title="AI Summary"
                  description="What the AI scribe produced for this consultation, as stored with it."
                >
                  <div className="space-y-3">
                    {aiSummary.summaryText?.trim() ? (
                      <TextPanel>{aiSummary.summaryText}</TextPanel>
                    ) : null}
                    {aiSummary.sections
                      .filter((section) => section.values.length > 0)
                      .map((section) => (
                        <Block key={section.label} label={section.label}>
                          <ul className="space-y-1">
                            {section.values.map((item, index) => (
                              <li
                                key={`${section.label}-${index}`}
                                className="text-sm text-gray-700 dark:text-zinc-300"
                              >
                                {item}
                              </li>
                            ))}
                          </ul>
                        </Block>
                      ))}
                  </div>
                </CollapsibleSection>
              ) : null}

              {doctorNoteItems.length > 0 ? (
                <CollapsibleSection
                  id="doctor-note"
                  title="Doctor Note"
                  description="The doctor's private note, as written in the EMR. Shown only to its author and doctors they shared it with."
                >
                  <ul className="space-y-1.5">
                    {doctorNoteItems.map((item, index) => (
                      <li
                        key={`${item}-${index}`}
                        className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </CollapsibleSection>
              ) : null}

              {/* ── Billing ── */}
              <CollapsibleSection
                id="billing"
                title="Billing"
                description="The visit's invoice as billing holds it, and the pharmacy's dispensing of the prescription."
              >
                <div className="space-y-4">
                  {isSupplementaryLoading ? (
                    <p className="text-xs text-gray-400 dark:text-zinc-500">
                      Loading billing...
                    </p>
                  ) : invoice ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        {getPaymentBadge(invoice.status)}
                        <span className="text-xs text-gray-500 dark:text-zinc-400">
                          {invoice.invoiceNumber} ·{" "}
                          {`${formatRupees(invoice.amountPaid)} paid`}
                          {invoice.amountDue > 0
                            ? ` · ${formatRupees(invoice.amountDue)} due`
                            : ""}
                          {invoiceMethods.length > 0
                            ? ` · ${invoiceMethods.join(", ")}`
                            : ""}
                        </span>
                      </div>
                      {invoice.items.length > 0 ? (
                        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                          <table className="w-full">
                            <thead className="bg-gray-50 dark:bg-zinc-900/80">
                              <tr className="border-b border-gray-200 dark:border-zinc-800">
                                <th
                                  className={thClass}
                                  style={{ fontWeight: 500 }}
                                >
                                  Item
                                </th>
                                <th
                                  className={`${thClass} text-right`}
                                  style={{ fontWeight: 500 }}
                                >
                                  Qty
                                </th>
                                <th
                                  className={`${thClass} text-right`}
                                  style={{ fontWeight: 500 }}
                                >
                                  Rate
                                </th>
                                <th
                                  className={`${thClass} text-right`}
                                  style={{ fontWeight: 500 }}
                                >
                                  Amount
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {invoice.items.map((line, index) => (
                                <tr
                                  key={`${line.description}-${index}`}
                                  className="border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                                >
                                  <td className="py-2 px-3 text-sm text-gray-900 dark:text-white">
                                    {line.description}
                                  </td>
                                  <td className="py-2 px-3 text-sm text-right text-gray-700 dark:text-zinc-300">
                                    {line.qty}
                                  </td>
                                  <td className="py-2 px-3 text-sm text-right text-gray-700 dark:text-zinc-300">
                                    {formatRupees(line.rate)}
                                  </td>
                                  <td className="py-2 px-3 text-sm text-right text-gray-900 dark:text-white">
                                    {formatRupees(line.amount)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="bg-gray-50/60 dark:bg-zinc-900/40">
                              {invoice.discount > 0 ? (
                                <tr>
                                  <td
                                    colSpan={3}
                                    className="py-1.5 px-3 text-xs text-right text-gray-500"
                                  >
                                    Discount
                                  </td>
                                  <td className="py-1.5 px-3 text-sm text-right">
                                    -{formatRupees(invoice.discount)}
                                  </td>
                                </tr>
                              ) : null}
                              {invoice.tax > 0 ? (
                                <tr>
                                  <td
                                    colSpan={3}
                                    className="py-1.5 px-3 text-xs text-right text-gray-500"
                                  >
                                    Tax
                                  </td>
                                  <td className="py-1.5 px-3 text-sm text-right">
                                    {formatRupees(invoice.tax)}
                                  </td>
                                </tr>
                              ) : null}
                              <tr>
                                <td
                                  colSpan={3}
                                  className="py-2 px-3 text-xs text-right text-gray-500"
                                >
                                  Total
                                </td>
                                <td
                                  className="py-2 px-3 text-sm text-right text-gray-900 dark:text-white"
                                  style={{ fontWeight: 600 }}
                                >
                                  {formatRupees(invoice.total)}
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      ) : null}
                      {invoice.payments.length > 0 ? (
                        <Block label="Payments">
                          <ul className="space-y-1">
                            {invoice.payments.map((payment, index) => (
                              <li
                                key={`${payment.method}-${index}`}
                                className="text-sm text-gray-700 dark:text-zinc-300"
                              >
                                {formatRupees(payment.amount)} by{" "}
                                {payment.method}
                                {payment.paidAt
                                  ? ` · ${formatRecordStamp(payment.paidAt)}`
                                  : ""}
                                {payment.reference
                                  ? ` · Ref ${payment.reference}`
                                  : ""}
                                {payment.status &&
                                payment.status.toLowerCase() !== "success"
                                  ? ` · ${payment.status}`
                                  : ""}
                                {/* The note typed at Collect payment (07-12-2026). */}
                                {payment.note ? (
                                  <span className="block whitespace-pre-wrap break-words text-xs italic text-gray-500 dark:text-zinc-400">
                                    {payment.note}
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </Block>
                      ) : null}
                    </>
                  ) : record ? (
                    <Badge variant="outline">No invoice raised</Badge>
                  ) : (
                    <p className="text-xs text-gray-400 dark:text-zinc-500">
                      Billing could not be loaded.
                    </p>
                  )}

                  {dispensing ? (
                    <Block label="Pharmacy Dispensing">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={statusToneBadge(
                            dispensing.status === "Dispensed"
                              ? "success"
                              : dispensing.status === "Pending"
                                ? "warning"
                                : "info",
                          )}
                        >
                          {dispensing.status}
                        </Badge>
                        <span className="text-xs text-gray-500 dark:text-zinc-400">
                          {dispensing.dispensedLines} of {dispensing.totalLines}{" "}
                          medicine{dispensing.totalLines > 1 ? "s" : ""}{" "}
                          dispensed
                          {dispensing.bills.length > 0
                            ? ` · ${dispensing.bills
                                .map((bill) => bill.invoiceNumber ?? bill.code)
                                .join(", ")}`
                            : ""}
                        </span>
                      </div>
                    </Block>
                  ) : null}
                </div>
              </CollapsibleSection>

              <CollapsibleSection
                id="background"
                title="Patient Background"
                description="Live allergies, medical history, medications, and visit summary."
                isLast
              >
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <Block label="Allergies">
                      {patientSummary.allergies.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {patientSummary.allergies.map((item) => (
                            <Badge
                              key={item}
                              className="bg-red-100 dark:bg-red-900/20 text-red-700 dark:text-red-400"
                            >
                              <AlertTriangle className="w-3 h-3 mr-1" />
                              {item}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <NotRecorded>None recorded</NotRecorded>
                      )}
                    </Block>
                    <Block label="Blood Group">
                      {patientSummary.bloodGroup ? (
                        <Badge
                          variant="outline"
                          className="bg-red-50 dark:bg-red-900/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800"
                        >
                          <Droplets className="w-3 h-3 mr-1" />
                          {patientSummary.bloodGroup}
                        </Badge>
                      ) : (
                        <NotRecorded />
                      )}
                    </Block>
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    <Block label="Medical History">
                      {patientSummary.medicalHistory.length > 0 ? (
                        <ul className="space-y-1">
                          {patientSummary.medicalHistory.map((item) => (
                            <li
                              key={item}
                              className="text-sm text-gray-700 dark:text-zinc-300 flex items-center gap-1.5"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-gray-300 dark:bg-zinc-600 shrink-0" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <NotRecorded>None recorded</NotRecorded>
                      )}
                    </Block>
                    {/* No "Past Diagnoses": a consultation shows only its own
                        record, never other visits' (27-10-2026). */}
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <Block label="Current Medications">
                      {patientSummary.currentMedications.length > 0 ? (
                        <ul className="space-y-1">
                          {patientSummary.currentMedications.map((item) => (
                            <li
                              key={item}
                              className="text-sm text-gray-700 dark:text-zinc-300 flex items-center gap-1.5"
                            >
                              <Pill className="w-3 h-3 text-gray-400 dark:text-zinc-500 shrink-0" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <NotRecorded>None recorded</NotRecorded>
                      )}
                    </Block>
                  </div>

                  <div className="grid md:grid-cols-3 gap-4">
                    <Field
                      label="Total Visits"
                      value={patientSummary.totalVisits || "-"}
                    />
                    <Field
                      label="Last Visit"
                      value={formatRecordDate(patientSummary.lastVisit)}
                    />
                    <Field
                      label="Next Booking"
                      value={formatRecordDate(patientSummary.nextBooking)}
                    />
                  </div>

                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs border-gray-200 dark:border-zinc-700 gap-1.5"
                      onClick={() =>
                        openPatientDetail(
                          consultation.patientId,
                          consultation.patientName,
                        )
                      }
                    >
                      <ExternalLink className="w-3 h-3" />
                      View Full Patient Record
                    </Button>
                  </div>
                </div>
              </CollapsibleSection>
              {/* ── Timeline ── */}
              <CollapsibleSection
                id="timeline"
                title="Timeline"
                description="Everything that happened on this visit, in order."
                isLast
              >
                <div>
                {isSupplementaryLoading ? (
                  <LoadingEmptyState
                    icon={Clock}
                    title="Loading consultation timeline..."
                    subtitle="Reading the visit's change log."
                  />
                ) : timeline.length > 0 ? (
                  <div className="relative">
                    <div className="absolute left-[18px] top-0 bottom-0 w-px bg-gray-200 dark:bg-zinc-800" />

                    <div className="space-y-0">
                      {timeline.map((item, index) => {
                        const dotColor =
                          item.type === "alert"
                            ? "bg-red-500"
                            : item.type === "action"
                              ? "bg-[var(--brand-primary)]"
                              : item.type === "system"
                                ? "bg-green-500"
                                : "bg-gray-400 dark:bg-zinc-500";

                        return (
                          <div
                            key={`${item.at}-${index}`}
                            className="relative flex gap-4 pb-6 last:pb-0"
                          >
                            <div className="relative z-10 flex items-center justify-center w-[37px] shrink-0">
                              <div
                                className={`w-2.5 h-2.5 rounded-full ${dotColor} ${
                                  item.type === "alert"
                                    ? "ring-4 ring-red-100 dark:ring-red-900/20"
                                    : ""
                                }`}
                              />
                            </div>

                            <div className="flex-1 pb-0">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p
                                    className={`text-sm ${
                                      item.type === "alert"
                                        ? "text-red-600 dark:text-red-400"
                                        : "text-gray-900 dark:text-white"
                                    }`}
                                    style={{ fontWeight: 500 }}
                                  >
                                    {item.event}
                                  </p>
                                  {item.actor ? (
                                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-0.5">
                                      {item.actor}
                                    </p>
                                  ) : null}
                                </div>
                                <span
                                  className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 shrink-0 whitespace-nowrap"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {item.time}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <LoadingEmptyState
                    icon={Clock}
                    title="No timeline events recorded"
                    subtitle="Activity will appear here once consultation details are available."
                  />
                )}
                </div>
              </CollapsibleSection>
          </div>
        </div>
      </div>
    </>
  );
}
