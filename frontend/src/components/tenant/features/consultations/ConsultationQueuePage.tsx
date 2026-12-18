"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Clock,
  CheckCircle,
  XCircle,
  UserCheck,
  AlertTriangle,
  Ban,
  Timer,
  Users,
  Activity,
  Video,
  LayoutGrid,
  List,
  Rows3,
  ChevronDown,
  ChevronUp,
  Eye,
  Search,
  PhoneCall,
  FileUp,
  Zap,
  MoreHorizontal,
  ArrowRight,
  Stethoscope,
  ClipboardList,
  Brain,
  Monitor,
} from "lucide-react";
import { buildTokenDisplayUrl } from "./token-display.helpers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  HeaderDatePicker,
  formatHeaderDateKey,
} from "@/components/tenant/dashboard/components/HeaderDatePicker";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  VitalsEntryModal,
  VitalsSummaryBadge,
  type ExistingVitalsData,
  type VitalsData,
} from "@/components/tenant/features/consultations/components/VitalsEntryModal";
import { AiPrePrescriptionIntakeModal } from "@/components/tenant/features/consultations/components/AiPrePrescriptionIntakeModal";
import { QueueDocumentUploadModal } from "@/components/tenant/features/consultations/components/QueueDocumentUploadModal";
import {
  appointmentsService,
  type AppointmentQueueItem,
  type UpsertAppointmentVitalsPayload,
} from "@/services/appointments.service";
import {
  derivePreviousVitalsFromHistory,
  type PreviousVitalsRecord,
} from "@/components/tenant/features/consultations/opd-live-data.helpers";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import {
  canOverrideUnpaidConsultationStart,
  resolveAppointmentDropReason,
} from "@/components/tenant/features/schedule/ScheduleCalendarStatus.helpers";
import { AppointmentDropReasonField } from "@/components/tenant/features/schedule/AppointmentDropReasonField";
import {
  AWAITING_PAYMENT_LABEL,
  AWAITING_PAYMENT_START_BLOCKED_MESSAGE,
  describeAwaitingPayment,
  isAwaitingOnlinePaymentBooking,
} from "@/components/tenant/features/schedule/awaiting-payment.helpers";
import { statusToneBadge } from "@/lib/status-tone";
import {
  countAppointmentsByStatus,
  getAppointmentStatusMeta,
  type AppointmentUiStatus,
} from "@/components/tenant/features/schedule/appointment-status.helpers";

/*
 * The queue's counters are the Appointments board's counters: the same seven
 * statuses, the same counting, the same colours. Grouping them differently
 * ("In Queue" for Scheduled + Confirmed + Waiting, "Cancelled" swallowing Not
 * Available) made one day read two ways on two screens.
 */
const BOARD_STATUS_CARDS = [
  {
    label: "Scheduled",
    count: "scheduled",
    icon: Clock,
    color: "text-[var(--cal-status-scheduled-fg)]",
    bg: "bg-[var(--cal-status-scheduled)]/10",
  },
  {
    label: "Confirmed",
    count: "confirmed",
    icon: UserCheck,
    color: "text-[var(--cal-status-confirmed-fg)]",
    bg: "bg-[var(--cal-status-confirmed)]/10",
  },
  {
    label: "Waiting",
    count: "waiting",
    icon: Users,
    color: "text-[var(--cal-status-waiting-fg)]",
    bg: "bg-[var(--cal-status-waiting)]/10",
  },
  {
    label: "Engaged",
    count: "engaged",
    icon: Stethoscope,
    color: "text-[var(--cal-status-engaged-fg)]",
    bg: "bg-[var(--cal-status-engaged)]/10",
  },
  {
    label: "Checked Out",
    count: "checkedOut",
    icon: CheckCircle,
    color: "text-[var(--cal-status-checked-out-fg)]",
    bg: "bg-[var(--cal-status-checked-out)]/10",
  },
  {
    label: "Cancelled",
    count: "cancelled",
    icon: XCircle,
    color: "text-[var(--cal-status-cancelled-fg)]",
    bg: "bg-[var(--cal-status-cancelled)]/10",
  },
  {
    label: "Not Available",
    count: "notAvailable",
    icon: Ban,
    color: "text-[var(--cal-status-not-available-fg)]",
    bg: "bg-[var(--cal-status-not-available)]/10",
  },
] as const;

// ── Types ──
interface Vitals {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
  respiratoryRate?: number;
  painScore?: number;
  notes?: string;
  recordedBy?: string;
  recordedAt?: string;
}

interface Consultation {
  id: string;
  tokenNo: string;
  patientId: string;
  patientName: string;
  patientAge: number;
  patientGender: string;
  doctorId: string;
  doctorName: string;
  department: string;
  branch: string;
  type: string;
  mode: string;
  status: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  duration: string | null;
  waitMinutes: number;
  chiefComplaint: string;
  vitals: Vitals | null;
  diagnosis: string[];
  prescriptions: number;
  labOrders: number;
  followUp: string | null;
  notes: string;
  fee: number;
  paymentStatus: string;
  appointmentId: string | null;
  /** Website booking whose online payment is still pending (slot held). */
  awaitingOnlinePaymentUntil?: string | null;
}

const statusOrder: Record<string, number> = {
  "In-Progress": 0,
  "Checked-In": 1,
  Confirmed: 2,
  Scheduled: 3,
  Completed: 4,
  Cancelled: 5,
  "No-Show": 6,
};

/** Booked for today but not arrived yet - the Check-In button's statuses. */
const NOT_ARRIVED_STATUSES = new Set(["Scheduled", "Confirmed"]);

/*
 * Queue & Tokens shows no vitals (user decision 04-12-2026): no "Vitals OK"
 * badge and no Vitals / Edit Vitals button on the cards, list or combined
 * view. Vitals are still recorded in the consultation. Set to true to bring
 * them back here.
 */
const QUEUE_SHOWS_VITALS = false;

/** Everyone still to be seen: booked, confirmed or checked in. */
function isInQueue(status: string): boolean {
  return NOT_ARRIVED_STATUSES.has(status) || status === "Checked-In";
}

/*
 * The queue speaks the appointment calendar's language, so one appointment
 * reads the same on both screens: booked = Scheduled, confirmed = Confirmed,
 * checked in = Waiting, with the doctor = Engaged, done = Checked Out. The
 * names and colours come from the calendar's own status table rather than a
 * copy of it; the keys stay the queue's internal ones.
 */
const QUEUE_TO_APPOINTMENT_STATUS: Record<string, AppointmentUiStatus> = {
  Scheduled: "Scheduled",
  Confirmed: "Confirmed",
  "Checked-In": "Waiting",
  "In-Progress": "Engaged",
  Completed: "Checked Out",
  Cancelled: "Cancelled",
  "No-Show": "Not Available",
};

const statusConfig: Record<
  string,
  { bg: string; text: string; dotColor: string; label: string }
> = Object.fromEntries(
  Object.entries(QUEUE_TO_APPOINTMENT_STATUS).map(([key, uiStatus]) => {
    const meta = getAppointmentStatusMeta(uiStatus);
    return [
      key,
      { bg: meta.badge, text: "", dotColor: meta.dot, label: meta.status },
    ];
  }),
);

const typeConfig: Record<string, { bg: string }> = {
  Emergency: { bg: "bg-red-500/10 text-red-600 dark:text-red-400" },
  "Walk-in": { bg: "bg-teal-500/10 text-teal-600 dark:text-teal-400" },
  "New Visit": { bg: "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" },
  "Follow-up": { bg: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
};

const doctorColors = [
  "var(--brand-primary)",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#dc2626",
  "#0891b2",
  "#be185d",
  "#4f46e5",
];

const doctorStatusMap: Record<string, "available" | "busy" | "break"> = {
  s1: "available",
  s2: "busy",
  s3: "available",
  s4: "busy",
  s5: "available",
};

const unpaidStartReasonOptions = [
  "Emergency clinical priority",
  "Doctor authorization to proceed",
  "Patient requested immediate consultation",
  "Payment gateway or billing issue",
  "Insurance or TPA approval pending",
  "other",
] as const;

type ViewMode = "card" | "list" | "combined";

function mapQueueStatus(status: AppointmentQueueItem["status"]) {
  switch (status) {
    case "scheduled":
      return "Scheduled";
    case "confirmed":
      return "Confirmed";
    case "checked_in":
      return "Checked-In";
    case "in_consultation":
      return "In-Progress";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "no_show":
      return "No-Show";
    default:
      return "Scheduled";
  }
}

function mapQueueType(type: string) {
  if (type === "Follow-up") return "Follow-up";
  if (type === "Walk-in") return "Walk-in";
  return "New Visit";
}

function mapQueueItemToConsultation(item: AppointmentQueueItem): Consultation {
  return {
    id: item.appointmentId,
    tokenNo: item.tokenNumber || "—",
    patientId: item.patientId,
    patientName: item.patientName,
    patientAge: item.patientAge ?? 0,
    patientGender: item.patientGender || "Unknown",
    doctorId: item.doctorId,
    doctorName: item.doctorName,
    department: item.departmentName,
    branch: item.branchName,
    type: mapQueueType(item.visitType),
    mode: "In-Person",
    status: mapQueueStatus(item.status),
    date: item.appointmentDate,
    startTime: item.startTime,
    endTime: item.endTime,
    duration: null,
    waitMinutes: item.waitMinutes,
    chiefComplaint: item.chiefComplaint || "",
    vitals: item.vitalsSummary
      ? {
          bp: item.vitalsSummary.bp,
          pulse: item.vitalsSummary.pulse,
          temp: item.vitalsSummary.temp,
          spo2: item.vitalsSummary.spo2,
          weight: item.vitalsSummary.weight,
          height: item.vitalsSummary.height,
          respiratoryRate: item.vitalsSummary.respiratoryRate,
          painScore: item.vitalsSummary.painScore,
          notes: item.vitalsSummary.notes || undefined,
          recordedBy: item.vitalsSummary.recordedBy || undefined,
          recordedAt: item.vitalsSummary.recordedAt,
        }
      : null,
    diagnosis: [],
    prescriptions: 0,
    labOrders: 0,
    followUp: null,
    notes: item.appointmentNotes || "",
    fee: 0,
    paymentStatus: item.isPaid ? "Paid" : "Pending",
    appointmentId: item.appointmentId,
    awaitingOnlinePaymentUntil: item.awaitingOnlinePaymentUntil ?? null,
  };
}

function getConsultationWaitMinutes(consultation: Consultation) {
  return consultation.waitMinutes || 0;
}

function buildExistingVitals(
  vitals: Consultation["vitals"],
): ExistingVitalsData | null {
  if (!vitals) {
    return null;
  }

  return {
    bp: vitals.bp,
    pulse: vitals.pulse,
    temp: vitals.temp,
    spo2: vitals.spo2,
    weight: vitals.weight,
    height: vitals.height,
    respiratoryRate: vitals.respiratoryRate,
    painScore: vitals.painScore,
    notes: vitals.notes,
    recordedBy: vitals.recordedBy,
    recordedAt: vitals.recordedAt,
  };
}

function buildVitalsPayload(
  vitals: VitalsData,
): UpsertAppointmentVitalsPayload {
  return {
    bp: vitals.bp,
    pulse: vitals.pulse,
    temp: vitals.temp,
    spo2: vitals.spo2,
    weight: vitals.weight,
    height: vitals.height,
    respiratoryRate: vitals.respiratoryRate,
    painScore: vitals.painScore,
    notes: vitals.notes,
  };
}

export function ConsultationQueuePage() {
  const {
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
    activeBranch,
    availableBranches,
  } = useTenantDashboardContext();
  // The branch picked in the header. The queue opens on it and follows it when
  // it is switched; the page's own branch filter still narrows further.
  const headerBranchId = activeBranch?.id ?? null;
  const { user, permissionSlugs, permissionsLoading, can } = useAuth();
  const normalizedUserRole = user?.role?.name?.trim().toLowerCase() ?? "";
  const isDoctorUser = normalizedUserRole.includes("doctor");
  /*
   * Reception runs this queue — check-in, call, send, no-show, cancel — and
   * may read the consultation record (View EMR) but not write into it. Vitals
   * and AI intake are the EMR (`opd.consultation:emr`), View Details only
   * needs to read.
   */
  const { canOpenConsultationRecord, canViewConsultationRecord } =
    useClinicalRecordAccess();
  // Check-in, send, done, not-available and cancel all move the booking's
  // status, which the API allows only to a role that books.
  const canUpdateQueueStatus = can("opd.appointment", "booking");
  const canRecordVitals =
    QUEUE_SHOWS_VITALS &&
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:opd.consultation:emr");
  // Signed papers (mainly the consent form) go into patient documents, which
  // is its own permission.
  const canUploadPatientDocuments =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.registration:documents");
  const [documentUploadConsultation, setDocumentUploadConsultation] =
    useState<Consultation | null>(null);
  const viewConsultation = canViewConsultationRecord
    ? (id: string) => navigateTo(`/opd/consultations/${id}/view`)
    : undefined;
  const canBypassUnpaidConsultationGate = useMemo(
    () =>
      !permissionsLoading &&
      canOverrideUnpaidConsultationStart(permissionSlugs),
    [permissionSlugs, permissionsLoading],
  );

  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [queueDoctors, setQueueDoctors] = useState<
    Array<{ id: string; name: string; department: string; branch: string }>
  >([]);
  const [queueBranches, setQueueBranches] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [viewMode, setViewMode] = useState<ViewMode>("card");
  const [branchFilter, setBranchFilter] = useState(
    () => headerBranchId ?? "all",
  );
  useEffect(() => {
    setBranchFilter(headerBranchId ?? "all");
  }, [headerBranchId]);
  // "All Branches" means the header's branch scope. Sent explicitly because the
  // live stream is an EventSource, which cannot carry the branch header the
  // REST call gets, so without it the stream pushed every branch's queue.
  const requestBranchId =
    branchFilter !== "all" ? branchFilter : (headerBranchId ?? undefined);
  const [selectedDoctorTab, setSelectedDoctorTab] = useState("all");
  const [isAutoRefresh, setIsAutoRefresh] = useState(true);
  const [cancelDialog, setCancelDialog] = useState<Consultation | null>(null);
  const [noShowDialog, setNoShowDialog] = useState<Consultation | null>(null);
  // Shared by the cancel and no-show dialogs; only one is ever open, and both
  // are cleared on every close so a reason never carries into the next row.
  const [dropReasonOption, setDropReasonOption] = useState("");
  const [dropReasonOther, setDropReasonOther] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 300);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const queueDate = useMemo(
    () => formatHeaderDateKey(selectedDate),
    [selectedDate],
  );
  const [showCompleted, setShowCompleted] = useState(false);
  const [vitalsModalConsultation, setVitalsModalConsultation] =
    useState<Consultation | null>(null);
  const [aiIntakeModalConsultation, setAiIntakeModalConsultation] =
    useState<Consultation | null>(null);
  const [previousVitals, setPreviousVitals] =
    useState<PreviousVitalsRecord | null>(null);
  const [unpaidStartDialog, setUnpaidStartDialog] = useState<{
    consultation: Consultation;
    successMessage: string;
  } | null>(null);
  const [unpaidStartReasonOption, setUnpaidStartReasonOption] = useState("");
  const [unpaidStartReasonOther, setUnpaidStartReasonOther] = useState("");
  const [isSubmittingUnpaidStart, setIsSubmittingUnpaidStart] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isReloading, setIsReloading] = useState(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const fallbackPollingRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;

    async function loadPreviousVitals() {
      if (!vitalsModalConsultation?.id) {
        setPreviousVitals(null);
        return;
      }

      try {
        const history =
          await appointmentsService.getConsultationPatientSidebarHistory(
            vitalsModalConsultation.id,
          );
        if (active) {
          setPreviousVitals(
            derivePreviousVitalsFromHistory(
              history,
              vitalsModalConsultation.id,
              vitalsModalConsultation.date,
            ),
          );
        }
      } catch {
        if (active) {
          setPreviousVitals(null);
        }
      }
    }

    void loadPreviousVitals();

    return () => {
      active = false;
    };
  }, [vitalsModalConsultation?.id]);

  const applyQueueSnapshot = useCallback(
    (queue: Awaited<ReturnType<typeof appointmentsService.getQueue>>) => {
      setConsultations(queue.items.map(mapQueueItemToConsultation));
      setQueueDoctors(
        queue.doctors.map((doctor) => ({
          id: doctor.doctorId,
          name: doctor.doctorName,
          department: doctor.specialization || "",
          branch: doctor.branchName || "",
        })),
      );
      setQueueBranches(
        queue.branches.map((branch) => ({
          id: branch.branchId,
          name: branch.branchName,
        })),
      );
    },
    [],
  );

  const loadQueue = useCallback(
    async (showFailureToast = true) => {
      try {
        const queue = await appointmentsService.getQueue({
          appointmentDate: queueDate,
          search: debouncedSearchQuery.trim() || undefined,
          branchId: requestBranchId,
          doctorId: selectedDoctorTab !== "all" ? selectedDoctorTab : undefined,
        });
        applyQueueSnapshot(queue);
      } catch (error) {
        if (showFailureToast) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load queue",
          );
        }
      } finally {
        setIsLoading(false);
      }
    },
    [
      applyQueueSnapshot,
      debouncedSearchQuery,
      queueDate,
      requestBranchId,
      selectedDoctorTab,
    ],
  );

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (!isAutoRefresh) {
      if (fallbackPollingRef.current !== null) {
        window.clearInterval(fallbackPollingRef.current);
        fallbackPollingRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      return;
    }

    let isDisposed = false;
    let unsubscribe: (() => void) | null = null;

    const stopPollingFallback = () => {
      if (fallbackPollingRef.current !== null) {
        window.clearInterval(fallbackPollingRef.current);
        fallbackPollingRef.current = null;
      }
    };

    const startPollingFallback = () => {
      if (fallbackPollingRef.current !== null || isDisposed) {
        return;
      }
      fallbackPollingRef.current = window.setInterval(() => {
        void loadQueue(false);
      }, 5000);
    };

    const scheduleReconnect = () => {
      if (isDisposed || reconnectTimerRef.current !== null) {
        return;
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        connectStream();
      }, 3000);
    };

    const connectStream = () => {
      if (isDisposed) {
        return;
      }
      unsubscribe?.();
      unsubscribe = appointmentsService.subscribeQueueStream(
        {
          appointmentDate: queueDate,
          search: debouncedSearchQuery.trim() || undefined,
          branchId: requestBranchId,
          doctorId: selectedDoctorTab !== "all" ? selectedDoctorTab : undefined,
        },
        (snapshot) => {
          if (isDisposed) {
            return;
          }
          stopPollingFallback();
          applyQueueSnapshot(snapshot);
        },
        () => {
          if (isDisposed) {
            return;
          }
          startPollingFallback();
          scheduleReconnect();
        },
      );
    };

    connectStream();

    return () => {
      isDisposed = true;
      unsubscribe?.();
      stopPollingFallback();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
  }, [
    applyQueueSnapshot,
    debouncedSearchQuery,
    isAutoRefresh,
    loadQueue,
    queueDate,
    requestBranchId,
    selectedDoctorTab,
  ]);

  // The user's branches plus any branch seen in the queue, so the header's
  // branch stays selectable on a day it has no bookings yet.
  const branches = useMemo(() => {
    const merged = new Map<string, { id: string; name: string }>();
    for (const branch of availableBranches) {
      merged.set(branch.id, { id: branch.id, name: branch.name });
    }
    for (const branch of queueBranches) {
      if (!merged.has(branch.id)) {
        merged.set(branch.id, branch);
      }
    }
    return [...merged.values()];
  }, [availableBranches, queueBranches]);

  useEffect(() => {
    if (
      branchFilter !== "all" &&
      branches.length > 0 &&
      !branches.some((branch) => branch.id === branchFilter)
    ) {
      setBranchFilter("all");
    }
  }, [branchFilter, branches]);

  useEffect(() => {
    if (
      selectedDoctorTab !== "all" &&
      !queueDoctors.some((doctor) => doctor.id === selectedDoctorTab)
    ) {
      setSelectedDoctorTab("all");
    }
  }, [queueDoctors, selectedDoctorTab]);

  const applyStatusUpdate = useCallback(
    (
      consultationId: string,
      updated: {
        status: string;
        startTime: string | null;
        endTime: string | null;
      },
    ) => {
      setConsultations((prev) =>
        prev.map((item) =>
          item.id === consultationId
            ? {
                ...item,
                status: mapQueueStatus(
                  updated.status as AppointmentQueueItem["status"],
                ),
                startTime:
                  updated.status === "in_consultation"
                    ? updated.startTime
                    : item.startTime,
                endTime:
                  updated.status === "completed"
                    ? updated.endTime
                    : item.endTime,
              }
            : item,
        ),
      );
    },
    [],
  );

  const mutateQueueStatus = useCallback(
    async (
      consultation: Consultation | undefined,
      nextStatus: AppointmentQueueItem["status"],
      successMessage: string,
      cancellationReason?: string,
    ) => {
      if (!consultation) {
        return;
      }

      // The backend refuses this as well; stopping here keeps the "start
      // without payment" override off a checkout that is still open.
      if (
        nextStatus === "in_consultation" &&
        isAwaitingOnlinePaymentBooking({
          awaitingOnlinePaymentUntil: consultation.awaitingOnlinePaymentUntil,
        })
      ) {
        toast.error(AWAITING_PAYMENT_START_BLOCKED_MESSAGE);
        return;
      }

      try {
        const updated = await appointmentsService.updateQueueStatus(
          consultation.id,
          nextStatus,
          cancellationReason,
        );
        applyStatusUpdate(consultation.id, updated);
        toast.success(successMessage);
      } catch (error) {
        const errorMessage =
          error instanceof Error
            ? error.message
            : "Failed to update queue status";
        const isUnpaidConsultationGate =
          nextStatus === "in_consultation" &&
          errorMessage.toLowerCase().includes("invoice") &&
          errorMessage.toLowerCase().includes("paid or waived");

        if (isUnpaidConsultationGate && canBypassUnpaidConsultationGate) {
          setUnpaidStartReasonOption("");
          setUnpaidStartReasonOther("");
          setUnpaidStartDialog({ consultation, successMessage });
          return;
        }

        toast.error(errorMessage);
      }
    },
    [applyStatusUpdate, canBypassUnpaidConsultationGate],
  );

  const handleConfirmStartUnpaid = useCallback(async () => {
    if (!unpaidStartDialog || isSubmittingUnpaidStart) {
      return;
    }

    if (!unpaidStartReasonOption) {
      toast.error("Please select a reason.");
      return;
    }

    const reason =
      unpaidStartReasonOption === "other"
        ? unpaidStartReasonOther.trim()
        : unpaidStartReasonOption;

    if (!reason) {
      toast.error("Reason is required to proceed without payment.");
      return;
    }

    try {
      setIsSubmittingUnpaidStart(true);
      const updated = await appointmentsService.startConsultationUnpaid(
        unpaidStartDialog.consultation.id,
        { reason },
      );
      applyStatusUpdate(unpaidStartDialog.consultation.id, updated);
      toast.success(unpaidStartDialog.successMessage);
      setUnpaidStartDialog(null);
      setUnpaidStartReasonOption("");
      setUnpaidStartReasonOther("");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to start consultation without payment",
      );
    } finally {
      setIsSubmittingUnpaidStart(false);
    }
  }, [
    applyStatusUpdate,
    isSubmittingUnpaidStart,
    unpaidStartDialog,
    unpaidStartReasonOption,
    unpaidStartReasonOther,
  ]);

  // All unique doctors
  const allDoctors = useMemo(() => {
    return [...queueDoctors].sort((a, b) => a.name.localeCompare(b.name));
  }, [queueDoctors]);

  const currentConsultations = useMemo(() => {
    return [...consultations].sort(
      (a, b) => (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99),
    );
  }, [consultations]);

  const doctorStats = useMemo(() => {
    const stats = new Map<
      string,
      { waiting: number; inProgress: number; total: number }
    >();
    consultations.forEach((c) => {
      if (!stats.has(c.doctorId))
        stats.set(c.doctorId, { waiting: 0, inProgress: 0, total: 0 });
      const s = stats.get(c.doctorId)!;
      if (isInQueue(c.status)) s.waiting++;
      if (c.status === "In-Progress") s.inProgress++;
      if (c.status !== "Cancelled" && c.status !== "No-Show") s.total++;
    });
    return stats;
  }, [consultations]);

  const globalStats = useMemo(() => {
    const active = consultations.filter(
      (c) => c.status !== "Cancelled" && c.status !== "No-Show",
    );
    const waiting = consultations.filter((c) => isInQueue(c.status));
    const inProgress = consultations.filter((c) => c.status === "In-Progress");
    const completed = consultations.filter((c) => c.status === "Completed");
    const avgWait =
      waiting.length > 0
        ? Math.round(
            waiting.reduce((sum, c) => sum + (c.waitMinutes || 0), 0) /
              waiting.length,
          )
        : 0;
    const longestWait =
      waiting.length > 0
        ? Math.max(...waiting.map((c) => c.waitMinutes || 0))
        : 0;
    return {
      total: active.length,
      waiting: waiting.length,
      inProgress: inProgress.length,
      completed: completed.length,
      cancelled: consultations.filter(
        (c) => c.status === "Cancelled" || c.status === "No-Show",
      ).length,
      avgWait,
      longestWait,
    };
  }, [consultations]);

  // The day as the Appointments board counts it.
  const boardCounts = useMemo(
    () =>
      countAppointmentsByStatus(
        consultations.map((c) => ({
          status: QUEUE_TO_APPOINTMENT_STATUS[c.status] ?? "Scheduled",
        })),
      ),
    [consultations],
  );


  const activeList = useMemo(
    () =>
      currentConsultations.filter(
        (c) =>
          c.status !== "Completed" &&
          c.status !== "Cancelled" &&
          c.status !== "No-Show",
      ),
    [currentConsultations],
  );
  const nowServingList = useMemo(
    () => currentConsultations.filter((c) => c.status === "In-Progress"),
    [currentConsultations],
  );
  const waitingList = useMemo(
    () =>
      currentConsultations.filter((c) => isInQueue(c.status)),
    [currentConsultations],
  );
  const completedList = useMemo(
    () => currentConsultations.filter((c) => c.status === "Completed"),
    [currentConsultations],
  );

  // ── Actions ──
  const handleCheckIn = useCallback(
    (id: string) => {
      const patient = consultations.find((c) => c.id === id);
      void mutateQueueStatus(
        patient,
        "checked_in",
        `${patient?.patientName || "Patient"} checked in (${patient?.tokenNo || "—"})`,
      );
    },
    [consultations, mutateQueueStatus],
  );

  const handleCallPatient = useCallback(
    (id: string) => {
      const patient = consultations.find((c) => c.id === id);
      toast.info(
        <div className="flex items-center gap-2">
          <PhoneCall className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>
            Calling{" "}
            <span style={{ fontWeight: 600 }}>{patient?.patientName}</span> (
            {patient?.tokenNo}) to {patient?.doctorName}'s room
          </span>
        </div>,
        { duration: 4000 },
      );
    },
    [consultations],
  );

  const handleCallNext = useCallback(
    (doctorId: string) => {
      const nextWaiting = consultations
        .filter(
          (c) =>
            c.doctorId === doctorId &&
            isInQueue(c.status),
        )
        .sort(
          (a, b) =>
            (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99),
        )[0];
      if (!nextWaiting) {
        toast.info("No patients waiting for this doctor");
        return;
      }
      toast.success(
        <div className="flex items-center gap-2">
          <PhoneCall className="w-4 h-4" />
          <span>
            Calling{" "}
            <span style={{ fontWeight: 600 }}>{nextWaiting.patientName}</span> (
            {nextWaiting.tokenNo})
          </span>
        </div>,
      );
    },
    [consultations],
  );

  const handleSendToDoctor = useCallback(
    (id: string) => {
      const patient = consultations.find((c) => c.id === id);
      void mutateQueueStatus(
        patient,
        "in_consultation",
        `${patient?.patientName || "Patient"} sent to ${patient?.doctorName || "doctor"}'s room`,
      );
    },
    [consultations, mutateQueueStatus],
  );

  const handleMarkComplete = useCallback((id: string) => {
    const now = new Date();
    setConsultations((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              status: "Completed",
              endTime: now
                .toLocaleTimeString("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: true,
                })
                .toUpperCase(),
              duration: "—",
            }
          : c,
      ),
    );
    toast.success("Consultation marked complete");
  }, []);

  const resetDropReason = useCallback(() => {
    setDropReasonOption("");
    setDropReasonOther("");
  }, []);

  const closeNoShowDialog = useCallback(() => {
    setNoShowDialog(null);
    resetDropReason();
  }, [resetDropReason]);

  const closeCancelDialog = useCallback(() => {
    setCancelDialog(null);
    resetDropReason();
  }, [resetDropReason]);

  // A dropped booking has to be explained — the API refuses a cancel or no-show
  // without one. The confirm button is disabled until there is a usable reason,
  // so this guard only matters if that is ever bypassed.
  const dropReason = resolveAppointmentDropReason(
    dropReasonOption,
    dropReasonOther,
  );

  const handleMarkNoShow = useCallback(() => {
    if (!noShowDialog) return;
    if (!dropReason) {
      toast.error("Please give a reason for marking the patient not available.");
      return;
    }
    void mutateQueueStatus(
      noShowDialog,
      "no_show",
      `${noShowDialog.patientName} marked as Not Available`,
      dropReason,
    );
    closeNoShowDialog();
  }, [closeNoShowDialog, dropReason, mutateQueueStatus, noShowDialog]);

  const confirmCancel = useCallback(() => {
    if (!cancelDialog) return;
    if (!dropReason) {
      toast.error("Please give a reason for cancelling.");
      return;
    }
    void mutateQueueStatus(
      cancelDialog,
      "cancelled",
      `Consultation ${cancelDialog.tokenNo} cancelled`,
      dropReason,
    );
    closeCancelDialog();
  }, [cancelDialog, closeCancelDialog, dropReason, mutateQueueStatus]);

  const handleSaveVitals = useCallback(
    (vitals: VitalsData) => {
      if (!vitalsModalConsultation) return;
      setConsultations((prev) =>
        prev.map((c) =>
          c.id === vitalsModalConsultation.id
            ? {
                ...c,
                vitals: {
                  bp: vitals.bp,
                  pulse: vitals.pulse,
                  temp: vitals.temp,
                  spo2: vitals.spo2,
                  weight: vitals.weight,
                  height: vitals.height,
                },
              }
            : c,
        ),
      );
      toast.success(
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-green-500" />
          <span>
            Vitals recorded for{" "}
            <span style={{ fontWeight: 600 }}>
              {vitalsModalConsultation.patientName}
            </span>
          </span>
        </div>,
      );
      setVitalsModalConsultation(null);
    },
    [vitalsModalConsultation],
  );

  const handleMarkCompleteApi = useCallback(
    (id: string) => {
      const patient = consultations.find((c) => c.id === id);
      void mutateQueueStatus(
        patient,
        "completed",
        `${patient?.patientName || "Consultation"} marked complete`,
      );
    },
    [consultations, mutateQueueStatus],
  );

  const handleSaveVitalsApi = useCallback(
    async (vitals: VitalsData) => {
      if (!vitalsModalConsultation) return;
      try {
        const savedVitals = await appointmentsService.upsertAppointmentVitals(
          vitalsModalConsultation.id,
          buildVitalsPayload(vitals),
        );
        setConsultations((prev) =>
          prev.map((c) =>
            c.id === vitalsModalConsultation.id
              ? {
                  ...c,
                  vitals: {
                    bp: savedVitals.bp,
                    pulse: savedVitals.pulse,
                    temp: savedVitals.temp,
                    spo2: savedVitals.spo2,
                    weight: savedVitals.weight,
                    height: savedVitals.height,
                    respiratoryRate: savedVitals.respiratoryRate,
                    painScore: savedVitals.painScore,
                    notes: savedVitals.notes || undefined,
                    recordedBy: savedVitals.recordedBy || undefined,
                    recordedAt: savedVitals.recordedAt,
                  },
                }
              : c,
          ),
        );
        toast.success(
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-green-500" />
            <span>
              Vitals recorded for{" "}
              <span style={{ fontWeight: 600 }}>
                {vitalsModalConsultation.patientName}
              </span>
            </span>
          </div>,
        );
        setVitalsModalConsultation(null);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to save vitals",
        );
      }
    },
    [vitalsModalConsultation],
  );

  const handleAiIntakeProcessed = useCallback(
    (state: any) => {
      if (!aiIntakeModalConsultation) return;
      const intake = state?.reportPayload?.prePrescriptionIntake;
      const chiefComplaint =
        typeof intake?.chiefComplaint === "string" &&
        intake.chiefComplaint.trim()
          ? intake.chiefComplaint.trim()
          : typeof intake?.problemSummary === "string" &&
              intake.problemSummary.trim()
            ? intake.problemSummary.trim()
            : null;
      if (!chiefComplaint) return;
      setConsultations((prev) =>
        prev.map((c) =>
          c.id === aiIntakeModalConsultation.id && !c.chiefComplaint?.trim()
            ? { ...c, chiefComplaint }
            : c,
        ),
      );
    },
    [aiIntakeModalConsultation],
  );

  void handleMarkComplete;
  void handleSaveVitals;

  const selectedDoctor = allDoctors.find((d) => d.id === selectedDoctorTab);
  const shouldShowQueueShimmer = isLoading && consultations.length === 0;
  const selectedDoctorColor = selectedDoctor
    ? doctorColors[allDoctors.indexOf(selectedDoctor) % doctorColors.length]
    : "var(--brand-primary)";
  const selectedDoctorStatus = selectedDoctor
    ? doctorStatusMap[selectedDoctor.id] || "available"
    : null;

  // ── Filter Panel (same pattern as TenantStaffPage — Card wrapper, flex-col md:flex-row) ──
  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        {/* Search */}
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search patient by name, token, ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>

        {/* Branch Filter */}
        <Select value={branchFilter} onValueChange={setBranchFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="All Branches" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Branches</SelectItem>
            {branches.map((branch) => (
              <SelectItem key={branch.id} value={branch.id}>
                {branch.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  // ── Header Actions (View toggle + Live badge + Clock — all in top bar) ──
  const headerActions = (
    <div className="flex items-center gap-2.5">
      <HeaderDatePicker date={selectedDate} onChange={setSelectedDate} />
      {/* View Toggle */}
      <div className="flex items-center gap-0.5 border border-gray-200 dark:border-zinc-800 rounded-lg p-0.5 bg-gray-50 dark:bg-zinc-900">
        {[
          { key: "card" as ViewMode, icon: LayoutGrid, title: "Cards" },
          { key: "list" as ViewMode, icon: List, title: "List" },
          { key: "combined" as ViewMode, icon: Rows3, title: "Combined" },
        ].map(({ key, icon: Icon, title }) => (
          <button
            key={key}
            onClick={() => setViewMode(key)}
            title={title}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              viewMode === key
                ? "bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm"
                : "text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </button>
        ))}
      </div>
      {/* Live Badge */}
      <button
        onClick={() => {
          setIsAutoRefresh(!isAutoRefresh);
          toast.info(
            isAutoRefresh
              ? "Auto-refresh paused"
              : "Auto-refresh resumed (every 5 seconds)",
          );
        }}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[0.6875rem] transition-colors border cursor-pointer ${
          isAutoRefresh
            ? "border-green-200 dark:border-green-800/50 bg-green-50 dark:bg-green-900/10 text-green-600 dark:text-green-400"
            : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-gray-500 dark:text-zinc-400"
        }`}
      >
        <span
          className={`relative flex h-2 w-2 ${isAutoRefresh ? "" : "opacity-40"}`}
        >
          {isAutoRefresh && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${isAutoRefresh ? "bg-green-500" : "bg-gray-400"}`}
          ></span>
        </span>
        {isAutoRefresh ? "Live 5s" : "Paused"}
      </button>
      {/* Waiting-room TV board: tokens and doctor names only. */}
      <button
        type="button"
        onClick={() =>
          window.open(
            buildTokenDisplayUrl(requestBranchId),
            "_blank",
            "noopener,noreferrer",
          )
        }
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[0.6875rem] transition-colors border cursor-pointer border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800"
        title="Open the waiting-room token display in a new tab"
      >
        <Monitor className="w-3.5 h-3.5" />
        Token display
      </button>
      <QueueClock />
    </div>
  );

  return (
    <>
      {/* ════ PageHeader — same pattern as ConsultationsListPage & Team ════ */}
      <PageHeader
        title="Queue & Tokens"
        breadcrumbs={[
          { label: "OPD", onClick: () => navigateTo("/opd/dashboard") },
          { label: "Queue & Tokens" },
        ]}
        actions={headerActions}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={async () => {
          setIsReloading(true);
          try {
            await loadQueue();
          } finally {
            setIsReloading(false);
          }
        }}
        isReloading={isReloading}
        description={`${globalStats.waiting} in queue · ${globalStats.inProgress} engaged · ${globalStats.completed} checked out`}
      />

      {/* ════ Stats Strip ════ */}
      {shouldShowQueueShimmer ? (
        <QueuePageShimmer />
      ) : (
        <>
          <div className="px-4 pt-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 xl:grid-cols-10 gap-3">
              {BOARD_STATUS_CARDS.map((card) => (
                <StatCard
                  key={card.label}
                  label={card.label}
                  value={boardCounts[card.count]}
                  icon={card.icon}
                  color={card.color}
                  bg={card.bg}
                  pulse={card.label === "Waiting" && boardCounts.waiting > 3}
                />
              ))}
              <StatCard
                label="Avg Wait"
                value={`${globalStats.avgWait}m`}
                icon={Timer}
                color={
                  globalStats.avgWait > 30
                    ? "text-red-500"
                    : globalStats.avgWait > 15
                      ? "text-amber-500"
                      : "text-[var(--brand-primary)]"
                }
                bg={
                  globalStats.avgWait > 30
                    ? "bg-red-50 dark:bg-red-900/10"
                    : "bg-gray-50 dark:bg-zinc-900"
                }
              />
              <StatCard
                label="Longest Wait"
                value={`${globalStats.longestWait}m`}
                icon={AlertTriangle}
                color={
                  globalStats.longestWait > 40
                    ? "text-red-500"
                    : "text-amber-500"
                }
                bg={
                  globalStats.longestWait > 40
                    ? "bg-red-50 dark:bg-red-900/10"
                    : "bg-amber-50 dark:bg-amber-900/10"
                }
                pulse={globalStats.longestWait > 40}
              />
              <StatCard
                label="Doctors"
                value={allDoctors.length}
                icon={Activity}
                color="text-[var(--brand-primary)]"
                bg="bg-[var(--brand-primary)]/5"
              />
            </div>
          </div>

          {/* ════ Doctor Tabs ════ */}
          <div className="px-4 pt-4">
            <div className="flex items-stretch gap-0 overflow-x-auto scrollbar-thin border-b border-gray-200 dark:border-zinc-800">
              {/* All Doctors Tab */}
              <button
                onClick={() => setSelectedDoctorTab("all")}
                className={`relative flex items-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap transition-colors shrink-0 border-b-2 cursor-pointer ${
                  selectedDoctorTab === "all"
                    ? "border-[var(--brand-primary)] text-gray-900 dark:text-white"
                    : "border-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300 hover:border-gray-300 dark:hover:border-zinc-600"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span
                  style={{
                    fontWeight: selectedDoctorTab === "all" ? 600 : 400,
                  }}
                >
                  All Doctors
                </span>
                <Badge
                  variant="outline"
                  className={`text-[0.5625rem] px-1.5 py-0 ${
                    selectedDoctorTab === "all"
                      ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/30"
                      : "bg-gray-100 dark:bg-zinc-800 text-gray-400 dark:text-zinc-500 border-gray-200 dark:border-zinc-700"
                  }`}
                >
                  {globalStats.total}
                </Badge>
              </button>

              {allDoctors.map((doc, idx) => {
                const docColor = doctorColors[idx % doctorColors.length];
                const docInitials = doc.name
                  .replace("Dr. ", "")
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2);
                const docStatus = doctorStatusMap[doc.id] || "available";
                const ds = doctorStats.get(doc.id);
                const isActive = selectedDoctorTab === doc.id;

                return (
                  <button
                    key={doc.id}
                    onClick={() => setSelectedDoctorTab(doc.id)}
                    className={`relative flex items-center gap-2 px-3.5 py-2.5 text-xs whitespace-nowrap transition-colors shrink-0 border-b-2 cursor-pointer ${
                      isActive
                        ? "text-gray-900 dark:text-white"
                        : "border-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300 hover:border-gray-300 dark:hover:border-zinc-600"
                    }`}
                    style={
                      isActive ? { borderBottomColor: docColor } : undefined
                    }
                  >
                    <div className="relative">
                      <Avatar className="h-6 w-6">
                        <AvatarFallback
                          className="text-white text-[0.5rem]"
                          style={{ backgroundColor: docColor, fontWeight: 600 }}
                        >
                          {docInitials}
                        </AvatarFallback>
                      </Avatar>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border-[1.5px] border-white dark:border-black ${
                          docStatus === "busy"
                            ? "bg-blue-500"
                            : docStatus === "break"
                              ? "bg-amber-500"
                              : "bg-green-500"
                        }`}
                      />
                    </div>
                    <span style={{ fontWeight: isActive ? 600 : 400 }}>
                      {doc.name}
                    </span>
                    <div className="flex items-center gap-1">
                      {(ds?.waiting ?? 0) > 0 && (
                        <Badge
                          variant="outline"
                          className="text-[0.5rem] px-1 py-0 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                        >
                          {ds!.waiting}
                        </Badge>
                      )}
                      {(ds?.inProgress ?? 0) > 0 && (
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-blue-500"></span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ════ Selected Doctor Info Bar ════ */}
          {selectedDoctor && (
            <div className="px-4 pt-3">
              <div
                className="flex items-center justify-between px-4 py-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50"
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: selectedDoctorColor,
                }}
              >
                <div className="flex items-center gap-3">
                  <div>
                    <p
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {selectedDoctor.name}
                    </p>
                    <div className="flex items-center gap-1.5 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                      <span>{selectedDoctor.department}</span>
                      <span className="text-gray-300 dark:text-zinc-600">
                        &middot;
                      </span>
                      <span>{selectedDoctor.branch}</span>
                      <span className="text-gray-300 dark:text-zinc-600">
                        &middot;
                      </span>
                      <span
                        className={`${selectedDoctorStatus === "busy" ? "text-blue-500" : selectedDoctorStatus === "break" ? "text-amber-500" : "text-green-500"}`}
                        style={{ fontWeight: 500 }}
                      >
                        {selectedDoctorStatus === "busy"
                          ? "With Patient"
                          : selectedDoctorStatus === "break"
                            ? "On Break"
                            : "Available"}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[0.6875rem] px-2.5 border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 gap-1.5"
                    onClick={() => handleCallNext(selectedDoctor.id)}
                  >
                    <PhoneCall className="w-3 h-3" />
                    Call Next
                  </Button>
                  {waitingList.length > 0 && (
                    <span className="hidden md:inline text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                      Next:{" "}
                      <span
                        style={{ fontWeight: 500 }}
                        className="text-gray-600 dark:text-zinc-300"
                      >
                        {waitingList[0].patientName}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ════ Queue Content ════ */}
          <div className="p-4">
            {activeList.length === 0 && completedList.length === 0 ? (
              <div className="py-16 text-center border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950">
                <ClipboardList className="w-12 h-12 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
                <p className="text-gray-400 dark:text-zinc-500">
                  {isDoctorUser
                    ? "No appointments in your queue"
                    : "No consultations found"}
                </p>
                <p className="text-[0.6875rem] text-gray-300 dark:text-zinc-600 mt-1">
                  {isDoctorUser
                    ? `Selected date: ${queueDate}`
                    : "Try adjusting filters or select a different doctor"}
                </p>
              </div>
            ) : viewMode === "combined" ? (
              /* ── COMBINED VIEW ── */
              <CombinedView
                activeList={activeList}
                completedList={completedList}
                showDoctor={selectedDoctorTab === "all"}
                showCompleted={showCompleted}
                setShowCompleted={setShowCompleted}
                onCheckIn={canUpdateQueueStatus ? handleCheckIn : undefined}
                onCallPatient={handleCallPatient}
                onSendToDoctor={canUpdateQueueStatus ? handleSendToDoctor : undefined}
                onMarkComplete={
                  canUpdateQueueStatus ? handleMarkCompleteApi : undefined
                }
                onNoShowDialog={canUpdateQueueStatus ? setNoShowDialog : undefined}
                onCancel={canUpdateQueueStatus ? setCancelDialog : undefined}
                onView={viewConsultation}
                onRecordVitals={
                  canRecordVitals
                    ? (c) => setVitalsModalConsultation(c)
                    : undefined
                }
                onRecordAiIntake={
                  canOpenConsultationRecord
                    ? (c) => setAiIntakeModalConsultation(c)
                    : undefined
                }
                onUploadDocument={
                  canUploadPatientDocuments
                    ? (c) => setDocumentUploadConsultation(c)
                    : undefined
                }
              />
            ) : (
              /* ── CARD / LIST VIEWS ── */
              <>
                {/* Now Serving */}
                {nowServingList.length > 0 && (
                  <div className="mb-4">
                    <div
                      className="text-[0.6875rem] text-blue-600 dark:text-blue-400 mb-2 flex items-center gap-1.5"
                      style={{ fontWeight: 600, letterSpacing: "0.03em" }}
                    >
                      <Activity className="w-3.5 h-3.5" />
                      NOW SERVING ({nowServingList.length})
                    </div>
                    {viewMode === "card" ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {nowServingList.map((c) => (
                          <NowServingCard
                            key={c.id}
                            consultation={c}
                            showDoctor={selectedDoctorTab === "all"}
                            onComplete={
                              canUpdateQueueStatus
                                ? () => handleMarkCompleteApi(c.id)
                                : undefined
                            }
                            onView={
                              viewConsultation
                                ? () => viewConsultation(c.id)
                                : undefined
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="border border-blue-200 dark:border-blue-800/50 rounded-lg overflow-hidden bg-blue-50/30 dark:bg-blue-900/5">
                        <table className="w-full">
                          <tbody>
                            {nowServingList.map((c) => (
                              <PatientListRow
                                key={c.id}
                                consultation={c}
                                showDoctor={selectedDoctorTab === "all"}
                                rowBg="bg-transparent"
                                onCheckIn={
                                  canUpdateQueueStatus
                                    ? () => handleCheckIn(c.id)
                                    : undefined
                                }
                                onCall={() => handleCallPatient(c.id)}
                                onSendToDoctor={
                                  canUpdateQueueStatus
                                    ? () => handleSendToDoctor(c.id)
                                    : undefined
                                }
                                onMarkComplete={
                                  canUpdateQueueStatus
                                    ? () => handleMarkCompleteApi(c.id)
                                    : undefined
                                }
                                onNoShow={
                                  canUpdateQueueStatus ? () => setNoShowDialog(c) : undefined
                                }
                                onCancel={
                                  canUpdateQueueStatus ? () => setCancelDialog(c) : undefined
                                }
                                onView={
                                  viewConsultation
                                    ? () => viewConsultation(c.id)
                                    : undefined
                                }
                                onUploadDocument={
                                  canUploadPatientDocuments
                                    ? () => setDocumentUploadConsultation(c)
                                    : undefined
                                }
                              />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Waiting Queue */}
                {waitingList.length > 0 && (
                  <div className="mb-4">
                    <div
                      className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-2 flex items-center gap-1.5"
                      style={{ fontWeight: 600, letterSpacing: "0.03em" }}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      IN QUEUE ({waitingList.length})
                      <span
                        className="text-gray-400 dark:text-zinc-500"
                        style={{ fontWeight: 500, letterSpacing: 0 }}
                      >
                        ·{" "}
                        {
                          waitingList.filter((c) =>
                            NOT_ARRIVED_STATUSES.has(c.status),
                          ).length
                        }{" "}
                        scheduled ·{" "}
                        {
                          waitingList.filter((c) => c.status === "Checked-In")
                            .length
                        }{" "}
                        waiting
                      </span>
                    </div>
                    {viewMode === "card" ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {waitingList.map((c, idx) => (
                          <PatientCard
                            key={c.id}
                            consultation={c}
                            position={idx + 1}
                            showDoctor={selectedDoctorTab === "all"}
                            onCheckIn={
                              canUpdateQueueStatus ? () => handleCheckIn(c.id) : undefined
                            }
                            onCall={() => handleCallPatient(c.id)}
                            onSendToDoctor={
                              canUpdateQueueStatus
                                ? () => handleSendToDoctor(c.id)
                                : undefined
                            }
                            onNoShow={
                              canUpdateQueueStatus ? () => setNoShowDialog(c) : undefined
                            }
                            onCancel={
                              canUpdateQueueStatus ? () => setCancelDialog(c) : undefined
                            }
                            onView={
                              viewConsultation
                                ? () => viewConsultation(c.id)
                                : undefined
                            }
                            onRecordVitals={
                              canRecordVitals
                                ? () => setVitalsModalConsultation(c)
                                : undefined
                            }
                            onRecordAiIntake={
                              canOpenConsultationRecord
                                ? () => setAiIntakeModalConsultation(c)
                                : undefined
                            }
                            onUploadDocument={
                              canUploadPatientDocuments
                                ? () => setDocumentUploadConsultation(c)
                                : undefined
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden bg-white dark:bg-zinc-950">
                        <table className="w-full">
                          <thead className="bg-gray-50 dark:bg-zinc-900/80">
                            <tr className="border-b border-gray-200 dark:border-zinc-800">
                              <th
                                className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider w-8"
                                style={{ fontWeight: 500 }}
                              >
                                #
                              </th>
                              <th
                                className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                style={{ fontWeight: 500 }}
                              >
                                Token
                              </th>
                              <th
                                className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                style={{ fontWeight: 500 }}
                              >
                                Patient
                              </th>
                              {selectedDoctorTab === "all" && (
                                <th
                                  className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                  style={{ fontWeight: 500 }}
                                >
                                  Doctor
                                </th>
                              )}
                              <th
                                className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                style={{ fontWeight: 500 }}
                              >
                                Type
                              </th>
                              <th
                                className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                style={{ fontWeight: 500 }}
                              >
                                Wait
                              </th>
                              <th
                                className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                style={{ fontWeight: 500 }}
                              >
                                Status
                              </th>
                              <th
                                className="text-right py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                                style={{ fontWeight: 500 }}
                              >
                                Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {waitingList.map((c, idx) => (
                              <PatientListRow
                                key={c.id}
                                consultation={c}
                                position={idx + 1}
                                showDoctor={selectedDoctorTab === "all"}
                                onCheckIn={
                                  canUpdateQueueStatus
                                    ? () => handleCheckIn(c.id)
                                    : undefined
                                }
                                onCall={() => handleCallPatient(c.id)}
                                onSendToDoctor={
                                  canUpdateQueueStatus
                                    ? () => handleSendToDoctor(c.id)
                                    : undefined
                                }
                                onMarkComplete={
                                  canUpdateQueueStatus
                                    ? () => handleMarkCompleteApi(c.id)
                                    : undefined
                                }
                                onNoShow={
                                  canUpdateQueueStatus ? () => setNoShowDialog(c) : undefined
                                }
                                onCancel={
                                  canUpdateQueueStatus ? () => setCancelDialog(c) : undefined
                                }
                                onView={
                                  viewConsultation
                                    ? () => viewConsultation(c.id)
                                    : undefined
                                }
                                onRecordVitals={
                                  canRecordVitals
                                    ? () => setVitalsModalConsultation(c)
                                    : undefined
                                }
                                onRecordAiIntake={
                                  canOpenConsultationRecord
                                    ? () => setAiIntakeModalConsultation(c)
                                    : undefined
                                }
                                onUploadDocument={
                                  canUploadPatientDocuments
                                    ? () => setDocumentUploadConsultation(c)
                                    : undefined
                                }
                              />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Empty active */}
                {activeList.length === 0 && completedList.length > 0 && (
                  <div className="py-10 text-center mb-4">
                    <CheckCircle className="w-10 h-10 text-green-200 dark:text-green-900 mx-auto mb-2" />
                    <p className="text-sm text-gray-400 dark:text-zinc-500">
                      All patients seen! Queue is clear.
                    </p>
                  </div>
                )}

                {/* Completed Fold */}
                {completedList.length > 0 && (
                  <CompletedSection
                    completedList={completedList}
                    showCompleted={showCompleted}
                    setShowCompleted={setShowCompleted}
                    viewMode={viewMode}
                    showDoctor={selectedDoctorTab === "all"}
                    onView={viewConsultation}
                  />
                )}
              </>
            )}
          </div>

          {/* ── Cancel Dialog ── */}
        </>
      )}

      <Dialog
        open={!!cancelDialog}
        onOpenChange={(open) => {
          if (!open) closeCancelDialog();
        }}
      >
        <DialogContent className="bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Cancel Consultation
            </DialogTitle>
            <DialogDescription>
              Cancel consultation for{" "}
              <span style={{ fontWeight: 600 }}>
                {cancelDialog?.patientName}
              </span>{" "}
              ({cancelDialog?.tokenNo})? The reason is kept on the appointment.
            </DialogDescription>
          </DialogHeader>
          <AppointmentDropReasonField
            idPrefix="queue-cancel"
            status="Cancelled"
            option={dropReasonOption}
            other={dropReasonOther}
            onOptionChange={setDropReasonOption}
            onOtherChange={setDropReasonOther}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeCancelDialog}
              className="border-gray-200 dark:border-zinc-700"
            >
              Keep in Queue
            </Button>
            <Button
              variant="destructive"
              onClick={confirmCancel}
              disabled={!dropReason}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <XCircle className="w-4 h-4 mr-1.5" />
              Cancel Consultation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── No-Show Dialog ── */}
      <Dialog
        open={!!noShowDialog}
        onOpenChange={(open) => {
          if (!open) closeNoShowDialog();
        }}
      >
        <DialogContent className="bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Ban className="w-5 h-5 text-white" />
              Mark Not Available
            </DialogTitle>
            <DialogDescription>
              Mark{" "}
              <span style={{ fontWeight: 600 }}>
                {noShowDialog?.patientName}
              </span>{" "}
              ({noShowDialog?.tokenNo}) as not available? The reason is kept on the
              appointment.
            </DialogDescription>
          </DialogHeader>
          <AppointmentDropReasonField
            idPrefix="queue-no-show"
            status="Not Available"
            option={dropReasonOption}
            other={dropReasonOther}
            onOptionChange={setDropReasonOption}
            onOtherChange={setDropReasonOther}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeNoShowDialog}
              className="border-gray-200 dark:border-zinc-700"
            >
              Cancel
            </Button>
            <Button
              onClick={handleMarkNoShow}
              disabled={!dropReason}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              <Ban className="w-4 h-4 mr-1.5" />
              Mark Not Available
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Vitals Entry Modal ── */}

      <Dialog
        open={!!unpaidStartDialog}
        onOpenChange={(open) => {
          if (!open && !isSubmittingUnpaidStart) {
            setUnpaidStartDialog(null);
            setUnpaidStartReasonOption("");
            setUnpaidStartReasonOther("");
          }
        }}
      >
        <DialogContent className="bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Start Consultation Without Payment
            </DialogTitle>
            <DialogDescription>
              Invoice is unpaid for{" "}
              <span style={{ fontWeight: 600 }}>
                {unpaidStartDialog?.consultation.patientName}
              </span>
              . Enter reason to continue.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              Reason <span className="text-red-500">*</span>
            </p>
            <Select
              value={unpaidStartReasonOption}
              onValueChange={setUnpaidStartReasonOption}
              disabled={isSubmittingUnpaidStart}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select reason" />
              </SelectTrigger>
              <SelectContent>
                {unpaidStartReasonOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option === "other" ? "Other" : option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {unpaidStartReasonOption === "other" && (
              <Textarea
                value={unpaidStartReasonOther}
                onChange={(event) =>
                  setUnpaidStartReasonOther(event.target.value)
                }
                placeholder="Enter custom reason"
                rows={3}
                disabled={isSubmittingUnpaidStart}
                className="resize-none"
              />
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setUnpaidStartDialog(null);
                setUnpaidStartReasonOption("");
                setUnpaidStartReasonOther("");
              }}
              className="border-gray-200 dark:border-zinc-700"
              disabled={isSubmittingUnpaidStart}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleConfirmStartUnpaid()}
              className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
              disabled={
                isSubmittingUnpaidStart ||
                !unpaidStartReasonOption ||
                (unpaidStartReasonOption === "other" &&
                  !unpaidStartReasonOther.trim())
              }
            >
              {isSubmittingUnpaidStart
                ? "Starting..."
                : "Proceed Without Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <VitalsEntryModal
        isOpen={!!vitalsModalConsultation}
        onClose={() => setVitalsModalConsultation(null)}
        onSave={handleSaveVitalsApi}
        patientName={vitalsModalConsultation?.patientName || ""}
        patientId={vitalsModalConsultation?.patientId || ""}
        tokenNo={vitalsModalConsultation?.tokenNo || ""}
        existingVitals={buildExistingVitals(
          vitalsModalConsultation?.vitals ?? null,
        )}
        previousVitals={previousVitals}
      />
      <AiPrePrescriptionIntakeModal
        isOpen={!!aiIntakeModalConsultation}
        onClose={() => setAiIntakeModalConsultation(null)}
        appointmentId={aiIntakeModalConsultation?.id ?? null}
        patientName={aiIntakeModalConsultation?.patientName || ""}
        patientId={aiIntakeModalConsultation?.patientId || ""}
        tokenNo={aiIntakeModalConsultation?.tokenNo || ""}
        onProcessed={handleAiIntakeProcessed}
      />
      {documentUploadConsultation ? (
        <QueueDocumentUploadModal
          open
          onClose={() => setDocumentUploadConsultation(null)}
          patientId={documentUploadConsultation.patientId}
          patientName={documentUploadConsultation.patientName}
          tokenNo={documentUploadConsultation.tokenNo}
          appointmentId={documentUploadConsultation.id}
        />
      ) : null}
    </>
  );
}

// ════════════════════════════════════════════════════════
// COMBINED VIEW — Unified stream of all patients
// ════════════════════════════════════════════════════════
function QueuePageShimmer() {
  return (
    <div className="px-4 pb-4 pt-4 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div
            key={`queue-kpi-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-7 w-7 rounded-md" />
            </div>
            <Skeleton className="h-6 w-12" />
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
        <div className="flex items-center gap-2 overflow-hidden">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton
              key={`queue-tab-shimmer-${idx}`}
              className="h-8 w-28 shrink-0 rounded-md"
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={`queue-card-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <Skeleton className="h-7 w-7 rounded-full shrink-0" />
              <div className="w-full space-y-2">
                <Skeleton className="h-3.5 w-36" />
                <Skeleton className="h-2.5 w-24" />
                <Skeleton className="h-2.5 w-full" />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Skeleton className="h-6 w-20 rounded-md" />
              <div className="flex items-center gap-1.5">
                <Skeleton className="h-6 w-6 rounded-md" />
                <Skeleton className="h-6 w-6 rounded-md" />
                <Skeleton className="h-6 w-6 rounded-md" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CombinedView({
  activeList,
  completedList,
  showDoctor,
  showCompleted,
  setShowCompleted,
  onCheckIn,
  onCallPatient,
  onSendToDoctor,
  onMarkComplete,
  onNoShowDialog,
  onCancel,
  onView,
  onRecordVitals,
  onRecordAiIntake,
  onUploadDocument,
}: {
  activeList: Consultation[];
  completedList: Consultation[];
  showDoctor: boolean;
  showCompleted: boolean;
  setShowCompleted: (v: boolean) => void;
  onCheckIn?: (id: string) => void;
  onCallPatient: (id: string) => void;
  onSendToDoctor?: (id: string) => void;
  onMarkComplete?: (id: string) => void;
  onNoShowDialog?: (c: Consultation) => void;
  onCancel?: (c: Consultation) => void;
  onView?: (id: string) => void;
  onRecordVitals?: (c: Consultation) => void;
  onRecordAiIntake?: (c: Consultation) => void;
  onUploadDocument?: (c: Consultation) => void;
}) {
  return (
    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden bg-white dark:bg-zinc-950">
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900/80">
          <tr className="border-b border-gray-200 dark:border-zinc-800">
            <th
              className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider w-8"
              style={{ fontWeight: 500 }}
            >
              #
            </th>
            <th
              className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              Token
            </th>
            <th
              className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              Patient
            </th>
            {showDoctor && (
              <th
                className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                style={{ fontWeight: 500 }}
              >
                Doctor
              </th>
            )}
            <th
              className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              Type
            </th>
            <th
              className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              Wait
            </th>
            <th
              className="text-left py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              Status
            </th>
            <th
              className="text-right py-2.5 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {activeList.length > 0 ? (
            activeList.map((c, idx) => {
              const isInProgress = c.status === "In-Progress";
              const inProgressBefore = activeList.filter(
                (x, i) => i < idx && x.status === "In-Progress",
              ).length;
              return (
                <PatientListRow
                  key={c.id}
                  consultation={c}
                  position={
                    isInProgress ? undefined : idx + 1 - inProgressBefore
                  }
                  showDoctor={showDoctor}
                  rowBg={
                    isInProgress
                      ? "bg-blue-50/40 dark:bg-blue-900/5 hover:bg-blue-50/60 dark:hover:bg-blue-900/10"
                      : undefined
                  }
                  onCheckIn={onCheckIn ? () => onCheckIn(c.id) : undefined}
                  onCall={() => onCallPatient(c.id)}
                  onSendToDoctor={
                    onSendToDoctor ? () => onSendToDoctor(c.id) : undefined
                  }
                  onMarkComplete={
                    onMarkComplete ? () => onMarkComplete(c.id) : undefined
                  }
                  onNoShow={onNoShowDialog ? () => onNoShowDialog(c) : undefined}
                  onCancel={onCancel ? () => onCancel(c) : undefined}
                  onView={onView ? () => onView(c.id) : undefined}
                  onRecordVitals={
                    onRecordVitals ? () => onRecordVitals(c) : undefined
                  }
                  onRecordAiIntake={
                    onRecordAiIntake ? () => onRecordAiIntake(c) : undefined
                  }
                  onUploadDocument={
                    onUploadDocument ? () => onUploadDocument(c) : undefined
                  }
                />
              );
            })
          ) : (
            <tr>
              <td
                colSpan={showDoctor ? 8 : 7}
                className="py-12 text-center text-gray-400 dark:text-zinc-500"
              >
                <CheckCircle className="w-8 h-8 mx-auto mb-2 text-green-200 dark:text-green-900" />
                No patients in active queue
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* Completed Fold */}
      {completedList.length > 0 && (
        <div className="border-t border-gray-200 dark:border-zinc-800">
          <button
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs text-gray-400 dark:text-zinc-500 hover:bg-gray-50 dark:hover:bg-zinc-900/30 transition-colors cursor-pointer"
            onClick={() => setShowCompleted(!showCompleted)}
          >
            <span
              className="flex items-center gap-1.5"
              style={{ fontWeight: 600 }}
            >
              <CheckCircle className="w-3.5 h-3.5 text-green-400" />
              CHECKED OUT ({completedList.length})
            </span>
            {showCompleted ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          {showCompleted && (
            <div className="px-4 pb-3 space-y-0.5 pt-1">
              {completedList.map((c) => (
                <CompletedMiniRow
                  key={c.id}
                  consultation={c}
                  showDoctor={showDoctor}
                  onView={onView ? () => onView(c.id) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════
// COMPLETED SECTION (for card/list views)
// ════════════════════════════════════════════════════════
function CompletedSection({
  completedList,
  showCompleted,
  setShowCompleted,
  viewMode,
  showDoctor,
  onView,
}: {
  completedList: Consultation[];
  showCompleted: boolean;
  setShowCompleted: (v: boolean) => void;
  viewMode: ViewMode;
  showDoctor: boolean;
  onView?: (id: string) => void;
}) {
  return (
    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-4 py-2.5 text-xs text-gray-400 dark:text-zinc-500 hover:bg-gray-50 dark:hover:bg-zinc-900/30 transition-colors cursor-pointer"
        onClick={() => setShowCompleted(!showCompleted)}
      >
        <span className="flex items-center gap-1.5" style={{ fontWeight: 600 }}>
          <CheckCircle className="w-3.5 h-3.5 text-green-400" />
          CHECKED OUT ({completedList.length})
        </span>
        {showCompleted ? (
          <ChevronUp className="w-3.5 h-3.5" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5" />
        )}
      </button>
      {showCompleted && (
        <div className="border-t border-gray-100 dark:border-zinc-800">
          {viewMode === "card" ? (
            <div className="p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {completedList.map((c) => (
                <CompletedCard
                  key={c.id}
                  consultation={c}
                  showDoctor={showDoctor}
                  onView={onView ? () => onView(c.id) : undefined}
                />
              ))}
            </div>
          ) : (
            <div className="px-4 pb-3 space-y-0.5 pt-2">
              {completedList.map((c) => (
                <CompletedMiniRow
                  key={c.id}
                  consultation={c}
                  showDoctor={showDoctor}
                  onView={onView ? () => onView(c.id) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════
// LIVE CLOCK
// ═════════════════════════════════════��══════════════════
function QueueClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="hidden md:flex items-center gap-1.5 text-[0.6875rem] text-gray-400 dark:text-zinc-500 px-2 py-1 rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <Clock className="w-3 h-3" />
      <span style={{ fontVariantNumeric: "tabular-nums" }}>
        {now
          .toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
          })
          .toUpperCase()}
      </span>
    </div>
  );
}

// ════════════════════════════════════════════════════════
// STAT CARD (same pattern as ConsultationsListPage)
// ════════════════════════════════════════════════════════
function StatCard({
  label,
  value,
  icon: Icon,
  color,
  bg,
  pulse,
}: {
  label: string;
  value: number | string;
  icon: any;
  color: string;
  bg: string;
  pulse?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 ${bg}`}
    >
      <div
        className={`w-9 h-9 rounded-lg flex items-center justify-center ${bg} relative`}
      >
        <Icon className={`w-4.5 h-4.5 ${color}`} />
        {pulse && (
          <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
          </span>
        )}
      </div>
      <div>
        <p
          className="text-lg text-gray-900 dark:text-white"
          style={{ fontWeight: 700 }}
        >
          {value}
        </p>
        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{label}</p>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════
// NOW SERVING CARD
// ════════════════════════════════════════════════════════
function NowServingCard({
  consultation: c,
  showDoctor,
  onComplete,
  onView,
}: {
  consultation: Consultation;
  showDoctor: boolean;
  onComplete?: () => void;
  onView?: () => void;
}) {
  const initials = c.patientName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);
  return (
    <div className="rounded-lg border border-blue-200 dark:border-blue-800/50 bg-blue-50/60 dark:bg-blue-900/10 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Avatar className="h-10 w-10">
              <AvatarFallback
                className="text-white text-[0.6875rem]"
                style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
              >
                {initials}
              </AvatarFallback>
            </Avatar>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500 border-2 border-blue-50 dark:border-zinc-950"></span>
            </span>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {c.patientName}
              </span>
              {c.mode === "Video" && (
                <Video className="w-3 h-3 text-[var(--brand-primary)]" />
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[0.625rem] text-gray-500 dark:text-zinc-400">
              <span
                className="text-blue-600 dark:text-blue-400"
                style={{ fontWeight: 600 }}
              >
                {c.tokenNo}
              </span>
              <span>&middot;</span>
              <span>
                {c.patientAge}y/{c.patientGender.charAt(0)}
              </span>
              <span>&middot;</span>
              <span>{c.type}</span>
            </div>
            {showDoctor && (
              <p className="text-[0.625rem] text-blue-500/70 dark:text-blue-400/60 mt-0.5">
                {c.doctorName}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge
            variant="outline"
            className="text-[0.5625rem] px-1.5 py-0 bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
          >
            <span className="w-1.5 h-1.5 rounded-full mr-0.5 bg-blue-500 animate-pulse"></span>
            In Session
          </Badge>
          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
            Since {c.startTime}
          </span>
        </div>
      </div>
      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-2 truncate">
        {c.chiefComplaint}
      </p>
      <div className="flex items-center gap-1.5 mt-2.5">
        {onComplete ? (
          <Button
            size="sm"
            className="h-6 text-[0.625rem] px-2.5 bg-green-600 hover:bg-green-700 text-white gap-1"
            onClick={onComplete}
          >
            <CheckCircle className="w-2.5 h-2.5" />
            Mark Complete
          </Button>
        ) : null}
        {onView ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 text-[0.625rem] px-2 text-gray-500 dark:text-zinc-400 gap-1"
            onClick={onView}
          >
            <Eye className="w-2.5 h-2.5" />
            View
          </Button>
        ) : null}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════
// PATIENT CARD (waiting/checked-in)
// ════════════════════════════════════════════════════════
function PatientCard({
  consultation: c,
  position,
  showDoctor,
  onCheckIn,
  onCall,
  onSendToDoctor,
  onNoShow,
  onCancel,
  onView,
  onRecordVitals,
  onRecordAiIntake,
  onUploadDocument,
}: {
  consultation: Consultation;
  position: number;
  showDoctor: boolean;
  onCheckIn?: () => void;
  onCall: () => void;
  onSendToDoctor?: () => void;
  onNoShow?: () => void;
  onCancel?: () => void;
  onView?: () => void;
  onRecordVitals?: () => void;
  onRecordAiIntake?: () => void;
  /** Upload a signed paper — mainly the consent form — for this visit. */
  onUploadDocument?: () => void;
}) {
  const sc = statusConfig[c.status] || statusConfig.Scheduled;
  const wt = getConsultationWaitMinutes(c);
  const tc = typeConfig[c.type] || typeConfig["New Visit"];
  const isUrgent = c.type === "Emergency";
  const isCheckedIn = c.status === "Checked-In";
  const isLongWait = wt > 30;

  return (
    <div
      className={`rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5 hover:shadow-sm transition-shadow ${isUrgent ? "ring-1 ring-red-200 dark:ring-red-800/50 bg-red-50/20 dark:bg-red-900/5" : ""}`}
    >
      <div className="flex items-start gap-2.5">
        <div
          className={`w-7 h-7 rounded-full flex items-center justify-center text-[0.6875rem] shrink-0 ${
            isCheckedIn
              ? "bg-teal-100 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400"
              : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
          }`}
          style={{ fontWeight: 700 }}
        >
          {position}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="text-xs text-gray-900 dark:text-white truncate"
                  style={{ fontWeight: 600 }}
                >
                  {c.patientName}
                </span>
                <AwaitingPaymentChip consultation={c} />
                <PaidChip consultation={c} />
                {isUrgent && (
                  <Badge
                    variant="outline"
                    className="text-[0.5rem] px-1 py-0 bg-red-500/10 text-red-500 border-red-200 dark:border-red-800"
                  >
                    <Zap className="w-2 h-2 mr-0.5" />
                    URGENT
                  </Badge>
                )}
                {c.mode === "Video" && (
                  <Video className="w-3 h-3 text-[var(--brand-primary)] shrink-0" />
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                <span
                  className="text-gray-600 dark:text-zinc-300"
                  style={{ fontWeight: 500 }}
                >
                  {c.tokenNo}
                </span>
                <span>&middot;</span>
                <span>
                  {c.patientAge}y/{c.patientGender.charAt(0)}
                </span>
                <span>&middot;</span>
                <Badge
                  variant="outline"
                  className={`text-[0.5rem] px-1 py-0 ${tc.bg} border-transparent`}
                >
                  {c.type}
                </Badge>
              </div>
              {showDoctor && (
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                  <Stethoscope className="w-2.5 h-2.5 inline mr-0.5 -mt-0.5" />
                  {c.doctorName}
                </p>
              )}
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <div
                className={`text-xs ${isLongWait ? "text-red-500" : wt > 15 ? "text-amber-500" : "text-gray-500 dark:text-zinc-400"}`}
                style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}
              >
                {wt > 0 ? `${wt}m` : "—"}
                {isLongWait && (
                  <AlertTriangle className="w-2.5 h-2.5 inline ml-0.5 -mt-0.5" />
                )}
              </div>
              <Badge
                variant="outline"
                className={`text-[0.5625rem] px-1.5 py-0 ${sc.bg} ${sc.text}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full mr-0.5 ${sc.dotColor}`}
                ></span>
                {sc.label}
              </Badge>
            </div>
          </div>
          <div className="flex items-center gap-2 mt-1.5">
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate flex-1">
              {c.chiefComplaint}
            </p>
            {QUEUE_SHOWS_VITALS ? (
              <VitalsSummaryBadge vitals={c.vitals} compact />
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-gray-100 dark:border-zinc-800/60">
        {onCheckIn && NOT_ARRIVED_STATUSES.has(c.status) && (
          <Button
            size="sm"
            className="h-6 text-[0.625rem] px-2 gap-1 bg-teal-600 hover:bg-teal-700 text-white"
            onClick={onCheckIn}
          >
            <UserCheck className="w-2.5 h-2.5" />
            Check-In
          </Button>
        )}
        {onSendToDoctor && isCheckedIn && (
          <Button
            size="sm"
            className="h-6 text-[0.625rem] px-2 gap-1"
            style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.opacity = "0.9";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.opacity = "1";
            }}
            onClick={onSendToDoctor}
            disabled={isAwaitingOnlinePaymentBooking(c)}
            title={
              isAwaitingOnlinePaymentBooking(c)
                ? AWAITING_PAYMENT_START_BLOCKED_MESSAGE
                : undefined
            }
          >
            <ArrowRight className="w-2.5 h-2.5" />
            Send to Doctor
          </Button>
        )}
        {onRecordVitals && (
          <Button
            variant="outline"
            size="sm"
            className="h-6 text-[0.625rem] px-2 gap-1 border-gray-200 dark:border-zinc-700"
            onClick={onRecordVitals}
          >
            <Activity className="w-2.5 h-2.5" />
            {c.vitals ? "Edit Vitals" : "Vitals"}
          </Button>
        )}
        {onRecordAiIntake && (
          <Button
            variant="outline"
            size="sm"
            className="h-6 text-[0.625rem] px-2 gap-1 border-gray-200 dark:border-zinc-700"
            onClick={onRecordAiIntake}
          >
            <Brain className="w-2.5 h-2.5" />
            AI Intake
          </Button>
        )}
        {onUploadDocument && (
          <Button
            variant="outline"
            size="sm"
            className="h-6 w-6 p-0 border-gray-200 dark:border-zinc-700"
            onClick={onUploadDocument}
            title="Upload document (consent form)"
            aria-label="Upload document"
          >
            <FileUp className="w-3 h-3" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-6 text-[0.625rem] px-2 text-gray-500 dark:text-zinc-400 gap-1"
          onClick={onCall}
        >
          <PhoneCall className="w-2.5 h-2.5" />
          Call
        </Button>
        {onView || onNoShow || onCancel ? (
        <div className="ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-gray-400 dark:text-zinc-500"
              >
                <MoreHorizontal className="w-3 h-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-40 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
            >
              {onView ? (
                <>
                  <DropdownMenuItem
                    className="text-xs text-gray-700 dark:text-zinc-300 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onView();
                    }}
                  >
                    <Eye className="w-3.5 h-3.5 mr-2" />
                    View Details
                  </DropdownMenuItem>
                  {onNoShow || onCancel ? (
                    <DropdownMenuSeparator className="bg-gray-100 dark:bg-zinc-800" />
                  ) : null}
                </>
              ) : null}
              {onNoShow ? (
                <DropdownMenuItem
                  className="text-xs text-amber-600 dark:text-amber-400 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNoShow();
                  }}
                >
                  <Ban className="w-3.5 h-3.5 mr-2" />
                  Not Available
                </DropdownMenuItem>
              ) : null}
              {onCancel ? (
                <DropdownMenuItem
                  className="text-xs text-red-500 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancel();
                  }}
                >
                  <XCircle className="w-3.5 h-3.5 mr-2" />
                  Cancel
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        ) : null}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════
// PATIENT LIST ROW
// ════════════════════════════════════════════════════════
function PatientListRow({
  consultation: c,
  position,
  showDoctor,
  rowBg,
  onCheckIn,
  onCall,
  onSendToDoctor,
  onMarkComplete,
  onNoShow,
  onCancel,
  onView,
  onRecordVitals,
  onRecordAiIntake,
  onUploadDocument,
}: {
  consultation: Consultation;
  position?: number;
  showDoctor: boolean;
  rowBg?: string;
  onCheckIn?: () => void;
  onCall: () => void;
  onSendToDoctor?: () => void;
  onMarkComplete?: () => void;
  onNoShow?: () => void;
  onCancel?: () => void;
  onView?: () => void;
  onRecordVitals?: () => void;
  onRecordAiIntake?: () => void;
  /** Upload a signed paper — mainly the consent form — for this visit. */
  onUploadDocument?: () => void;
}) {
  const initials = c.patientName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);
  const sc = statusConfig[c.status] || statusConfig.Scheduled;
  const tc = typeConfig[c.type] || typeConfig["New Visit"];
  const wt = getConsultationWaitMinutes(c);
  const isLongWait = wt > 30;
  const isUrgent = c.type === "Emergency";
  const isInProgress = c.status === "In-Progress";
  const isCheckedIn = c.status === "Checked-In";

  return (
    <tr
      className={`border-b border-gray-100 dark:border-zinc-800/60 last:border-b-0 transition-colors ${
        rowBg ??
        (isUrgent
          ? "bg-red-50/30 dark:bg-red-900/5 hover:bg-red-50/50"
          : "hover:bg-gray-50 dark:hover:bg-zinc-900/40")
      }`}
    >
      <td className="py-2.5 px-3">
        {position !== undefined ? (
          <span
            className={`text-[0.625rem] w-5 h-5 rounded-full inline-flex items-center justify-center ${
              isCheckedIn
                ? "bg-teal-100 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400"
                : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
            }`}
            style={{ fontWeight: 700 }}
          >
            {position}
          </span>
        ) : (
          <span className="relative flex h-2 w-2 mx-auto">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
          </span>
        )}
      </td>
      <td className="py-2.5 px-3">
        <span
          className="text-xs text-gray-600 dark:text-zinc-300"
          style={{ fontWeight: 600 }}
        >
          {c.tokenNo}
        </span>
      </td>
      <td className="py-2.5 px-3">
        <div className="flex items-center gap-2">
          <Avatar className="h-7 w-7 shrink-0">
            <AvatarFallback
              className="text-white text-[0.5625rem]"
              style={{
                backgroundColor: "var(--brand-primary)",
                fontWeight: 600,
              }}
            >
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <p
                className="text-xs text-gray-900 dark:text-white whitespace-nowrap"
                style={{ fontWeight: 500 }}
              >
                {c.patientName}
              </p>
              <AwaitingPaymentChip consultation={c} />
              <PaidChip consultation={c} />
              {isUrgent && (
                <Zap className="w-2.5 h-2.5 text-red-500 shrink-0" />
              )}
              {c.mode === "Video" && (
                <Video className="w-2.5 h-2.5 text-[var(--brand-primary)] shrink-0" />
              )}
            </div>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {c.patientAge}y/{c.patientGender.charAt(0)}
            </p>
          </div>
        </div>
      </td>
      {showDoctor && (
        <td className="py-2.5 px-3">
          <p
            className="text-xs text-gray-700 dark:text-zinc-300 whitespace-nowrap"
            style={{ fontWeight: 500 }}
          >
            {c.doctorName}
          </p>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
            {c.department}
          </p>
        </td>
      )}
      <td className="py-2.5 px-3">
        <Badge
          variant="outline"
          className={`text-[0.5625rem] px-1.5 py-0 ${tc.bg} border-transparent`}
        >
          {c.type}
        </Badge>
      </td>
      <td className="py-2.5 px-3">
        <span
          className={`text-xs ${
            isInProgress
              ? "text-blue-500"
              : isLongWait
                ? "text-red-500"
                : wt > 15
                  ? "text-amber-500"
                  : "text-gray-500 dark:text-zinc-400"
          }`}
          style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
        >
          {isInProgress ? (
            <span className="flex items-center gap-1">
              <Activity className="w-3 h-3" />
              Active
            </span>
          ) : wt > 0 ? (
            <>
              {wt}m
              {isLongWait && (
                <AlertTriangle className="w-2.5 h-2.5 inline ml-0.5" />
              )}
            </>
          ) : (
            "—"
          )}
        </span>
      </td>
      <td className="py-2.5 px-3">
        <Badge
          variant="outline"
          className={`text-[0.5625rem] px-1.5 py-0 ${sc.bg} ${sc.text}`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full mr-1 ${sc.dotColor} ${isInProgress ? "animate-pulse" : ""}`}
          ></span>
          {sc.label}
        </Badge>
      </td>
      <td className="py-2.5 px-3">
        <div className="flex items-center justify-end gap-1">
          {onCheckIn && NOT_ARRIVED_STATUSES.has(c.status) && (
            <Button
              size="sm"
              className="h-6 text-[0.625rem] px-2 gap-1 bg-teal-600 hover:bg-teal-700 text-white"
              onClick={onCheckIn}
            >
              <UserCheck className="w-2.5 h-2.5" />
              Check-In
            </Button>
          )}
          {onSendToDoctor && isCheckedIn && (
            <Button
              size="sm"
              className="h-6 text-[0.625rem] px-2 gap-1"
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "white",
              }}
              onClick={onSendToDoctor}
              disabled={isAwaitingOnlinePaymentBooking(c)}
              title={
                isAwaitingOnlinePaymentBooking(c)
                  ? AWAITING_PAYMENT_START_BLOCKED_MESSAGE
                  : undefined
              }
            >
              <ArrowRight className="w-2.5 h-2.5" />
              Send
            </Button>
          )}
          {onMarkComplete && isInProgress && (
            <Button
              size="sm"
              className="h-6 text-[0.625rem] px-2 gap-1 bg-green-600 hover:bg-green-700 text-white"
              onClick={onMarkComplete}
            >
              <CheckCircle className="w-2.5 h-2.5" />
              Done
            </Button>
          )}
          {onRecordVitals && !isInProgress && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-[0.625rem] px-1.5 text-gray-400 dark:text-zinc-500"
              onClick={onRecordVitals}
              title={c.vitals ? "Edit Vitals" : "Record Vitals"}
            >
              <Activity className="w-3 h-3" />
            </Button>
          )}
          {onRecordAiIntake && !isInProgress && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-[0.625rem] px-1.5 text-gray-400 dark:text-zinc-500"
              onClick={onRecordAiIntake}
              title="AI Intake"
            >
              <Brain className="w-3 h-3" />
            </Button>
          )}
          {onUploadDocument && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-[0.625rem] px-1.5 text-gray-400 dark:text-zinc-500"
              onClick={onUploadDocument}
              title="Upload document (consent form)"
              aria-label="Upload document"
            >
              <FileUp className="w-3 h-3" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-6 text-[0.625rem] px-1.5 text-gray-400 dark:text-zinc-500"
            onClick={onCall}
          >
            <PhoneCall className="w-3 h-3" />
          </Button>
          {onView ||
          (onRecordVitals && !isInProgress) ||
          (onNoShow && !isInProgress) ||
          onCancel ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-gray-400 dark:text-zinc-500"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="w-3 h-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-40 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
            >
              {onView ? (
                <DropdownMenuItem
                  className="text-xs text-gray-700 dark:text-zinc-300 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onView();
                  }}
                >
                  <Eye className="w-3.5 h-3.5 mr-2" />
                  View Details
                </DropdownMenuItem>
              ) : null}
              {onRecordVitals && !isInProgress && (
                <DropdownMenuItem
                  className="text-xs text-gray-700 dark:text-zinc-300 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRecordVitals();
                  }}
                >
                  <Activity className="w-3.5 h-3.5 mr-2" />
                  {c.vitals ? "Edit Vitals" : "Record Vitals"}
                </DropdownMenuItem>
              )}
              {(onView || (onRecordVitals && !isInProgress)) &&
              ((onNoShow && !isInProgress) || onCancel) ? (
                <DropdownMenuSeparator className="bg-gray-100 dark:bg-zinc-800" />
              ) : null}
              {onNoShow && !isInProgress && (
                <DropdownMenuItem
                  className="text-xs text-amber-600 dark:text-amber-400 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNoShow();
                  }}
                >
                  <Ban className="w-3.5 h-3.5 mr-2" />
                  Not Available
                </DropdownMenuItem>
              )}
              {onCancel ? (
                <DropdownMenuItem
                  className="text-xs text-red-500 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancel();
                  }}
                >
                  <XCircle className="w-3.5 h-3.5 mr-2" />
                  Cancel
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

// ════════════════════════════════════════════════════════
// COMPLETED CARD
// ════════════════════════════════════════════════════════
function CompletedCard({
  consultation: c,
  showDoctor,
  onView,
}: {
  consultation: Consultation;
  showDoctor: boolean;
  onView?: () => void;
}) {
  const initials = c.patientName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);
  return (
    <div
      className="rounded-lg border border-gray-100 dark:border-zinc-800/60 p-3 opacity-70 hover:opacity-100 cursor-pointer transition-all hover:shadow-sm group"
      onClick={onView}
    >
      <div className="flex items-center gap-2.5">
        <Avatar className="h-7 w-7 shrink-0">
          <AvatarFallback
            className="text-white text-[0.5rem]"
            style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
          >
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className="text-xs text-gray-700 dark:text-zinc-300 truncate"
              style={{ fontWeight: 500 }}
            >
              {c.patientName}
            </span>
            <CheckCircle className="w-3 h-3 text-green-400 shrink-0" />
          </div>
          <div className="flex items-center gap-1.5 text-[0.625rem] text-gray-400 dark:text-zinc-500">
            <span>{c.tokenNo}</span>
            <span>&middot;</span>
            <span>
              {c.startTime} → {c.endTime}
            </span>
            {showDoctor && (
              <>
                <span>&middot;</span>
                <span>{c.doctorName}</span>
              </>
            )}
          </div>
        </div>
        <Eye className="w-3 h-3 text-gray-300 dark:text-zinc-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════
// COMPLETED MINI ROW
// ════════════════════════════════════════════════════════
function CompletedMiniRow({
  consultation: c,
  showDoctor,
  onView,
}: {
  consultation: Consultation;
  showDoctor: boolean;
  onView?: () => void;
}) {
  const initials = c.patientName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);
  return (
    <div
      className="flex items-center gap-2 py-1.5 px-1 rounded hover:bg-gray-50 dark:hover:bg-zinc-900/30 cursor-pointer transition-colors group"
      onClick={onView}
    >
      <Avatar className="h-5 w-5 shrink-0">
        <AvatarFallback
          className="text-white text-[0.4375rem]"
          style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
        >
          {initials}
        </AvatarFallback>
      </Avatar>
      <span
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate"
        style={{ fontWeight: 500 }}
      >
        {c.tokenNo} — {c.patientName}
      </span>
      {showDoctor && (
        <span className="text-[0.5625rem] text-gray-300 dark:text-zinc-600 shrink-0">
          {c.doctorName}
        </span>
      )}
      <span
        className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-auto shrink-0"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {c.startTime} → {c.endTime}
      </span>
      <CheckCircle className="w-3 h-3 text-green-400 shrink-0" />
      <Eye className="w-3 h-3 text-gray-300 dark:text-zinc-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
    </div>
  );
}

/** The bill for this visit is settled. */
function PaidChip({ consultation }: { consultation: Consultation }) {
  if (consultation.paymentStatus !== "Paid") {
    return null;
  }
  return (
    <Badge
      variant="outline"
      className={`shrink-0 px-1 py-0 text-[0.5rem] ${statusToneBadge("success")}`}
    >
      Paid
    </Badge>
  );
}

/** Website booking still in its online checkout: held, not yet paid. */
function AwaitingPaymentChip({ consultation }: { consultation: Consultation }) {
  if (!isAwaitingOnlinePaymentBooking(consultation)) {
    return null;
  }
  return (
    <Badge
      variant="outline"
      className={`shrink-0 border-dashed px-1 py-0 text-[0.5rem] ${statusToneBadge("warning")}`}
      title={describeAwaitingPayment(consultation.awaitingOnlinePaymentUntil)}
    >
      {AWAITING_PAYMENT_LABEL}
    </Badge>
  );
}
