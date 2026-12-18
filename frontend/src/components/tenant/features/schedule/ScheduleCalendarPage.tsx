"use client";

// @ts-nocheck
import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
} from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Check,
  ChevronsUpDown,
  AlertTriangle,
  Phone,
  MessageSquare,
  IndianRupee,
  CalendarClock,
  CalendarPlus,
  Search,
  Receipt,
  Stethoscope,
  User,
  FileText,
  Clock,
  Video,
  Syringe,
  RefreshCw,
  Pencil,
  Plus,
  Settings2,
  X,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  MODAL_WIDE_SIZE_CLASS,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ReceptionBookingWizard,
  type ReceptionBookingPrefill,
} from "@/components/tenant/features/booking/ReceptionBookingWizard";
import { receptionFontClass } from "@/components/tenant/features/booking/reception/booking-fonts";
import { ServicePickerSheet } from "@/components/tenant/features/services/ServicePickerSheet";
import {
  consultationRecordPath,
  useClinicalRecordAccess,
} from "@/components/tenant/features/calendar/use-clinical-record-access";
import {
  buildServicePickerOptions,
  resolveAppointmentCardColor,
  resolveServiceColor,
  resolveServiceLineColor,
  serviceChipStyle,
  type ServiceBranchPrice,
  type ServiceKind,
  type ServicePickerOption,
} from "@/components/tenant/features/services/service-catalogue.helpers";
import { consultationServicesService } from "@/services/consultation-services.service";
import {
  DEFAULT_VISIBLE_DOCTOR_LIMIT,
  getDefaultVisibleDoctorIds,
  sanitizeVisibleDoctorIds,
} from "@/components/tenant/features/schedule/ScheduleCalendarVisibleDoctors.helpers";
import {
  CalendarVisibleLanesDialog,
  type CalendarVisibleLaneOption,
} from "@/components/tenant/features/calendar/visible-lanes/CalendarVisibleLanesDialog";
import {
  buildDoctorTimelineEntries,
  formatDateKey,
  type TimelineSlotEntry,
} from "@/components/tenant/features/schedule/ScheduleCalendarQuickBookSidebar.helpers";
import {
  addDaysToDate,
  buildDoctorDateLaneKeys,
  buildDoctorDateLaneLabel,
  formatDoctorChipName,
} from "@/components/tenant/features/schedule/ScheduleCalendarDoctorDateLanes.helpers";
import { parseCalendarDateParam } from "@/components/tenant/features/schedule/schedule-calendar-date-param.helpers";
import { isPaidVisit } from "@/components/tenant/features/schedule/appointment-paid.helpers";
import {
  canOverrideUnpaidConsultationStart,
  isUnpaidConsultationGateError,
  unpaidStartReasonFormSchema,
  unpaidStartReasonOptions,
  type UnpaidStartReasonFormValues,
  appointmentDropReasonFormSchema,
  getAppointmentDropReasonOptions,
  resolveAppointmentDropReason,
  type AppointmentDropReasonFormValues,
  type AppointmentDropStatus,
} from "@/components/tenant/features/schedule/ScheduleCalendarStatus.helpers";
import { getDoctorCalendarColor } from "@/components/tenant/features/schedule/schedule-utils";
import {
  AWAITING_PAYMENT_LABEL,
  AWAITING_PAYMENT_START_BLOCKED_MESSAGE,
  describeAwaitingPayment,
  isAwaitingOnlinePaymentBooking,
  isConsultationStartStatus,
} from "@/components/tenant/features/schedule/awaiting-payment.helpers";
import { statusToneBadge } from "@/lib/status-tone";
import {
  AppointmentPaymentDialog,
  type AppointmentPaymentTarget,
} from "@/components/tenant/features/schedule/AppointmentPaymentDialog";
import {
  PatientContactDialog,
  type PatientContactTarget,
} from "@/components/tenant/features/schedule/PatientContactDialog";
import { hasAnyPatientContact } from "@/components/tenant/features/schedule/patient-contact-options.helpers";
import {
  AppointmentBillDialog,
  type AppointmentBillTarget,
} from "@/components/tenant/features/schedule/AppointmentBillDialog";
import { buildDoctorColorVariables, renderAppearanceCss } from "@/lib/appearance";
import { splitConsultTypeNote } from "@/components/tenant/features/consultations/patient-notes.helpers";
import {
  getAppointmentCategoryMeta,
  parseServiceCatalogueSelection,
  describeProcedureIcon,
  resolveServiceLineKind,
} from "@/components/tenant/features/schedule/schedule-category.helpers";
import { procedurePackagesService } from "@/services/procedure-packages.service";
import { getDoctorDaySlots } from "@/components/tenant/features/schedule/ScheduleCalendarQuickBookSidebar.helpers";
import {
  APPOINTMENT_SEARCH_SCOPES,
  APPOINTMENT_SEARCH_SCOPE_LABELS,
  resolveAppointmentSearchRange,
  shouldRunAppointmentSearch,
  type AppointmentSearchScope,
} from "@/components/tenant/features/schedule/appointment-search.helpers";
import {
  ProcedureRecordPage,
  type ProcedureRecordEntry,
} from "@/components/tenant/features/procedures/ProcedureRecordPage";
import { CalendarTooltip } from "@/components/tenant/features/calendar/shell/CalendarTooltip";
import {
  APPOINTMENT_DRAG_MIME,
  canMoveIntoSession,
  describeAppointmentMove,
  describeRefusedMove,
  isAppointmentMovable,
  isSameAppointmentSlot,
  type AppointmentMoveTarget,
} from "@/components/tenant/features/schedule/appointment-drag.helpers";
import {
  resolveAppointmentHalves,
  sumLinkedSittings,
} from "@/components/tenant/features/schedule/appointment-detail-halves.helpers";
import {
  APPOINTMENT_UI_STATUSES,
  countAppointmentsByStatus,
  getAllowedNextStatuses,
  getAppointmentStatusMeta,
  mapApiStatusToUiStatus,
  mapUiStatusToApiStatus,
} from "@/components/tenant/features/schedule/appointment-status.helpers";
import {
  Session,
  getSlotCount,
} from "@/components/tenant/features/schedule/components/WeeklyScheduleCalendar";
import { HeaderDatePicker } from "@/components/tenant/dashboard/components/HeaderDatePicker";
import { ModalBottomSpacer } from "@/components/tenant/dashboard/components/ModalCloseBar";
import {
  CalendarAddButton,
  CalendarBranchSwitcher,
  CalendarLaneHeader,
  CalendarLiveToggle,
  CalendarSearchButton,
  CalendarSegmentedToggle,
  CalendarSidebarToggle,
  CalendarStatusPanel,
  CalendarStatusPillsMobile,
  CalendarToolbar,
  CalendarTotalCount,
} from "@/components/tenant/features/calendar/shell/CalendarShell";
import type { CalendarStatusChip } from "@/components/tenant/features/calendar/shell/calendar-shell.types";
import { getTodayIsoDate } from "@/lib/iso-date";
import {
  CalendarClosedDayBanner,
  CalendarEmptySlot,
  CalendarGridCorner,
  CalendarGridEmptyState,
  CalendarGridFrame,
  CalendarLaneColumn,
  CalendarLaneRules,
  CalendarLaneSkeletons,
  CalendarMobileStatusTrailing,
  CalendarNowLine,
  CalendarTimeGutter,
  CalendarWorkspaceSidebar,
} from "@/components/tenant/features/calendar/grid/CalendarGrid";
import {
  CalendarSidebarCard,
  CalendarSidebarContextBar,
  CalendarSidebarEmpty,
  CalendarSidebarList,
} from "@/components/tenant/features/calendar/sidebar/CalendarSidebar";
import * as GRID_STYLES from "@/components/tenant/features/calendar/grid/calendar-grid.styles";
import {
  CALENDAR_START_MINUTES,
  buildCalendarSlotFrameStarts,
  buildCalendarTimeLabels,
  formatCalendarNowLabel,
  getCalendarTimePosition,
  isCalendarDateToday,
  isCalendarSlotPast,
  isNowWithinCalendarWindow,
  layoutCalendarSlotFrames,
  resolveCalendarMetrics,
  type CalendarFrameDemand,
} from "@/components/tenant/features/calendar/grid/calendar-grid.geometry";
import {
  useCalendarClock,
  useCalendarIsMobile,
  useCalendarScrollSync,
  useCalendarSidebarState,
} from "@/components/tenant/features/calendar/useCalendarViewport";
import {
  findSharedLaneClosure,
  useCalendarClosures,
} from "@/components/tenant/features/calendar/useCalendarClosures";
import {
  useFullWidthWorkspace,
  useTenantDashboardContext,
} from "@/components/tenant/dashboard/tenant-dashboard-context";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  appointmentsService,
  type AddAppointmentServicePayload,
  type AppointmentCalendarStreamSnapshot,
  type AppointmentConsultationListItem,
  type AppointmentMeetingInfo,
  type AppointmentServiceLine,
} from "@/services/appointments.service";
import { procedureRoomsService } from "@/services/procedure-rooms.service";
import {
  SlotEndTime,
  SlotTimeSelect,
} from "@/components/tenant/features/schedule/SlotTimeSelect";
import {
  procedureWorkflowService,
  type ProcedureScheduledCaseDetail,
  type ProcedureScheduledCaseStatusPayload,
} from "@/services/procedure-workflow.service";
import { getAllowedNextProcedureStatuses } from "@/components/tenant/features/procedures/procedure-calendar.helpers";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import {
  bookingInvolvesProcedure,
  buildProcedureRecordHref,
  getVisitNatureBadgeClass,
  getVisitNatureShortLabel,
  getVisitNatureColorVar,
  resolveAppointmentVisitNature,
} from "@/components/tenant/features/schedule/appointment-visit-nature.helpers";
import { schedulesService } from "@/services/schedules.service";
import {
  describeLaneClosure,
  type CalendarLaneClosure,
} from "@/components/tenant/features/schedule/calendar-closures";
import { resolveAppointmentCardStyle } from "@/components/tenant/features/schedule/calendar-card-color.helpers";
import { useAppearance } from "@/contexts/AppearanceContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { isDoctorRoleName } from "@/lib/tenant-doctor-role";
import { confirmAction } from "@/components/ui/confirm-dialog";

// ─── Types ───────────────────────────────────────────
interface DoctorSchedule {
  id: string;
  doctorId: string;
  doctorName: string;
  department: string;
  departmentId?: string;
  specialization: string;
  avatar: string;
  color: string;
  branchId?: string;
  sessions: Session[];
}

interface Appointment {
  id: string;
  date: string;
  patientName: string;
  patientPhone: string;
  patientEmail?: string;
  patientId: string;
  patientNumber?: string;
  /** Queue token (T-001), the same one Queue & Tokens shows. */
  tokenNumber?: string | null;
  doctorId: string;
  doctorName: string;
  doctorColor: string;
  time: string;
  endTime: string;
  type: string;
  status:
    | "Scheduled"
    | "Confirmed"
    | "Waiting"
    | "Engaged"
    | "Checked Out"
    | "Cancelled"
    | "Not Available";
  followUp: string;
  notes: string;
  patientAge?: number | null;
  patientGender?: string | null;
  /** Last write to this booking, shown as the audit line in the popup. */
  updatedAt?: string | null;
  /** Consultation/procedure fee for this booking, from billing. */
  fee?: number | null;
  /** Room the booking occupies, when one has been assigned. */
  resourceId?: string | null;
  resourceName?: string | null;
  /** True when this booking was created as an earlier consultation's follow-up. */
  isFollowUpBooking?: boolean | null;
  /** Set when the booking is one visit of a repeating course. */
  seriesId?: string | null;
  seriesIndex?: number | null;
  seriesTotal?: number | null;
  /** Set only once the booking has been cancelled or marked a no-show. */
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  paymentStatus?: string | null;
  /** Set while a website booking's online payment is pending (slot held). */
  awaitingOnlinePaymentUntil?: string | null;
  meeting?: AppointmentMeetingInfo | null;
  /** The service the visit is for — what the card takes its colour from. */
  primaryService?: {
    name: string;
    procedureCatalogId: string | null;
  } | null;
  serviceCount?: number;
  /**
   * The procedure lines on the booking, by name.
   *
   * `serviceCount` counts every line including the consultation fee, so it
   * cannot answer whether a booking involves a procedure. The card's syringe
   * and its tooltip read from this.
   */
  procedures?: string[];
  /**
   * Procedures booked as their own sittings with this appointment — the
   * reception wizard books a consultation and a procedure as two bookings in
   * one visit. Listed in the popup beside the services.
   */
  linkedSittings?: AppointmentLinkedSitting[];
}

interface AppointmentLinkedSitting {
  id: string;
  name: string;
  /** Catalogue entry, so the sitting is coloured like a procedure line. */
  procedureId?: string | null;
  date: string;
  time: string;
  roomName: string | null;
  status: string;
  price: number;
  /**
   * Further procedures/services billed on the same sitting. The wizard books
   * the first procedure as the sitting and the rest as extras on it.
   */
  additionalServices?: Array<{
    name: string;
    procedureCatalogId?: string | null;
    quantity: number;
    amount: number;
  }>;
}

type DoctorTimelineEntry = TimelineSlotEntry<Appointment>;

/** The active counter-chip filter: one status, or nothing. */
type AppointmentStatusFilter = Appointment["status"] | null;

/** The fields the appointment popup edits before anything is written. */
type AppointmentDraft = {
  date: string;
  startTime: string;
  doctorId: string;
  notes: string;
};

interface CalendarLane {
  id: string;
  title: string;
  subtitle?: string;
  count: number;
  color: string;
  doctorId: string;
  dateKey: string;
  isSelf?: boolean;
  /**
   * The lane is a whole day rather than one doctor's, as the week view's are.
   *
   * Every doctor's bookings share the column, so the card has to say whose it
   * is — the column no longer can.
   */
  showsAllDoctors?: boolean;
}

function resolveAuthUserId(
  user: ReturnType<typeof useAuth>["user"],
): string | null {
  if (!user) {
    return null;
  }
  const candidateId =
    (user as { id?: string; userId?: string }).id ??
    (user as { id?: string; userId?: string }).userId;
  if (!candidateId || typeof candidateId !== "string") {
    return null;
  }
  return candidateId;
}

function isPermissionDeniedError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.message.toLowerCase().includes("permission denied");
}

function getAppointmentDisplayPatientId(
  appointment: Pick<Appointment, "patientNumber" | "patientId">,
): string {
  return appointment.patientNumber?.trim() || appointment.patientId;
}

/**
 * Series fields the API sends but the generated client type does not yet name.
 *
 * The OpenAPI types are generated from the running backend's Swagger, so they
 * only gain these on the next `generate:api-types`. Widening here keeps the read
 * honest — optional, so nothing breaks if the field is absent — rather than
 * casting the whole item to `any`.
 */
type CalendarApiAppointment = AppointmentConsultationListItem & {
  isFollowUpBooking?: boolean | null;
  primaryService?: {
    name: string;
    procedureCatalogId: string | null;
  } | null;
  serviceCount?: number;
  procedures?: string[];
  /** Procedures booked as their own sittings with this appointment. */
  linkedSittings?: AppointmentLinkedSitting[];
  seriesId?: string | null;
  seriesIndex?: number | null;
  seriesTotal?: number | null;
  awaitingOnlinePaymentUntil?: string | null;
};

function mapApiAppointmentToCalendarItem(
  appointment: CalendarApiAppointment,
): Appointment {
  return {
    id: appointment.id,
    date: appointment.appointmentDate,
    patientName: appointment.patientName,
    patientPhone: appointment.patientPhone ?? "",
    patientEmail: appointment.patientEmail ?? "",
    patientId: appointment.patientId,
    patientNumber: appointment.patientNumber,
    tokenNumber: appointment.tokenNumber ?? null,
    doctorId: appointment.doctorId,
    doctorName: appointment.doctorName,
    doctorColor: getDoctorCalendarColor(appointment.doctorId),
    time: appointment.startTime,
    endTime: appointment.endTime,
    type: appointment.visitType,
    status: mapApiStatusToUiStatus(appointment.status),
    followUp: appointment.reason ?? "",
    notes: appointment.notes ?? "",
    patientAge: appointment.patientAge ?? null,
    patientGender: appointment.patientGender ?? null,
    updatedAt: appointment.updatedAt
      ? String(appointment.updatedAt)
      : null,
    fee: appointment.fee ?? null,
    resourceId: appointment.resourceId ?? null,
    resourceName: appointment.resourceName ?? null,
    isFollowUpBooking: appointment.isFollowUpBooking ?? null,
    seriesId: appointment.seriesId ?? null,
    seriesIndex: appointment.seriesIndex ?? null,
    seriesTotal: appointment.seriesTotal ?? null,
    cancellationReason: appointment.cancellationReason ?? null,
    cancelledAt: appointment.cancelledAt ?? null,
    paymentStatus: appointment.paymentStatus,
    awaitingOnlinePaymentUntil: appointment.awaitingOnlinePaymentUntil ?? null,
    meeting: appointment.meeting ?? null,
    // What the visit is for. Carried onto the card so it can be coloured by
    // its service without a request per booking.
    primaryService: appointment.primaryService ?? null,
    serviceCount: appointment.serviceCount ?? 0,
    procedures: appointment.procedures ?? [],
    linkedSittings: appointment.linkedSittings ?? [],
  };
}

// ─── Constants ─────────────────────────────────────
const DAYS_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/*
 * The window, the row height, the gaps and the padding all come from the shared
 * calendar geometry now, along with the arithmetic that places a minute on the
 * grid. This screen is the reference design for that module, so nothing about
 * its measurements changed when they moved — what changed is that the procedure
 * calendar measures with the same ruler instead of its own slightly different
 * one, and that a fix to either reaches both.
 */
/**
 * How much card there has to be before a piece of it is worth showing. Also in
 * rem: the question is "does a line of text fit", and a line of text is taller
 * when the clinic has asked for bigger type.
 */
const CARD_TIME_LABEL_MIN_REM = 0.875;
const CARD_FULL_META_MIN_REM = 1.75;
const DEFAULT_SLOT_DURATION = 15;
const MAX_VISIBLE_BOOKINGS_PER_SLOT = 2;
const DOCTOR_DATE_COLUMN_COUNT = 7;
const VISIBLE_DOCTOR_STORAGE_KEY_PREFIX = "kv-schedule-visible-doctors";

// One field metric for the appointment popup. Every row in that form is built
// from these, so the dialog reads as a single column of equal boxes instead of
// mixed heights.
//
// The height is `h-9` — the shadcn default — deliberately. Passing `h-7`
// shrinks an Input but never a SelectTrigger: the trigger's height comes from a
// `data-[size=default]:h-9` variant, which tailwind-merge keeps alongside a
// plain `h-7` (different modifier, different group) and which then wins on
// specificity. Overriding it needs the component's own `size` prop, so matching
// the default is both the honest fix and the more accessible one.
/*
 * One row of the appointment popup: its label, then its control.
 *
 * The popup lays these into two columns on a wide screen, so a row is a cell in
 * that grid rather than a band across the whole dialog — which is what turned a
 * tall vertical scroll into something that reads across, like the booking
 * wizard it opens over.
 *
 * `FIELD_ROW_TALL` is for the rows whose control is not a single line —
 * services, comments, the follow-up chips. Those take both columns, because
 * halving them would wrap their contents into a narrow ribbon and cost more
 * height than the two-column layout saves.
 */
const FIELD_ROW = "grid grid-cols-[104px_1fr] items-center gap-3";
const FIELD_ROW_TALL =
  "grid grid-cols-[104px_1fr] items-start gap-3 lg:col-span-2";
const FIELD_LABEL = "text-xs text-gray-500 dark:text-zinc-400";

/**
 * An action inside the popup's coloured header band.
 *
 * The grey these carried is for a white header; on the gradient it is nearly
 * invisible. White on a translucent white ground instead, which is the same
 * treatment the chip beside them takes — `hover:text-white` included, or the
 * ghost button's own hover colour turns them dark on hover.
 */
const HEADER_BAND_ACTION =
  "text-white hover:bg-white/20 hover:text-white disabled:opacity-40";
const FIELD_CONTROL = "h-9 text-sm";
// Derived and read-only rows keep the field height so the rhythm holds, but not
// the input border — they must not look editable when they are not.
const FIELD_STATIC = "flex h-9 items-center";

/**
 * The width of a time field — the start-time select and the end-time box.
 *
 * It was `w-[104px]`: a pixel literal inside a layout whose type scales with
 * the clinic's `--font-size` (17.3px at the shipped default, which puts
 * `text-sm` at 15.1px). "11:30 AM" measures 63px there, so the select needs
 * 115px once its padding, gap and chevron are counted, and the end-time box
 * needs 112px for the time plus its duration — both past 104, which is why the
 * start time was clipped mid-"AM" and the end time wrapped onto a second line.
 *
 * So: a minimum in rem, which follows that setting instead of fighting it, and
 * `w-auto` over the top so a wider font or a three-digit duration grows the
 * field rather than cutting into it. Both fields share it, which is what keeps
 * them the same width beside each other.
 */
const TIME_FIELD = "w-auto min-w-[7.25rem] shrink-0";

/**
 * A row inside one of the popup's two halves.
 *
 * The half is already a column of the dialog's grid, so its rows must not take
 * `lg:col-span-2` — that is for rows sitting directly in the grid, and inside a
 * half it would make the row span the *half's* single column, which is a no-op
 * that only confuses the next reader.
 */
const FIELD_ROW_TALL_INNER = "grid grid-cols-[104px_1fr] items-start gap-3";

/** The name of a half — Consultation, Procedure. */
const HALF_HEADING =
  "text-[0.6875rem] uppercase tracking-wide text-gray-400 dark:text-zinc-500";

// Status colours now live in `appointment-status.helpers` so the calendar, the
// counter strip and the inline status menu can never drift apart. These two
// lookups are kept as thin views over it for the existing call sites.
const STATUS_DOTS: Record<string, string> = Object.fromEntries(
  APPOINTMENT_UI_STATUSES.map((status) => [
    status,
    getAppointmentStatusMeta(status).dot,
  ]),
);

function buildVisibleDoctorsPreferenceKey(
  branchId: string | null | undefined,
  userId: string | null | undefined,
) {
  return `${VISIBLE_DOCTOR_STORAGE_KEY_PREFIX}:${userId ?? "anonymous"}:${branchId ?? "all"}`;
}

function readStoredVisibleDoctorIds(storageKey: string) {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const storedValue = window.localStorage.getItem(storageKey);
    if (!storedValue) {
      return [];
    }

    const parsedValue = JSON.parse(storedValue);
    if (!Array.isArray(parsedValue)) {
      return [];
    }

    return parsedValue.filter(
      (doctorId): doctorId is string => typeof doctorId === "string",
    );
  } catch {
    return [];
  }
}

// ─── Mock Appointments ───────────────────────────────
function generateMockAppointments(
  schedules: DoctorSchedule[],
  dayName: string,
): Appointment[] {
  const firstNames = [
    "Aarav",
    "Vivaan",
    "Aditya",
    "Vihaan",
    "Arjun",
    "Sai",
    "Reyansh",
    "Ayaan",
    "Krishna",
    "Ishaan",
    "Ananya",
    "Diya",
    "Myra",
    "Sara",
    "Aadhya",
    "Kiara",
    "Riya",
    "Prisha",
    "Navya",
    "Anika",
    "Parshav",
    "Ishika",
    "Dhruv",
    "Rakshita",
    "Naman",
    "Prashant",
    "Beena",
    "Sukriti",
    "Mayank",
    "Ayush",
    "Khushi",
    "Priyanka",
  ];
  const lastNames = [
    "Jain",
    "Bhayana",
    "Garg",
    "Bhatia",
    "Solanki",
    "Kaushik",
    "Singh",
    "Gupta",
    "Sharma",
    "Verma",
    "Kumar",
    "Rawat",
    "Goyal",
    "Chawla",
    "Aggarwal",
    "Mishra",
  ];
  const followUps = [
    "Follow up. Message Sent on WhatsApp",
    "Follow up. Appointment confirmed via call",
    "New patient consultation",
    "Regular check-up",
    "Post-surgery follow up",
    "Lab report review",
    "Prescription refill",
    "",
  ];
  const statuses: Appointment["status"][] = [
    "Scheduled",
    "Scheduled",
    "Waiting",
    "Engaged",
    "Checked Out",
    "Cancelled",
    "Not Available",
  ];

  const appointments: Appointment[] = [];
  let apptId = 1;
  // Seed pseudo-random for consistent data per day
  let seed = dayName.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  schedules.forEach((doc) => {
    doc.sessions
      .filter((s) => s.status === "active" && s.day === dayName)
      .forEach((session) => {
        const slots = getSlotCount(session);
        // Fill only 30-60% of slots to reduce congestion
        const slotsToFill = Math.max(
          2,
          Math.floor(slots * (0.3 + rand() * 0.3)),
        );
        const startMinutes = timeToMinutes(session.startTime);

        // Spread appointments across the session, not all consecutive
        const usedSlots = new Set<number>();
        for (let i = 0; i < slotsToFill && usedSlots.size < slots; i++) {
          let slotIdx = Math.floor(rand() * slots);
          while (usedSlots.has(slotIdx) && usedSlots.size < slots) {
            slotIdx = (slotIdx + 1) % slots;
          }
          usedSlots.add(slotIdx);

          const slotStart = startMinutes + slotIdx * session.slotDuration;
          const slotEnd = slotStart + session.slotDuration;
          const fn = firstNames[Math.floor(rand() * firstNames.length)];
          const ln = lastNames[Math.floor(rand() * lastNames.length)];
          appointments.push({
            id: `apt-${apptId++}`,
            date: formatDateKey(new Date()),
            patientName: `${fn} ${ln}`,
            patientPhone: `+91 ${Math.floor(7000000000 + rand() * 3000000000)}`,
            patientId: `TSC${Math.floor(10000 + rand() * 90000)}`,
            doctorId: doc.doctorId,
            doctorName: doc.doctorName,
            doctorColor: doc.color,
            time: minutesToTime(slotStart),
            endTime: minutesToTime(slotEnd),
            type: session.type,
            status: statuses[Math.floor(rand() * statuses.length)],
            followUp: followUps[Math.floor(rand() * followUps.length)],
            notes:
              session.type === "OPD"
                ? `Consultation - ${doc.specialization}`
                : session.type === "Teleconsultation"
                  ? `Online - ${doc.specialization}`
                  : `${session.type} - ${doc.specialization}`,
          });
        }
      });
  });

  // Add fixed appointment for Priya at 5:50 PM with Dr. Priya Sharma
  const drPriya = schedules.find((d) => d.doctorId === "s2");
  if (drPriya) {
    appointments.push({
      id: "apt-priya-550",
      date: formatDateKey(new Date()),
      patientName: "Priya Sharma",
      patientPhone: "+91 9876543210",
      patientId: "TSC10001",
      doctorId: drPriya.doctorId,
      doctorName: drPriya.doctorName,
      doctorColor: drPriya.color,
      time: "17:50",
      endTime: "18:05",
      type: "OPD",
      status: "Scheduled",
      followUp: "Follow up. Appointment confirmed via call",
      notes: `Consultation - ${drPriya.specialization}`,
    });
  }

  return appointments.sort((a, b) => a.time.localeCompare(b.time));
}

// ─── Helpers ─────────────────────────────────────────
void generateMockAppointments;

function timeToMinutes(t: string) {
  const [h, m] = t.split(":");
  return parseInt(h, 10) * 60 + parseInt(m, 10);
}
function minutesToTime(m: number) {
  const h = Math.floor(m / 60);
  const min = m % 60;
  return `${h.toString().padStart(2, "0")}:${min.toString().padStart(2, "0")}`;
}
/** "Fri, 9 Oct" for an ISO day, as the bill modal's subtitle shows it. */
function formatBillDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
}

function formatTime12(t: string) {
  const [h, m] = t.split(":");
  const hr = parseInt(h, 10);
  const ampm = hr >= 12 ? "PM" : "AM";
  const hr12 = hr === 0 ? 12 : hr > 12 ? hr - 12 : hr;
  return `${hr12}:${m} ${ampm}`;
}
function getDayOfWeek(date: Date) {
  return DAYS_FULL[date.getDay()];
}
// ─── Component ───────────────────────────────────────
export function ScheduleCalendarPage() {
  const searchParams = useSearchParams();
  const {
    activeBranch,
    availableBranches,
    navigateTo,
  } = useTenantDashboardContext();
  // The day's list is always docked beside the grid. Its title row, which held
  // the pin, is gone (the counters open the list now), so there is no way to
  // unpin it and a preference saved before would otherwise strand it floating.
  const sidebarPinned = true;
  const { user, permissionSlugs, permissionsLoading, can } = useAuth();
  // Reception books from this calendar but does not write clinical records, so
  // the EMR and procedure-record ways in are offered only to roles that may
  // open them.
  const {
    canOpenConsultationRecord,
    canViewConsultationRecord,
    canOpenProcedureRecord,
  } = useClinicalRecordAccess();
  /*
   * The branch this calendar is looking at.
   *
   * The header's switcher scopes the whole app; this one scopes only the grid,
   * its sidebar and anything booked from them — so a receptionist can read or
   * book another site's day without moving every other screen off the branch
   * they were on.
   *
   * It follows the header until someone points it elsewhere, and follows it
   * again the moment the header moves: the header is still the primary control,
   * and a local override that outlived the choice it was made against would be
   * a calendar quietly showing the wrong site.
   */
  /*
   * Null means "whatever the header is on", which is the state this starts in
   * and returns to. Holding the override rather than a copy of the resolved
   * branch is what keeps the two from drifting: there is no second value to
   * re-sync, so a late-arriving branch list cannot overwrite a choice someone
   * has already made, and "following the header" is a fact rather than a
   * coincidence of two ids happening to match.
   */
  const [branchOverrideId, setBranchOverrideId] = useState<string | null>(null);
  useEffect(() => {
    // The header moved, so it wins: it is the primary control, and an override
    // that outlived the choice it was made against is a calendar quietly
    // showing a site nobody selected.
    setBranchOverrideId(null);
  }, [activeBranch?.id]);
  const calendarBranch = useMemo(
    () =>
      (branchOverrideId
        ? availableBranches.find((branch) => branch.id === branchOverrideId)
        : null) ?? activeBranch,
    [activeBranch, availableBranches, branchOverrideId],
  );
  const { openPatientDetail } = usePatientDetailModal();
  const { rootFontSize } = useAppearance();
  // The grid's pixel geometry, resolved from the text size actually in force so
  // a bigger type setting produces a taller grid rather than a clipped one.
  const {
    minSlotHeight,
    topPadding: calendarTopPad,
    slotGap,
    slotStackGap,
  } = useMemo(() => resolveCalendarMetrics(rootFontSize), [rootFontSize]);
  const authUserId = useMemo(() => resolveAuthUserId(user), [user]);
  // When a DOCTOR is viewing the calendar (identified by role name, so it also
  // covers doctors who additionally hold admin permissions), the day view shows
  // EVERY clinic doctor side by side — themselves plus their colleagues — rather
  // than only whoever is rostered for today. Non-doctor viewers (admin /
  // reception) keep the "doctors working today" columns.
  const isDoctorViewer = useMemo(
    () => isDoctorRoleName(user?.role?.name),
    [user?.role?.name],
  );
  const canManageAppointmentBilling = useMemo(
    () =>
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, "tenant:finance.billing:payment"),
    [permissionSlugs, permissionsLoading],
  );
  // Printing, sending and the services list on the bill modal.
  const canManageInvoices = useMemo(
    () =>
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, "tenant:finance.billing:invoice"),
    [permissionSlugs, permissionsLoading],
  );
  /**
   * The right to book appointments. Offers a teleconsult's "Retry link" only to
   * a role that holds it.
   */
  const canBookAppointments = useMemo(
    () =>
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, "tenant:opd.appointment:booking"),
    [permissionSlugs, permissionsLoading],
  );
  /*
   * What the API lets this user change, so controls it would refuse are not
   * offered. Booking covers PATCH /appointments/:id, /:id/status, the services
   * list and moving a booking (/:id/reschedule). New bookings go through POST
   * /booking/visits, which takes either booking or procedure.workflow:create.
   */
  const canEditAppointment = can("opd.appointment", "booking");
  const canRescheduleAppointment = canEditAppointment;
  const canBookVisit =
    can("opd.appointment", "booking") || can("procedure.workflow", "create");
  const canChangeSittingStatus = can("procedure.workflow", "status");
  const canMoveSitting = can("procedure.workflow", "update");
  const canBypassUnpaidConsultationGate = useMemo(
    () =>
      !permissionsLoading &&
      canOverrideUnpaidConsultationStart(permissionSlugs),
    [permissionSlugs, permissionsLoading],
  );
  const [schedules, setSchedules] = useState<DoctorSchedule[]>([]);
  const [selectedVisibleDoctorIds, setSelectedVisibleDoctorIds] = useState<
    string[]
  >([]);
  /**
   * Which storage key the selection in state was read for, or null before any
   * read.
   *
   * A boolean "has loaded" is not enough, and the difference is a bug people
   * actually hit: the key is built from the signed-in user and the calendar's
   * branch, and both arrive after the first render. When the key changes, the
   * effect that re-reads storage and the effect that writes it back run in the
   * same flush — so the writer still sees the *previous* key's selection while
   * already pointing at the new key, and stamps one over the other. Holding the
   * key the state belongs to lets the writer notice it is out of step and sit
   * that flush out.
   */
  const [loadedVisibleDoctorsKey, setLoadedVisibleDoctorsKey] = useState<
    string | null
  >(null);
  const [isVisibleDoctorsDialogOpen, setIsVisibleDoctorsDialogOpen] =
    useState(false);
  const [isMoreDoctorsOpen, setIsMoreDoctorsOpen] = useState(false);
  const [apiAppointments, setApiAppointments] = useState<Appointment[]>([]);
  const [isLoadingAppointments, setIsLoadingAppointments] = useState(true);
  const [isAutoRefresh, setIsAutoRefresh] = useState(true);
  const [viewMode, setViewMode] = useState<"day" | "week">("day");
  const [currentDate, setCurrentDate] = useState(() => new Date());
  // Landing here from a booking made elsewhere: open on the booked day rather
  // than today. Applied once per value (and after the first paint, so the
  // server's "today" markup still hydrates cleanly), which leaves reception's
  // own date navigation alone afterwards.
  const dateParam = searchParams?.get("date") ?? null;
  const appliedDateParam = useRef<string | null>(null);
  useEffect(() => {
    if (!dateParam || appliedDateParam.current === dateParam) return;
    const parsed = parseCalendarDateParam(dateParam);
    if (!parsed) return;
    appliedDateParam.current = dateParam;
    setCurrentDate(parsed);
  }, [dateParam]);
  const { isOpen: sidebarOpen, setIsOpen: setSidebarOpen } =
    useCalendarSidebarState();
  const [selectedAppt, setSelectedAppt] = useState<Appointment | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<DoctorTimelineEntry | null>(
    null,
  );
  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, Appointment["status"]>
  >({});
  // Which counter chip is currently narrowing the grid; null shows everything.
  const [statusFilter, setStatusFilter] = useState<AppointmentStatusFilter>(
    null,
  );
  const [pendingStatusUpdates, setPendingStatusUpdates] = useState<
    Record<string, Appointment["status"]>
  >({});
  const [pendingMeetingRetries, setPendingMeetingRetries] = useState<
    Record<string, boolean>
  >({});
  const [unpaidStartDialog, setUnpaidStartDialog] = useState<{
    appointmentId: string;
    patientLabel: string;
  } | null>(null);
  const [isSubmittingUnpaidStart, setIsSubmittingUnpaidStart] = useState(false);
  // Clicking a booking opens its details as a centre modal rather than swapping
  // the sidebar out, so the day's list stays visible behind it.
  const [isAppointmentModalOpen, setIsAppointmentModalOpen] = useState(false);
  /**
   * The sitting being written up, over this calendar.
   *
   * "Open procedure record" used to navigate, which threw away the day on
   * screen, the filters and the popup the desk was working in — for something
   * that is a form, not a destination. The procedures screen already opens the
   * very same `ProcedureRecordPage` in its "modal" layout; this is that, from
   * here.
   */
  const [recordEntry, setRecordEntry] = useState<ProcedureRecordEntry | null>(
    null,
  );
  // Reception Booking has no route of its own — this calendar is the only way
  // in, as a centre modal (patient snapshot + consult/procedure in one visit).
  // An empty slot seeds the doctor, date and time; the sidebar's add button
  // seeds only the day on screen and lets reception pick the rest.
  const [receptionBookingPrefill, setReceptionBookingPrefill] =
    useState<ReceptionBookingPrefill | null>(null);
  // Search popup: find a booking on any date, not just the one on screen.
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState<AppointmentSearchScope>("all");
  const [searchStatus, setSearchStatus] = useState<string>("all");
  const [searchResults, setSearchResults] = useState<Appointment[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  // Only the newest search may write its results; closing the popup also
  // retires whatever is still in flight.
  const searchSeq = useRef(0);
  // Rooms a booking can be placed in, for the Resource picker in the modal.
  const [rooms, setRooms] = useState<
    Array<{ id: string; name: string; type: string }>
  >([]);
  const [isSavingResource, setIsSavingResource] = useState(false);
  // Service lines on the open appointment, and the catalogue they are picked
  // from. Loaded per-appointment rather than with the calendar: most bookings
  // are opened without ever touching services.
  const [apptServices, setApptServices] = useState<AppointmentServiceLine[]>([]);
  const [serviceCatalogue, setServiceCatalogue] = useState<
    Array<{
      id: string;
      name: string;
      baseCost: string;
      code: string | null;
      category: string | null;
      // Carried on the row rather than looked up later: the picker and every
      // booking card read the service's colour, and dropping it here is what
      // used to leave the calendar on its fallback palette until a save.
      calendarColor: string | null;
      branchPrices: ServiceBranchPrice[];
    }>
  >([]);
  // Procedure packages, offered alongside individual procedures. Kept separate
  // because they are added differently: a package goes on as one line at the
  // package price, not as its constituent procedures at their own prices —
  // charging the parts would throw away the discount that makes it a package.
  const [servicePackages, setServicePackages] = useState<
    Array<{ id: string; name: string; price: number }>
  >([]);
  // Consultation-side services (Medical Masters → Services). Offered in the same
  // picker as procedures so reception has one list, and maintainable without
  // leaving the booking: the picker can open the master's own create form.
  const [consultationServices, setConsultationServices] = useState<
    Array<{
      id: string;
      name: string;
      visitType: string;
      price: number;
      calendarColor: string | null;
      branchPrices: ServiceBranchPrice[];
    }>
  >([]);
  const [isServicePickerOpen, setIsServicePickerOpen] = useState(false);
  const [isSavingService, setIsSavingService] = useState(false);
  // Open when reception is dropping a booking and owes us a reason.
  const [dropReasonDialog, setDropReasonDialog] = useState<{
    appointmentId: string;
    status: AppointmentDropStatus;
    patientLabel: string;
  } | null>(null);
  const fallbackPollingRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  // The grid, its lane headers and its time gutter scroll as one, which the
  // shared viewport hook keeps in step for both calendars.
  const {
    bodyRef: calendarScrollRef,
    headerRef: docHeaderScrollRef,
    gutterRef: timeGutterScrollRef,
    scrollTop: calendarScrollTop,
    onBodyScroll,
    scrollBodyTo: scrollCalendarTo,
  } = useCalendarScrollSync();
  // Tracks the date we've already auto-scrolled to 9 AM for, so the Live
  // refresh (which recreates the slot-layout memos every few seconds) can't
  // keep yanking the calendar back to the top.
  const autoScrolledDateKeyRef = useRef<string | null>(null);
  const visibleDoctorsPreferenceKey = useMemo(
    () => buildVisibleDoctorsPreferenceKey(calendarBranch?.id, authUserId),
    [calendarBranch?.id, authUserId],
  );
  const unpaidStartForm = useForm<UnpaidStartReasonFormValues>({
    resolver: zodResolver(unpaidStartReasonFormSchema),
    defaultValues: {
      reasonOption: "",
      reasonOther: "",
    },
  });
  const unpaidStartReasonOption = useWatch({
    control: unpaidStartForm.control,
    name: "reasonOption",
  });
  const dropReasonForm = useForm<AppointmentDropReasonFormValues>({
    resolver: zodResolver(appointmentDropReasonFormSchema),
    defaultValues: {
      reasonOption: "",
      reasonOther: "",
    },
  });
  const dropReasonOption = useWatch({
    control: dropReasonForm.control,
    name: "reasonOption",
  });

  // Track screen size for mobile responsiveness
  const isMobile = useCalendarIsMobile();

  /*
   * Fold the shell's navigation rail away while this screen is open.
   *
   * A day of six doctors is already wider than a laptop at the 240px a column
   * needs, and the sidebar beside it now takes a third — so the 48px rail was
   * being paid for out of the grid. Every module it lists is still one click
   * away in the header, and it slides back the moment this screen unmounts.
   */
  useFullWidthWorkspace();

  // ─── Helper to close sidebar ───
  const closeSidebar = useCallback(() => {
    setSidebarOpen(false);
    setSelectedAppt(null);
    setSelectedSlot(null);
    // The setter is `useState`'s own and so is stable, but it now arrives
    // through a hook rather than being declared here, which the lint rule
    // cannot see through — declared rather than silenced.
  }, [setSidebarOpen]);

  // ─── Real-time clock (updates every second) ────────
  const now = useCalendarClock();

  const currentDayName = getDayOfWeek(currentDate);

  const dateKey = formatDateKey(currentDate);
  // Day view shows the shared multi-doctor calendar, so any role can see other
  // doctors' bookings colour-coded per doctor. Week view reuses the date-column
  // lanes to lay one doctor's next seven days side by side. This was previously
  // pinned to `false`, which left the Week toggle switching nothing but the
  // navigation step.
  const isDoctorDateColumnsMode = viewMode === "week";
  const doctorDateColumnDates = useMemo(
    () =>
      Array.from({ length: DOCTOR_DATE_COLUMN_COUNT }, (_, index) =>
        addDaysToDate(currentDate, index),
      ),
    [currentDate],
  );
  const doctorDateColumnKeys = useMemo(
    () => buildDoctorDateLaneKeys(currentDate, DOCTOR_DATE_COLUMN_COUNT),
    [currentDate],
  );
  const appointmentDateKeysToLoad = useMemo(
    () => (isDoctorDateColumnsMode ? doctorDateColumnKeys : [dateKey]),
    [dateKey, doctorDateColumnKeys, isDoctorDateColumnsMode],
  );
  const appointmentDateRange = useMemo(() => {
    const sortedDateKeys = [...appointmentDateKeysToLoad].sort();
    return {
      dateFrom: sortedDateKeys[0] ?? dateKey,
      dateTo: sortedDateKeys[sortedDateKeys.length - 1] ?? dateKey,
    };
  }, [appointmentDateKeysToLoad, dateKey]);
  const rawAppointments = useMemo(() => apiAppointments, [apiAppointments]);

  // Doctor column colours from Settings › Appearance, declared as the
  // `--cal-doctor-<id>` variables `getDoctorCalendarColor` reads.
  const [doctorCalendarColors, setDoctorCalendarColors] = useState<
    Record<string, string | null>
  >({});
  const doctorColorCss = useMemo(
    () => renderAppearanceCss(buildDoctorColorVariables(doctorCalendarColors)),
    [doctorCalendarColors],
  );

  useEffect(() => {
    const loadMetadata = async () => {
      const schedulePromise = schedulesService.getSchedules(
        { branchId: calendarBranch?.id, archived: false },
        { page: 1, pageSize: 100 },
        { field: "createdAt", direction: "DESC" },
      );
      // No patient prefetch any more. Its only consumer was the sidebar booking
      // form, and the reception wizard searches patients on demand — so this was
      // 50 patient records fetched on every calendar load and thrown away, plus
      // a permission error for any doctor without patient-list rights.
      const doctorsPromise = appointmentsService.getAppointmentDoctors();

      const [scheduleResult, doctorsResult] = await Promise.allSettled([
        schedulePromise,
        doctorsPromise,
      ]);

      // The colours a clinic set for its doctors in Settings › Appearance.
      if (doctorsResult.status === "fulfilled") {
        setDoctorCalendarColors(
          Object.fromEntries(
            doctorsResult.value
              .filter((doctor) => doctor.calendarColor)
              .map((doctor) => [doctor.id, doctor.calendarColor ?? null]),
          ),
        );
      }

      if (scheduleResult.status === "fulfilled") {
        /*
         * Doctor columns, not staff columns.
         *
         * `GET /schedules` returns a schedule for anyone who has one, and a
         * therapist legitimately does — their rota is managed on the same
         * screen. This calendar is the OPD one, so a rota is not enough to earn
         * a column: the person also has to be a doctor, which is what the
         * doctor list answers. A therapist reached the column picker this way
         * even after the doctor list stopped returning them.
         *
         * Only applied when that list actually loaded. It is fetched with
         * `allSettled`, and treating a failed fetch as "nobody is a doctor"
         * would empty the calendar rather than degrade it.
         */
        const doctorIds =
          doctorsResult.status === "fulfilled"
            ? new Set(doctorsResult.value.map((doctor) => doctor.id))
            : null;

        const scheduled: DoctorSchedule[] = scheduleResult.value.data
          .filter(
            (schedule) => !doctorIds || doctorIds.has(schedule.doctor.id),
          )
          .map(
          (schedule) => ({
            id: schedule.id,
            doctorId: schedule.doctor.id,
            doctorName: schedule.doctor.fullName,
            department: schedule.department.name,
            specialization: schedule.doctor.specialization ?? "",
            avatar: schedule.doctor.fullName
              .split(" ")
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase(),
            color: getDoctorCalendarColor(schedule.doctor.id),
            sessions: schedule.sessions,
            // Anchors "alternate weeks" sittings, as the server does.
            anchorDate: schedule.createdAt
              ? new Date(schedule.createdAt).toISOString().slice(0, 10)
              : null,
            departmentId: schedule.department.id,
            branchId: schedule.branch.id,
          }),
        );
        // Also include active doctors who don't have a schedule yet, so EVERY
        // doctor is selectable in the booking dropdown (previously only doctors
        // with a schedule appeared). They show with no sessions, i.e. no
        // bookable slots, until a schedule is configured for them.
        const scheduledDoctorIds = new Set(
          scheduled.map((item) => item.doctorId),
        );
        const unscheduled: DoctorSchedule[] =
          doctorsResult.status === "fulfilled"
            ? doctorsResult.value
                .filter((doctor) => !scheduledDoctorIds.has(doctor.id))
                .map((doctor) => ({
                  id: `doctor-${doctor.id}`,
                  doctorId: doctor.id,
                  doctorName: doctor.fullName,
                  department: doctor.departmentName?.trim() || "Department",
                  specialization: doctor.specialization ?? "",
                  avatar: doctor.fullName
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase(),
                  color: getDoctorCalendarColor(doctor.id),
                  sessions: [],
                  departmentId: doctor.departmentId ?? undefined,
                  branchId: doctor.branchId ?? calendarBranch?.id,
                }))
            : [];
        setSchedules([...scheduled, ...unscheduled]);
      } else {
        setSchedules([]);
      }

      const scheduleError =
        scheduleResult.status === "rejected" ? scheduleResult.reason : null;
      // A doctor viewing the shared calendar may legitimately lack schedule-read
      // rights; that is not worth a toast on every load.
      const shouldSuppressToast =
        isDoctorDateColumnsMode && isPermissionDeniedError(scheduleError);

      if (scheduleError && !shouldSuppressToast) {
        toast.error(
          scheduleError instanceof Error
            ? scheduleError.message
            : "Failed to load appointment metadata",
        );
      }
    };

    void loadMetadata();
  }, [calendarBranch?.id, isDoctorDateColumnsMode]);

  // Rooms for the Resource picker. Branch-scoped, so a booking can only be put
  // in a room the branch actually has.
  useEffect(() => {
    let active = true;
    const loadRooms = async () => {
      try {
        const list = await procedureRoomsService.listRoomsForBranch(
          calendarBranch?.id,
        );
        if (active) {
          setRooms(
            list.map((room) => ({
              id: room.id,
              name: room.name,
              type: room.type,
            })),
          );
        }
      } catch {
        // Losing the room list only costs the picker; the rest of the page works.
        if (active) {
          setRooms([]);
        }
      }
    };
    void loadRooms();
    // The services a line can be added from. Active only — a retired procedure
    // must not be offered, though lines already added to past bookings keep
    // their own snapshot of it.
    const loadServiceCatalogue = async () => {
      try {
        const response = await procedureCatalogService.listProcedures(
          { status: "Active", branchId: calendarBranch?.id },
          { pageSize: 100 },
        );
        if (active) {
          setServiceCatalogue(
            response.data.map((item) => ({
              id: item.id,
              name: item.name,
              baseCost: String(item.baseCost ?? 0),
              code: item.code ?? null,
              category: item.category ?? null,
              calendarColor: item.calendarColor ?? null,
              branchPrices: item.branchPrices ?? [],
            })),
          );
        }
      } catch {
        // Losing the catalogue only costs the picker; custom lines still work.
        if (active) {
          setServiceCatalogue([]);
        }
      }
    };

    // Packages load separately, and a failure here must not take the procedure
    // list with it — a tenant with no packages configured is normal.
    const loadServicePackages = async () => {
      try {
        // The calendar's branch, like the rooms and services beside it.
        const response = await procedurePackagesService.listPackages(
          { status: "Active", branchId: calendarBranch?.id },
          { pageSize: 100 },
        );
        if (active) {
          setServicePackages(
            response.data.map((item) => ({
              id: item.id,
              name: item.name,
              // What the booking charges: package price + room + GST.
              price: Number(item.finalPrice ?? 0),
            })),
          );
        }
      } catch {
        if (active) {
          setServicePackages([]);
        }
      }
    };

    // Consultation services fail independently too: a clinic that has not set
    // any up yet still gets procedures and packages in the picker.
    const loadConsultationServices = async () => {
      try {
        const response = await consultationServicesService.listServices({
          status: "Active",
          pageSize: 100,
          branchId: calendarBranch?.id,
        });
        if (active) {
          setConsultationServices(
            response.data.map((item) => ({
              id: item.id,
              name: item.name,
              visitType: item.visitType ?? "",
              price: Number(item.price ?? 0),
              calendarColor: item.calendarColor ?? null,
              branchPrices: item.branchPrices ?? [],
            })),
          );
        }
      } catch {
        if (active) {
          setConsultationServices([]);
        }
      }
    };

    void loadServiceCatalogue();
    void loadServicePackages();
    void loadConsultationServices();
    return () => {
      active = false;
    };
  }, [calendarBranch?.id]);

  /** Re-read just the procedure catalogue, after the sheet saves one. */
  const reloadServiceCatalogue = useCallback(async () => {
    try {
      const response = await procedureCatalogService.listProcedures(
        { status: "Active", branchId: calendarBranch?.id },
        { pageSize: 100 },
      );
      setServiceCatalogue(
        response.data.map((item) => ({
          id: item.id,
          name: item.name,
          baseCost: String(item.baseCost ?? 0),
          code: item.code ?? null,
          category: item.category ?? null,
          calendarColor: item.calendarColor ?? null,
          branchPrices: item.branchPrices ?? [],
        })),
      );
    } catch {
      // The list the picker already holds stays usable; nothing to report.
    }
  }, [calendarBranch?.id]);

  /** Re-read just the consultation services, after the sheet saves one. */
  const reloadConsultationServices = useCallback(async () => {
    try {
      const response = await consultationServicesService.listServices({
        status: "Active",
        pageSize: 100,
        branchId: calendarBranch?.id,
      });
      setConsultationServices(
        response.data.map((item) => ({
          id: item.id,
          name: item.name,
          visitType: item.visitType ?? "",
          price: Number(item.price ?? 0),
          calendarColor: item.calendarColor ?? null,
          branchPrices: item.branchPrices ?? [],
        })),
      );
    } catch {
      // The list the picker already holds stays usable; nothing to report.
    }
  }, [calendarBranch?.id]);

  const loadAppointments = useCallback(
    async (showFailureToast = true, showLoader = true) => {
      if (!calendarBranch?.id) {
        setApiAppointments([]);
        setIsLoadingAppointments(false);
        return;
      }

      try {
        if (showLoader) {
          setIsLoadingAppointments(true);
        }
        const response = await appointmentsService.getAppointments(
          {
            branchId: calendarBranch.id,
            dateFrom: appointmentDateRange.dateFrom,
            dateTo: appointmentDateRange.dateTo,
            // Shared calendar: show every doctor's bookings (not just the
            // signed-in doctor's own), colour-coded per doctor.
            includeAllDoctors: true,
          },
          { page: 1, pageSize: 100 },
          { field: "startTime", direction: "ASC" },
        );

        const merged = (response.data ?? [])
          .map(mapApiAppointmentToCalendarItem)
          .sort((left, right) => {
            const dateDiff = left.date.localeCompare(right.date);
            if (dateDiff !== 0) {
              return dateDiff;
            }
            return left.time.localeCompare(right.time);
          });

        setApiAppointments(merged);
        setStatusOverrides({});
      } catch (error) {
        if (showFailureToast) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to load appointments",
          );
        }
      } finally {
        if (showLoader) {
          setIsLoadingAppointments(false);
        }
      }
    },
    [
      calendarBranch?.id,
      appointmentDateRange.dateFrom,
      appointmentDateRange.dateTo,
    ],
  );

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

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
    let unsubscribeStream: (() => void) | null = null;

    const applyCalendarSnapshot = (
      snapshot: AppointmentCalendarStreamSnapshot,
    ) => {
      const merged = snapshot.items
        .map(mapApiAppointmentToCalendarItem)
        .sort((left, right) => {
          const dateDiff = left.date.localeCompare(right.date);
          if (dateDiff !== 0) {
            return dateDiff;
          }
          return left.time.localeCompare(right.time);
        });

      setApiAppointments(merged);
      setStatusOverrides({});
      setIsLoadingAppointments(false);
    };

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
        void loadAppointments(false, false);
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

      unsubscribeStream?.();
      unsubscribeStream = appointmentsService.subscribeCalendarStream(
        {
          dateFrom: appointmentDateRange.dateFrom,
          dateTo: appointmentDateRange.dateTo,
          branchId: calendarBranch?.id,
          // Shared calendar: stream every doctor's bookings, colour-coded.
          includeAllDoctors: true,
        },
        (snapshot) => {
          if (isDisposed) {
            return;
          }
          stopPollingFallback();
          applyCalendarSnapshot(snapshot);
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
      unsubscribeStream?.();
      unsubscribeStream = null;
      stopPollingFallback();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
  }, [
    calendarBranch?.id,
    appointmentDateRange.dateFrom,
    appointmentDateRange.dateTo,
    isAutoRefresh,
    loadAppointments,
  ]);

  // Apply status overrides so quick-status changes reflect everywhere
  const allAppointments = useMemo(() => {
    if (Object.keys(statusOverrides).length === 0) return rawAppointments;
    return rawAppointments.map((a) =>
      statusOverrides[a.id] ? { ...a, status: statusOverrides[a.id] } : a,
    );
  }, [rawAppointments, statusOverrides]);

  // What the grid draws. The counters keep reading `allAppointments`, so the
  // numbers stay put while a filter is applied instead of collapsing to the
  // one status you just selected.
  const visibleAppointments = useMemo(() => {
    if (!statusFilter) {
      return allAppointments;
    }
    return allAppointments.filter((a) => a.status === statusFilter);
  }, [allAppointments, statusFilter]);

  // Quick status updater with progress toast
  const statusUpdateTimerRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const clearPendingStatusUpdate = useCallback((apptId: string) => {
    const timer = statusUpdateTimerRef.current[apptId];
    if (timer) {
      clearTimeout(timer);
      delete statusUpdateTimerRef.current[apptId];
    }
    setPendingStatusUpdates((current) => {
      if (!(apptId in current)) {
        return current;
      }

      const next = { ...current };
      delete next[apptId];
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      Object.values(statusUpdateTimerRef.current).forEach((timer) =>
        clearTimeout(timer),
      );
      statusUpdateTimerRef.current = {};
    };
  }, []);

  // The booking whose payment is being collected; null keeps the popup closed.
  const [paymentAppt, setPaymentAppt] =
    useState<AppointmentPaymentTarget | null>(null);
  // The patient the Message icon is contacting (WhatsApp / Email / Call).
  const [contactAppt, setContactAppt] = useState<PatientContactTarget | null>(
    null,
  );
  // The visit's bill, opened over the appointment popup by "Raise a bill".
  const [billAppt, setBillAppt] = useState<AppointmentBillTarget | null>(
    null,
  );
  // A payment taken from the bill goes back to the bill, so the desk sees it
  // settle; one taken from the day's list just closes.
  const [paymentReturnsToBill, setPaymentReturnsToBill] =
    useState<AppointmentBillTarget | null>(null);

  const applyQuickStatusUpdate = useCallback(
    (apptId: string, newStatus: Appointment["status"]) => {
      setStatusOverrides((prev) => ({ ...prev, [apptId]: newStatus }));
      setApiAppointments((previous) =>
        previous.map((appointment) =>
          appointment.id === apptId
            ? { ...appointment, status: newStatus }
            : appointment,
        ),
      );
      setSelectedAppt((prev) =>
        prev && prev.id === apptId ? { ...prev, status: newStatus } : prev,
      );
    },
    [],
  );

  const handleQuickStatus = (
    apptId: string,
    newStatus: Appointment["status"],
    cancellationReason?: string,
  ) => {
    // Skip if same status already
    const currentAppt = allAppointments.find((a) => a.id === apptId);
    if (currentAppt && currentAppt.status === newStatus) return;
    if (pendingStatusUpdates[apptId]) return;

    // The backend refuses this too; saying so here avoids offering the
    // "start without payment" override for a checkout that is still open.
    if (
      isConsultationStartStatus(newStatus) &&
      isAwaitingOnlinePaymentBooking(currentAppt)
    ) {
      toast.error(AWAITING_PAYMENT_START_BLOCKED_MESSAGE);
      return;
    }

    // Dropping a booking has to be explained. Ask first, then come back through
    // here with the reason rather than firing the update and asking after.
    if (
      (newStatus === "Cancelled" || newStatus === "Not Available") &&
      !cancellationReason
    ) {
      dropReasonForm.reset({ reasonOption: "", reasonOther: "" });
      setDropReasonDialog({
        appointmentId: apptId,
        status: newStatus,
        patientLabel: currentAppt ? currentAppt.patientName : "Appointment",
      });
      return;
    }

    setPendingStatusUpdates((current) => ({ ...current, [apptId]: newStatus }));

    const patientLabel = currentAppt ? currentAppt.patientName : "Appointment";

    // Show a custom toast with animated progress bar
    const toastId = toast.custom(
      (id) => (
        <div className="w-[356px] bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg overflow-hidden">
          <div className="px-3.5 py-2.5 flex items-center gap-2.5">
            <div
              className={`w-2 h-2 rounded-full shrink-0 ${STATUS_DOTS[newStatus] || "bg-gray-400"}`}
            />
            <div className="min-w-0 flex-1">
              <p
                className="text-xs text-gray-900 dark:text-white truncate"
                style={{ fontWeight: 600 }}
              >
                Updating to {newStatus}
              </p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate mt-0.5">
                {patientLabel}
              </p>
            </div>
            <button
              onClick={() => {
                clearPendingStatusUpdate(apptId);
                toast.dismiss(id);
              }}
              className="text-[0.625rem] px-2 py-1 rounded-md border border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
            >
              Undo
            </button>
          </div>
          <div className="h-[3px] bg-gray-100 dark:bg-zinc-800">
            <div
              className="h-full rounded-r-full"
              style={{
                backgroundColor: "var(--brand-primary)",
                animation: "statusProgress 1.5s linear forwards",
              }}
            />
          </div>
        </div>
      ),
      { duration: 1800 },
    );

    // After progress completes, apply the actual status change
    statusUpdateTimerRef.current[apptId] = setTimeout(async () => {
      try {
        delete statusUpdateTimerRef.current[apptId];
        await appointmentsService.updateAppointmentStatus(apptId, {
          status: mapUiStatusToApiStatus(newStatus),
          ...(cancellationReason ? { cancellationReason } : {}),
        });
        applyQuickStatusUpdate(apptId, newStatus);
        toast.dismiss(toastId);
        toast.custom(
          () => (
            <div className="w-[356px] bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg overflow-hidden">
              <div className="px-3.5 py-2.5 flex items-center gap-2.5">
                <div className="w-4 h-4 rounded-full bg-emerald-500/15 flex items-center justify-center shrink-0">
                  <svg
                    className="w-2.5 h-2.5 text-emerald-500"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={3}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="text-xs text-gray-900 dark:text-white truncate"
                    style={{ fontWeight: 600 }}
                  >
                    Status updated to {newStatus}
                  </p>
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate mt-0.5">
                    {patientLabel}
                  </p>
                </div>
              </div>
            </div>
          ),
          { duration: 2000 },
        );
      } catch (error) {
        toast.dismiss(toastId);
        const errorMessage =
          error instanceof Error
            ? error.message
            : "Failed to update appointment status";

        if (
          canBypassUnpaidConsultationGate &&
          isUnpaidConsultationGateError(newStatus, errorMessage)
        ) {
          unpaidStartForm.reset({
            reasonOption: "",
            reasonOther: "",
          });
          setUnpaidStartDialog({
            appointmentId: apptId,
            patientLabel,
          });
          return;
        }

        toast.error(errorMessage);
      } finally {
        setPendingStatusUpdates((current) => {
          if (!(apptId in current)) {
            return current;
          }

          const next = { ...current };
          delete next[apptId];
          return next;
        });
      }
    }, 1500);
  };

  const handleRetryMeeting = async (appointment: Appointment) => {
    if (pendingMeetingRetries[appointment.id]) {
      return;
    }

    try {
      setPendingMeetingRetries((current) => ({
        ...current,
        [appointment.id]: true,
      }));
      const updated = await appointmentsService.retryAppointmentMeeting(
        appointment.id,
      );
      const nextAppointment = mapApiAppointmentToCalendarItem(updated);
      setApiAppointments((previous) =>
        previous.map((item) =>
          item.id === appointment.id ? { ...item, ...nextAppointment } : item,
        ),
      );
      setSelectedAppt((current) =>
        current?.id === appointment.id
          ? { ...current, ...nextAppointment }
          : current,
      );
      const meeting = updated.meeting;
      if (meeting?.joinUrl) {
        toast.success("Meeting link is ready");
        return;
      }
      if (meeting?.status === "failed") {
        toast.error(meeting.failureReason || "Meeting link generation failed");
        return;
      }
      toast.warning("Meeting link generation is still pending");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to generate meeting link",
      );
    } finally {
      setPendingMeetingRetries((current) => {
        const next = { ...current };
        delete next[appointment.id];
        return next;
      });
    }
  };

  const handleConfirmDropReason = dropReasonForm.handleSubmit((values) => {
    if (!dropReasonDialog) {
      return;
    }
    const reason = resolveAppointmentDropReason(
      values.reasonOption,
      values.reasonOther,
    );
    if (!reason) {
      // The schema already guards this; belt and braces so a blank reason can
      // never reach the API, which would reject it.
      dropReasonForm.setError("reasonOther", {
        message: "Reason is required.",
      });
      return;
    }
    const { appointmentId, status } = dropReasonDialog;
    setDropReasonDialog(null);
    handleQuickStatus(appointmentId, status, reason);
  });

  const handleConfirmStartUnpaid = unpaidStartForm.handleSubmit(
    async (values) => {
      if (!unpaidStartDialog || isSubmittingUnpaidStart) {
        return;
      }

      const reason =
        values.reasonOption === "other"
          ? (values.reasonOther ?? "").trim()
          : values.reasonOption;

      try {
        setIsSubmittingUnpaidStart(true);
        const updated = await appointmentsService.startConsultationUnpaid(
          unpaidStartDialog.appointmentId,
          { reason },
        );
        const nextStatus = mapApiStatusToUiStatus(updated.status);
        applyQuickStatusUpdate(unpaidStartDialog.appointmentId, nextStatus);
        toast.success(`Status updated to ${nextStatus}`, {
          description: unpaidStartDialog.patientLabel,
        });
        setUnpaidStartDialog(null);
        unpaidStartForm.reset({
          reasonOption: "",
          reasonOther: "",
        });
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to start consultation without payment",
        );
      } finally {
        setIsSubmittingUnpaidStart(false);
      }
    },
  );

  // Stats — shared with the counter strip and the status filter chips.
  const stats = useMemo(
    () => countAppointmentsByStatus(allAppointments),
    [allAppointments],
  );

  // Consultation services and procedures read as one list: both answer "what
  // is this visit for". Declared here because the grid's colours and legend
  // need them, not only the picker.
  const servicePickerOptions = useMemo<ServicePickerOption[]>(
    () =>
      buildServicePickerOptions({
        consultationServices,
        procedures: serviceCatalogue,
        // Prices a line at what this branch charges, where it charges its own.
        branchId: calendarBranch?.id ?? null,
      }),
    [calendarBranch?.id, consultationServices, serviceCatalogue],
  );

  // Counter chips double as filters: clicking one narrows the grid to that
  // status, clicking it again clears.
  const statusChips = useMemo(
    () =>
      [
        { key: "Scheduled" as const, label: "Scheduled", count: stats.scheduled },
        { key: "Confirmed" as const, label: "Confirmed", count: stats.confirmed },
        { key: "Waiting" as const, label: "Waiting", count: stats.waiting },
        { key: "Engaged" as const, label: "Engaged", count: stats.engaged },
        { key: "Checked Out" as const, label: "Checked Out", count: stats.checkedOut },
        // A card each, always shown, like the stages of the day — so every
        // status a clinic colours in Settings › Appearance has its own counter.
        { key: "Cancelled" as const, label: "Cancelled", count: stats.cancelled },
        {
          key: "Not Available" as const,
          label: "Not Available",
          count: stats.notAvailable,
        },
      ],
    [stats],
  );

  /**
   * The toolbar counters, in the shape the shared calendar shell renders.
   *
   * Colours come from the appointment status vocabulary, which the shell knows
   * nothing about — it is handed class strings. There is no "Not Confirmed"
   * box: it was every Scheduled booking under a second name, and the cards in
   * it said "Scheduled", which read as a mistake. Scheduled is that list.
   */
  const calendarStatusChips = useMemo<CalendarStatusChip[]>(() => {
    return statusChips.map((chip) => {
      const meta = getAppointmentStatusMeta(chip.key);
      return {
        key: chip.key,
        label: chip.label,
        count: chip.count,
        // Drawn in the status's own colour rather than a tenth of it. The
        // accent is a `var()`, so a clinic that repaints its statuses in
        // Settings › Appearance repaints these counters with them.
        color: meta.accent,
        badgeClassName: meta.badge,
        dotClassName: meta.dot,
      };
    });
  }, [statusChips]);

  // Whether the current inputs would actually produce a query.
  const canRunSearch = useMemo(
    () => shouldRunAppointmentSearch(searchQuery, searchStatus, searchScope),
    [searchQuery, searchScope, searchStatus],
  );

  const clearStatusFilter = useCallback(() => setStatusFilter(null), []);

  const toggleStatusFilter = useCallback((next: AppointmentStatusFilter) => {
    setStatusFilter((current) => (current === next ? null : next));
  }, []);

  const appointmentCountByDoctor = useMemo(() => {
    const counts = new Map<string, number>();

    allAppointments.forEach((appointment) => {
      counts.set(
        appointment.doctorId,
        (counts.get(appointment.doctorId) ?? 0) + 1,
      );
    });

    return counts;
  }, [allAppointments]);

  // Shared display comparator: logged-in doctor first, then doctors working
  // today, then by appointment count (busiest first), then by name.
  const compareDoctorsForDisplay = useCallback(
    (left: DoctorSchedule, right: DoctorSchedule) => {
      const worksToday = (doc: DoctorSchedule) =>
        doc.sessions.some(
          (s) => s.status === "active" && s.day === currentDayName,
        );

      const selfDiff =
        Number(right.doctorId === authUserId) -
        Number(left.doctorId === authUserId);
      if (selfDiff !== 0) {
        return selfDiff;
      }

      const worksTodayDiff =
        Number(worksToday(right)) - Number(worksToday(left));
      if (worksTodayDiff !== 0) {
        return worksTodayDiff;
      }

      const appointmentCountDiff =
        (appointmentCountByDoctor.get(right.doctorId) ?? 0) -
        (appointmentCountByDoctor.get(left.doctorId) ?? 0);
      if (appointmentCountDiff !== 0) {
        return appointmentCountDiff;
      }

      return left.doctorName.localeCompare(right.doctorName);
    },
    [appointmentCountByDoctor, authUserId, currentDayName],
  );

  const activeDoctors = useMemo(() => {
    const worksToday = (doc: DoctorSchedule) =>
      doc.sessions.some(
        (s) => s.status === "active" && s.day === currentDayName,
      );
    const hasAnyActiveSession = (doc: DoctorSchedule) =>
      doc.sessions.some((s) => s.status === "active");

    return schedules
      .filter((doc) => {
        // Doctor viewers see every clinic doctor that has a configured schedule
        // (plus themselves) as a column, regardless of whether they work today —
        // off-duty colleagues simply render an empty column. Everyone else only
        // sees doctors rostered for the current day.
        if (isDoctorViewer) {
          return hasAnyActiveSession(doc) || doc.doctorId === authUserId;
        }
        return worksToday(doc);
      })
      .sort(compareDoctorsForDisplay);
  }, [
    schedules,
    currentDayName,
    isDoctorViewer,
    authUserId,
    compareDoctorsForDisplay,
  ]);

  // The full clinic doctor list (scheduled + unscheduled colleagues fetched
  // from GET /appointments/meta/doctors). The "Select visible doctors" picker
  // and any explicitly-picked columns draw from this so a logged-in doctor can
  // surface ANY colleague — not just those with an active schedule. The default
  // auto-shown columns still come from `activeDoctors`.
  const allSelectableDoctors = useMemo(
    () => [...schedules].sort(compareDoctorsForDisplay),
    [schedules, compareDoctorsForDisplay],
  );

  useEffect(() => {
    setSelectedVisibleDoctorIds(
      readStoredVisibleDoctorIds(visibleDoctorsPreferenceKey),
    );
    setLoadedVisibleDoctorsKey(visibleDoctorsPreferenceKey);
  }, [visibleDoctorsPreferenceKey]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    // The selection in hand was read for another key — the user or the branch
    // has just resolved and the read effect has not caught up. Writing now
    // would put the old key's picks under the new key, or, on a first load,
    // erase the new key's picks with an empty initial state. That is the whole
    // reason this holds a key rather than a boolean.
    if (loadedVisibleDoctorsKey !== visibleDoctorsPreferenceKey) {
      return;
    }

    if (selectedVisibleDoctorIds.length === 0) {
      window.localStorage.removeItem(visibleDoctorsPreferenceKey);
      return;
    }

    window.localStorage.setItem(
      visibleDoctorsPreferenceKey,
      JSON.stringify(selectedVisibleDoctorIds),
    );
  }, [
    loadedVisibleDoctorsKey,
    selectedVisibleDoctorIds,
    visibleDoctorsPreferenceKey,
  ]);

  useEffect(() => {
    /*
     * Drop picks for doctors who are no longer on the list — but only once
     * there *is* a list.
     *
     * An empty roster means "not fetched yet" far more often than it means
     * "this clinic has no doctors": the doctors arrive a moment after the first
     * render. Sanitising against an empty set filtered away every stored id,
     * which then read as "nobody has chosen" and made the writer above delete
     * the key. So the preference saved correctly, and the next page load wiped
     * it before anyone could see it.
     *
     * Skipping while the list is empty is also the right answer in the case
     * where it genuinely is: a branch with no doctors has no columns to show,
     * and switching to it should not erase the picks made for a branch that
     * has them.
     */
    if (allSelectableDoctors.length === 0) {
      return;
    }

    setSelectedVisibleDoctorIds((currentDoctorIds) => {
      const sanitized = sanitizeVisibleDoctorIds(
        allSelectableDoctors,
        currentDoctorIds,
      );
      // Same ids, same order — hand back the identical array so this does not
      // re-render, and does not retrigger the writer above, on every fetch.
      return sanitized.length === currentDoctorIds.length &&
        sanitized.every((id, index) => id === currentDoctorIds[index])
        ? currentDoctorIds
        : sanitized;
    });
  }, [allSelectableDoctors]);

  /**
   * The doctors somebody actually chose, as opposed to the ones shown by
   * default. Empty means nobody has chosen.
   *
   * The distinction matters because the default is itself a narrowing — it is
   * the doctors rostered today, which is not everyone the day's bookings can
   * name. A visiting consultant, or someone since taken off the roster, still
   * has patients on the calendar.
   */
  const explicitVisibleDoctorIds = useMemo(
    () => sanitizeVisibleDoctorIds(allSelectableDoctors, selectedVisibleDoctorIds),
    [allSelectableDoctors, selectedVisibleDoctorIds],
  );

  const visibleDoctorIds = useMemo(() => {
    // An explicit pick may reference any clinic doctor (from the full list);
    // with no pick, fall back to the auto-shown active doctors.
    if (explicitVisibleDoctorIds.length === 0) {
      return getDefaultVisibleDoctorIds(
        activeDoctors,
        DEFAULT_VISIBLE_DOCTOR_LIMIT,
      );
    }
    const sanitizedSet = new Set(explicitVisibleDoctorIds);
    return allSelectableDoctors
      .filter((doctor) => sanitizedSet.has(doctor.doctorId))
      .map((doctor) => doctor.doctorId);
  }, [activeDoctors, allSelectableDoctors, explicitVisibleDoctorIds]);

  const visibleDoctorIdSet = useMemo(
    () => new Set(visibleDoctorIds),
    [visibleDoctorIds],
  );

  const visibleDoctors = useMemo(
    () =>
      allSelectableDoctors.filter((doctor) =>
        visibleDoctorIdSet.has(doctor.doctorId),
      ),
    [allSelectableDoctors, visibleDoctorIdSet],
  );
  const optionalDoctors = useMemo<DoctorSchedule[]>(() => [], []);
  const extraVisibleDoctorIds = useMemo<string[]>(() => [], []);
  const hiddenDoctorCount = optionalDoctors.length;
  const handleToggleExtraDoctor = useCallback(() => {
    setIsMoreDoctorsOpen(false);
  }, []);

  // The rows of "Select visible doctors", the dialog shared with the
  // procedure calendar's "Select visible staff".
  const doctorVisibilityOptions = useMemo<CalendarVisibleLaneOption[]>(
    () =>
      allSelectableDoctors.map((doctor) => ({
        id: doctor.doctorId,
        name: doctor.doctorName,
        detail: doctor.specialization
          ? `${doctor.department} · ${doctor.specialization}`
          : doctor.department,
        searchText: `${doctor.doctorName} ${doctor.department} ${doctor.specialization}`,
        color: doctor.color,
        count: appointmentCountByDoctor.get(doctor.doctorId) ?? 0,
      })),
    [allSelectableDoctors, appointmentCountByDoctor],
  );

  const defaultVisibleDoctorIds = useMemo(
    () =>
      getDefaultVisibleDoctorIds(activeDoctors, DEFAULT_VISIBLE_DOCTOR_LIMIT),
    [activeDoctors],
  );

  /**
   * Whose bookings the week draws, or null for everybody's.
   *
   * In the day view the picker chooses which columns exist. A week column is a
   * day rather than a doctor, so there it chooses whose bookings are drawn in
   * it — same control, same meaning, and the only way to read one doctor's week
   * out of a clinic of eight.
   *
   * Null until somebody picks, because the default is not a choice: it is the
   * doctors rostered today, and a day's bookings can name someone who is not
   * on that roster — a visiting consultant, or a doctor since moved off it.
   * Filtering by the default dropped those bookings out of the grid while the
   * header still counted them and the sidebar still listed them, so a day
   * column read 0 next to a sidebar showing the booking. That is precisely
   * what "the appointments are not showing" looks like from the outside, and
   * it was true.
   *
   * A day column shows the whole day. Narrowing it is something you ask for.
   */
  const weekDoctorIdFilter = useMemo(() => {
    if (explicitVisibleDoctorIds.length === 0) {
      return null;
    }
    return new Set(explicitVisibleDoctorIds);
  }, [explicitVisibleDoctorIds]);

  const visibleWeekAppointments = useMemo(() => {
    if (!weekDoctorIdFilter) {
      return allAppointments;
    }
    return allAppointments.filter((appointment) =>
      weekDoctorIdFilter.has(appointment.doctorId),
    );
  }, [allAppointments, weekDoctorIdFilter]);

  /**
   * The week: seven days, side by side, all of them on screen.
   *
   * Subdividing each day by doctor was tried and reverted. It is what the
   * reference does, but the reference clinic rosters three doctors and this one
   * rosters eight — fifty-six columns, of which six fit, so a "week" showed a
   * day and the other six were somewhere off to the right. Seven columns that
   * are all visible is the thing being asked for.
   *
   * What was actually missing was never the columns: it was that a booking in
   * the week gave no clue whose it was. Every card carried the lane's single
   * colour and named only the patient. So the day stays one column and the
   * card says the doctor — see `showsAllDoctors`.
   */
  const doctorDateLanes = useMemo<CalendarLane[]>(() => {
    if (!isDoctorDateColumnsMode) {
      return [];
    }

    return doctorDateColumnDates.map((dateValue, index) => {
      const laneDateKey = formatDateKey(dateValue);
      const label = buildDoctorDateLaneLabel(dateValue, index);
      return {
        id: `date-lane-${laneDateKey}`,
        title: label.title,
        subtitle: label.subtitle,
        count: visibleWeekAppointments.filter(
          (appointment) => appointment.date === laneDateKey,
        ).length,
        color: "var(--brand-primary)",
        // No single doctor owns this column, which is what the cards inside it
        // have to make up for.
        doctorId: "",
        dateKey: laneDateKey,
        showsAllDoctors: true,
      };
    });
  }, [doctorDateColumnDates, isDoctorDateColumnsMode, visibleWeekAppointments]);

  const calendarLanes = useMemo<CalendarLane[]>(() => {
    if (isDoctorDateColumnsMode) {
      return doctorDateLanes;
    }

    if (visibleDoctors.length === 0 && allAppointments.length > 0) {
      const dedupedDoctorMap = new Map<
        string,
        { doctorId: string; doctorName: string; doctorColor: string }
      >();

      allAppointments.forEach((appointment) => {
        if (dedupedDoctorMap.has(appointment.doctorId)) {
          return;
        }
        dedupedDoctorMap.set(appointment.doctorId, {
          doctorId: appointment.doctorId,
          doctorName: appointment.doctorName,
          doctorColor:
            appointment.doctorColor || getDoctorCalendarColor(appointment.doctorId),
        });
      });

      return [...dedupedDoctorMap.values()].map((doctor) => ({
        id: doctor.doctorId,
        title: doctor.doctorName,
        count: allAppointments.filter(
          (appointment) => appointment.doctorId === doctor.doctorId,
        ).length,
        color: doctor.doctorColor,
        doctorId: doctor.doctorId,
        dateKey,
        isSelf: doctor.doctorId === authUserId,
      }));
    }

    return visibleDoctors.map((doctor) => ({
      id: doctor.doctorId,
      title: doctor.doctorName,
      count: allAppointments.filter(
        (appointment) => appointment.doctorId === doctor.doctorId,
      ).length,
      color: doctor.color,
      doctorId: doctor.doctorId,
      dateKey,
      isSelf: doctor.doctorId === authUserId,
    }));
  }, [
    allAppointments,
    authUserId,
    dateKey,
    doctorDateLanes,
    isDoctorDateColumnsMode,
    visibleDoctors,
  ]);

  /**
   * Why each column is shut, keyed by lane id.
   *
   * Computed per lane rather than per day because the two views ask different
   * questions: the day view lays several doctors across one date, the week view
   * lays one doctor across several dates. A lane carries both, so one lookup
   * serves both without either view special-casing the other.
   */
  /*
   * ─── Closures ──────────────────────────────────────
   *
   * Clinic holidays and doctor leave decide which columns can be booked into at
   * all, and both are read through the shared hook so the procedure calendar
   * withholds exactly the slots this one does.
   *
   * Each lane carries its own date because the doctor-date view puts a week of
   * them side by side: a holiday on Thursday must close Thursday's column and
   * leave the rest of the week open.
   */
  const { laneClosures, clinicHolidays, doctorLeaves } = useCalendarClosures({
    branchId: calendarBranch?.id ?? null,
    dateKey,
    lanes: calendarLanes,
  });

  /**
   * The branch closure to announce above the grid.
   *
   * Only a whole-branch closure earns the banner: it is one fact about the day
   * that every column shares, and repeating it as eight identical badges would
   * bury it. A single doctor's leave is the opposite — it belongs on that
   * doctor's column and nowhere else, so it is left to the header badge.
   */
  const bannerClosure = useMemo(
    () => findSharedLaneClosure(calendarLanes, laneClosures),
    [calendarLanes, laneClosures],
  );

  const smallestSlotDuration = useMemo(() => {
    const durations = visibleDoctors
      .flatMap((doctor) => doctor.sessions)
      .filter(
        (session) =>
          session.status === "active" && session.day === currentDayName,
      )
      .map((session) => session.slotDuration)
      .filter((duration) => duration > 0);

    return durations.length > 0
      ? Math.min(...durations)
      : DEFAULT_SLOT_DURATION;
  }, [visibleDoctors, currentDayName]);

  const timelineEntriesByLane = useMemo(() => {
    const map = new Map<string, DoctorTimelineEntry[]>();
    calendarLanes.forEach((lane) => {
      // A day lane holds the whole clinic's day; a doctor lane holds one
      // doctor's. Stated on the lane rather than read off the view mode, so the
      // grid does not have to know which view it is drawing.
      const laneAppointments = visibleAppointments.filter(
        (appointment) =>
          appointment.date === lane.dateKey &&
          (lane.showsAllDoctors
            ? !weekDoctorIdFilter ||
              weekDoctorIdFilter.has(appointment.doctorId)
            : appointment.doctorId === lane.doctorId),
      );
      const scheduledEntries = buildDoctorTimelineEntries(
        schedules,
        lane.doctorId,
        lane.dateKey,
        laneAppointments,
      );

      if (scheduledEntries.length > 0) {
        map.set(lane.id, scheduledEntries);
        return;
      }

      // Fallback when schedule metadata is unavailable (e.g., doctor lacks schedule permission):
      // still render booked appointments directly so OPD appointments remains usable.
      const appointmentsByTime = new Map<string, Appointment[]>();
      laneAppointments
        .sort((left, right) => timeToMinutes(left.time) - timeToMinutes(right.time))
        .forEach((appointment) => {
          const existingAppointments =
            appointmentsByTime.get(appointment.time) ?? [];
          existingAppointments.push(appointment);
          appointmentsByTime.set(appointment.time, existingAppointments);
        });

      const bookedOnlyEntries = [...appointmentsByTime.values()]
        .map((slotAppointments, index) => {
          const firstAppointment = slotAppointments[0];

          return {
            slotId: `${lane.id}-${firstAppointment.time}-${index}`,
            doctorId: lane.doctorId,
            date: lane.dateKey,
            time: firstAppointment.time,
            endTime: firstAppointment.endTime,
            type: firstAppointment.type,
            label: formatTime12(firstAppointment.time),
            isBooked: true,
            appointments: slotAppointments,
            appointment: firstAppointment,
          };
        })
        .sort(
          (left, right) => timeToMinutes(left.time) - timeToMinutes(right.time),
        );

      map.set(lane.id, bookedOnlyEntries);
    });
    return map;
  }, [visibleAppointments, calendarLanes, schedules, weekDoctorIdFilter]);

  const timeLabels = useMemo(() => buildCalendarTimeLabels(), []);

  // ─── Current time position for "now" indicator ─────
  const isToday = useMemo(() => isCalendarDateToday(currentDate), [currentDate]);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNowLine = isToday && isNowWithinCalendarWindow(nowMinutes);

  // Short time label for the now-line in gutter (e.g. "5:15")
  const nowTimeLabel = useMemo(() => formatCalendarNowLabel(now), [now]);

  const slotFrameStarts = useMemo(
    () => buildCalendarSlotFrameStarts(smallestSlotDuration),
    [smallestSlotDuration],
  );

  /**
   * How much room each slot needs.
   *
   * A slot showing three cards has to be three rows tall, and a slot that spans
   * several frames claims that height across every frame it covers — which is
   * what keeps the doctor columns aligned to one another.
   */
  const frameDemands = useMemo(() => {
    const demands: CalendarFrameDemand[] = [];

    timelineEntriesByLane.forEach((entries) => {
      entries.forEach((entry) => {
        const bookedAppointments =
          entry.appointments.length > 0
            ? entry.appointments
            : entry.appointment
              ? [entry.appointment]
              : [];

        if (bookedAppointments.length === 0) {
          return;
        }

        const hasOverflowAppointments =
          bookedAppointments.length > MAX_VISIBLE_BOOKINGS_PER_SLOT;
        const visibleAppointments = hasOverflowAppointments
          ? bookedAppointments.slice(0, MAX_VISIBLE_BOOKINGS_PER_SLOT)
          : bookedAppointments;
        const renderedCardCount =
          visibleAppointments.length + (hasOverflowAppointments ? 1 : 0);

        demands.push({
          startMinutes: timeToMinutes(entry.time),
          endMinutes: timeToMinutes(entry.endTime),
          height: minSlotHeight * renderedCardCount,
        });
      });
    });

    return demands;
  }, [minSlotHeight, timelineEntriesByLane]);

  // ─── Dynamic Hour Heights (stretch based on appointment density) ───
  const { slotFrameHeights, slotFrameTops, dynamicTotalHeight } = useMemo(
    () =>
      layoutCalendarSlotFrames({
        frameStarts: slotFrameStarts,
        frameDurationMinutes: smallestSlotDuration,
        minSlotHeight,
        // Padding so the 8am label is not clipped; grows with the label.
        topPadding: calendarTopPad,
        demands: frameDemands,
      }),
    [
      calendarTopPad,
      frameDemands,
      minSlotHeight,
      slotFrameStarts,
      smallestSlotDuration,
    ],
  );

  /**
   * Where a minute sits on this grid.
   *
   * Frames are counted from the window's start, because that is where
   * `buildCalendarSlotFrameStarts` lays them. They used to be counted from
   * midnight, which only lands on a real frame when the slot length divides
   * 8:00 — so a doctor on 35-minute (or 25, 45, 50) slots found no frame for
   * any time, every slot and label was placed at the top, and the column
   * looked empty. Nothing is clamped: every entry drawn here comes from a
   * session inside the window already.
   */
  const getTop = useCallback(
    (totalMinutes: number) =>
      getCalendarTimePosition(totalMinutes, slotFrameTops, slotFrameHeights, {
        frameDurationMinutes: smallestSlotDuration,
        fallbackSlotHeight: minSlotHeight,
        originMinutes: CALENDAR_START_MINUTES,
        totalHeight: dynamicTotalHeight,
      }),
    [
      dynamicTotalHeight,
      minSlotHeight,
      slotFrameHeights,
      slotFrameTops,
      smallestSlotDuration,
    ],
  );

  // Compute exact pixel position of "now" line (after slot frame layout is available)
  const nowLineTop = useMemo(
    () => (showNowLine ? getTop(nowMinutes) : 0),
    [getTop, nowMinutes, showNowLine],
  );

  useEffect(() => {
    const container = calendarScrollRef.current;
    if (!container) {
      return;
    }
    // Auto-scroll to the 9 AM start only ONCE per visible date. Previously this
    // effect re-ran on every Live refresh — the slot-layout memos
    // (slotFrameTops/slotFrameHeights) get fresh references each poll — which
    // reset the user's scroll position back to the top every few seconds.
    if (autoScrolledDateKeyRef.current === dateKey) {
      return;
    }
    if (slotFrameTops.size === 0) {
      // Slot layout not measured yet — wait for a later render for this date.
      return;
    }
    autoScrolledDateKeyRef.current = dateKey;
    scrollCalendarTo(getTop(9 * 60));
  }, [calendarScrollRef, dateKey, getTop, scrollCalendarTo, slotFrameTops]);

  // ���── Appointment Block ─────────────────────────────
  /**
   * Every route into booking goes through the Reception Booking wizard, so
   * reception always sees the patient snapshot and can add a procedure to the
   * same visit before confirming.
   */
  const openReceptionBooking = useCallback(
    (
      prefill: ReceptionBookingPrefill,
      /**
       * Opened from the appointment popup, which stays open underneath: closing
       * the wizard goes back to it rather than to the calendar.
       */
      { overAppointment = false }: { overAppointment?: boolean } = {},
    ) => {
      if (!overAppointment) {
        setSelectedAppt(null);
      }
      setReceptionBookingPrefill({ branchId: calendarBranch?.id, ...prefill });
    },
    [calendarBranch?.id],
  );

  const openEmptySlot = (entry: DoctorTimelineEntry) => {
    // The closed cell is already `disabled`, so this only catches a slot opened
    // some other way — a deep link, or a closure declared while the grid was
    // open. Refusing here keeps the wizard from being handed a date the booking
    // API will reject, which is what used to surface as a bare "No slots
    // available" or a silent jump to the next open day.
    const closure = describeLaneClosure({
      holidays: clinicHolidays,
      leaves: doctorLeaves,
      dateKey: entry.date,
      branchId: calendarBranch?.id ?? null,
      doctorId: entry.doctorId,
    });

    if (closure) {
      toast.error(`${closure.badge} — ${closure.reason}`);
      return;
    }

    if (!canBookVisit) {
      return;
    }

    setSelectedSlot(entry);
    openReceptionBooking({
      doctorId: entry.doctorId,
      date: entry.date,
      time: entry.time,
    });
  };

  const closeReceptionBooking = useCallback(() => {
    setReceptionBookingPrefill(null);
  }, []);

  /*
   * `?book=1` opens the booking wizard on arrival — the setup guide's "Create
   * booking" links here, so the first booking is made the way every later one
   * is, not on the old stand-alone form. Waits for the calendar's branch so
   * the wizard is scoped to it, and drops the parameter once used so a
   * refresh does not open the wizard again.
   */
  const bookParamAppliedRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || bookParamAppliedRef.current) {
      return;
    }
    const url = new URL(window.location.href);
    if (url.searchParams.get("book") !== "1" || !calendarBranch?.id) {
      return;
    }
    bookParamAppliedRef.current = true;
    url.searchParams.delete("book");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    setSelectedSlot(null);
    openReceptionBooking({ date: dateKey });
  }, [calendarBranch?.id, dateKey, openReceptionBooking]);

  const openBookedAppointment = (appointment: Appointment) => {
    setSelectedAppt(appointment);
    setSelectedSlot(null);
    setIsAppointmentModalOpen(true);
  };

  /**
   * Deep link: `?date=YYYY-MM-DD&appointmentId=…` lands the calendar on that
   * day with the booking already open. It is how a search answer — "aaj 12
   * appointments hain" — turns into the actual booking in one click.
   *
   * The date is applied as soon as it is read; the booking waits for that day's
   * appointments to arrive, and the ref makes both fire once so a later manual
   * date change is not yanked back.
   */
  /**
   * A booking just made, waiting for its row to arrive so it can be opened.
   *
   * Reception books, and the next thing they do is check it — the room, the
   * services, the follow-up date — so the booking opens itself rather than
   * making them find the card they have just created on a grid of forty slots.
   *
   * It cannot be opened directly from the wizard's result: that result is a
   * *visit* (ids, totals, a confirmation), and this modal edits an
   * `Appointment` as the calendar models it. So the id is held here and the
   * effect below claims it the moment the refetch brings the row in, which is
   * the same wait the deep link does for `?appointmentId=`.
   */
  const [pendingBookedAppointmentId, setPendingBookedAppointmentId] = useState<
    string | null
  >(null);

  const deepLinkAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const requestedDate = params.get("date");
    const requestedAppointmentId = params.get("appointmentId");
    const linkKey = `${requestedDate ?? ""}|${requestedAppointmentId ?? ""}`;
    if (linkKey === "|" || deepLinkAppliedRef.current === linkKey) {
      return;
    }

    if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      const [year, month, day] = requestedDate.split("-").map(Number);
      setCurrentDate(new Date(year, month - 1, day));
    }

    if (!requestedAppointmentId) {
      deepLinkAppliedRef.current = linkKey;
      return;
    }

    const target = apiAppointments.find(
      (appointment) => appointment.id === requestedAppointmentId,
    );
    if (target) {
      deepLinkAppliedRef.current = linkKey;
      openBookedAppointment(target);
    }
  }, [apiAppointments]);

  useEffect(() => {
    if (!pendingBookedAppointmentId) {
      return;
    }

    const booked = apiAppointments.find(
      (appointment) => appointment.id === pendingBookedAppointmentId,
    );

    if (booked) {
      setPendingBookedAppointmentId(null);
      openBookedAppointment(booked);
    }
    // Deliberately no "give up" branch. A booking made for another date is not
    // on this list and never will be until the calendar is moved there — and
    // the wizard already moves it (see `onBooked`), so the row arrives on the
    // next fetch. Clearing the id on a miss would race that fetch and drop the
    // booking the desk is waiting to see.
  }, [apiAppointments, pendingBookedAppointmentId]);

  const closeAppointmentModal = useCallback(() => {
    setIsAppointmentModalOpen(false);
    setSelectedAppt(null);
  }, []);

  const runAppointmentSearch = useCallback(async () => {
    const seq = ++searchSeq.current;
    if (!shouldRunAppointmentSearch(searchQuery, searchStatus, searchScope)) {
      setSearchResults([]);
      setHasSearched(false);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    try {
      const range = resolveAppointmentSearchRange(
        searchScope,
        formatDateKey(new Date()),
      );
      const response = await appointmentsService.getAppointments(
        {
          search: searchQuery.trim() || undefined,
          branchId: calendarBranch?.id,
          status:
            searchStatus === "all"
              ? undefined
              : mapUiStatusToApiStatus(searchStatus as Appointment["status"]),
          includeAllDoctors: true,
          ...range,
        },
        { page: 1, pageSize: 50 },
        { field: "appointmentDate", direction: "DESC" },
      );
      if (seq !== searchSeq.current) return;
      setSearchResults(response.data.map(mapApiAppointmentToCalendarItem));
    } catch (error) {
      if (seq !== searchSeq.current) return;
      setSearchResults([]);
      toast.error(
        error instanceof Error ? error.message : "Appointment search failed",
      );
    } finally {
      if (seq === searchSeq.current) {
        setIsSearching(false);
        setHasSearched(true);
      }
    }
  }, [calendarBranch?.id, searchQuery, searchScope, searchStatus]);

  /*
   * The search popup keeps what was typed between openings — so reception can
   * open a result, come back and pick the next one — but never the results.
   *
   * It used to keep both halves inconsistently. Closing it with × or Escape
   * cleared the results and left the query, so reopening showed "durgesh nai ·
   * Future · Scheduled" over an empty list. Opening a result closed it from code,
   * which skips `onOpenChange`, so the old results survived instead and came
   * back unchanged even after those bookings had moved. Now every close drops
   * the results the same way, and every open searches again with what is still
   * typed, so the list is always the database as it is now.
   */
  const closeSearchModal = useCallback(() => {
    searchSeq.current += 1;
    setIsSearchModalOpen(false);
    setSearchResults([]);
    setHasSearched(false);
    setIsSearching(false);
  }, []);

  const openSearchModal = useCallback(() => {
    setIsSearchModalOpen(true);
    void runAppointmentSearch();
  }, [runAppointmentSearch]);

  const handleResourceChange = useCallback(
    async (appointmentId: string, nextResourceId: string) => {
      setIsSavingResource(true);
      try {
        // "none" is the picker's way of clearing the room.
        const resourceId = nextResourceId === "none" ? null : nextResourceId;
        await appointmentsService.updateAppointment(appointmentId, {
          resourceId,
        });
        const room = rooms.find((item) => item.id === resourceId);
        setSelectedAppt((current) =>
          current && current.id === appointmentId
            ? {
                ...current,
                resourceId,
                resourceName: room?.name ?? null,
              }
            : current,
        );
        toast.success(room ? `Room set to ${room.name}` : "Room cleared");
        await loadAppointments();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not update the room",
        );
      } finally {
        setIsSavingResource(false);
      }
    },
    [loadAppointments, rooms],
  );

  // Draft of the fields the modal lets you edit, so nothing is written until
  // Save is pressed. Seeded whenever a different appointment is opened.
  const [apptDraft, setApptDraft] = useState<AppointmentDraft | null>(null);
  const [isSavingAppt, setIsSavingAppt] = useState(false);

  useEffect(() => {
    if (!selectedAppt) {
      setApptDraft(null);
      return;
    }
    setApptDraft({
      date: selectedAppt.date,
      startTime: selectedAppt.time,
      doctorId: selectedAppt.doctorId,
      notes: selectedAppt.notes ?? "",
    });
  }, [selectedAppt]);

  // Times a doctor actually offers on a date. Picking from these means a move
  // can no longer be rejected for landing outside a slot, and the label can
  // read "10:30 AM" instead of a raw 24h input value.
  const getSelectableSlots = useCallback(
    (doctorId: string, date: string) => {
      const slots = getDoctorDaySlots(schedules, doctorId, date);

      // The API refuses a slot that has already passed ("Requested slot has
      // already passed"), so today's earlier slots are dropped rather than
      // offered and then rejected. Other dates are unaffected.
      if (date !== formatDateKey(new Date())) {
        return slots;
      }
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      return slots.filter((slot) => timeToMinutes(slot.time) >= nowMinutes);
    },
    [now, schedules],
  );

  const apptSlotOptions = useMemo(
    () =>
      apptDraft
        ? getSelectableSlots(apptDraft.doctorId, apptDraft.date)
        : [],
    [apptDraft, getSelectableSlots],
  );

  /**
   * Applies an edit to the draft, keeping the time on a slot the chosen
   * practitioner actually works.
   *
   * Two practitioners rarely run the same sessions, so carrying the old time
   * across a doctor or date change usually produces a booking the API refuses.
   * The time is re-pointed at the nearest slot they do offer rather than left
   * to fail on save.
   */
  const updateApptDraft = useCallback(
    (patch: Partial<AppointmentDraft>) => {
      setApptDraft((draft) => {
        if (!draft) {
          return draft;
        }
        const next = { ...draft, ...patch };
        if (patch.doctorId === undefined && patch.date === undefined) {
          return next;
        }

        const slots = getSelectableSlots(next.doctorId, next.date);
        if (
          slots.length === 0 ||
          slots.some((slot) => slot.time === next.startTime)
        ) {
          return next;
        }

        // Nearest, not first — a 5 PM booking should not jump to the top of the
        // morning just because the new practitioner starts earlier.
        const target = timeToMinutes(next.startTime);
        const nearest = slots.reduce((best, slot) =>
          Math.abs(timeToMinutes(slot.time) - target) <
          Math.abs(timeToMinutes(best.time) - target)
            ? slot
            : best,
        );
        return { ...next, startTime: nearest.time };
      });
    },
    [getSelectableSlots],
  );

  const isApptDirty = useMemo(() => {
    if (!selectedAppt || !apptDraft) {
      return false;
    }
    return (
      apptDraft.date !== selectedAppt.date ||
      apptDraft.startTime !== selectedAppt.time ||
      apptDraft.doctorId !== selectedAppt.doctorId ||
      apptDraft.notes !== (selectedAppt.notes ?? "")
    );
  }, [apptDraft, selectedAppt]);

  /*
   * Service lines are written the moment they are added or removed, but the
   * calendar card, its fee and the bill shown on it only catch up on reload.
   * Without counting them as an edit, Save stayed disabled after a
   * services-only change, so the desk had no way to "save" what it had just
   * done and the calendar kept showing the old lines. Keyed by the booking so
   * opening another one starts clean.
   */
  const [servicesChangedApptId, setServicesChangedApptId] = useState<
    string | null
  >(null);
  const isServicesDirty =
    Boolean(selectedAppt) && servicesChangedApptId === selectedAppt?.id;

  /*
   * The procedure booked with this visit as its own sitting (the peel the next
   * morning). It has its own date, time and status, so the dialog edits them
   * beside the consultation's rather than sending the desk to Full edit.
   *
   * Everything here is keyed by the sitting it belongs to, so a dialog opened
   * on another booking never shows the previous sitting while the new one loads.
   */
  const linkedSittingId = selectedAppt?.linkedSittings?.[0]?.id ?? null;
  const [sittingDetail, setSittingDetail] =
    useState<ProcedureScheduledCaseDetail | null>(null);
  const [sittingDraft, setSittingDraft] = useState<{
    id: string;
    date: string;
    time: string;
  } | null>(null);
  const [sittingSlots, setSittingSlots] = useState<{
    key: string;
    times: string[];
  } | null>(null);
  const [isSavingSittingStatus, setIsSavingSittingStatus] = useState(false);
  const [sittingReloadToken, setSittingReloadToken] = useState(0);

  useEffect(() => {
    if (!linkedSittingId) return;
    let cancelled = false;
    void procedureWorkflowService
      .getScheduledCaseById(linkedSittingId)
      .then((detail) => {
        if (cancelled) return;
        setSittingDetail(detail);
        setSittingDraft({
          id: detail.id,
          date: detail.scheduledDate.slice(0, 10),
          time: detail.scheduledTime.slice(0, 5),
        });
      })
      .catch(() => {
        if (!cancelled) setSittingDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [linkedSittingId, sittingReloadToken]);

  const currentSitting =
    sittingDetail && sittingDetail.id === linkedSittingId ? sittingDetail : null;
  const currentSittingDraft =
    currentSitting && sittingDraft?.id === currentSitting.id
      ? sittingDraft
      : null;
  const sittingSlotKey = currentSittingDraft
    ? `${currentSittingDraft.id}|${currentSittingDraft.date}`
    : null;

  // The room's free times on the chosen day, the way the booking wizard asks:
  // the sitting does not block itself, nor its own consultation the therapist.
  useEffect(() => {
    if (!currentSitting?.roomId || !currentSittingDraft || !sittingSlotKey) {
      return;
    }
    let cancelled = false;
    void procedureRoomsService
      .getRoomAvailability({
        // Typed loosely by the generated client; it is the room's id.
        roomId: String(currentSitting.roomId),
        date: currentSittingDraft.date,
        durationMinutes: currentSitting.estimatedDurationMinutes,
        branchId: currentSitting.branchId,
        therapistId: currentSitting.doctorId || undefined,
        excludeScheduledCaseId: currentSitting.id,
        excludeAppointmentId: selectedAppt?.id,
      })
      .then((availability) => {
        if (cancelled) return;
        setSittingSlots({
          key: sittingSlotKey,
          times: availability.slots
            .filter((slot) => slot.isAvailable)
            .map((slot) => slot.startTime.slice(0, 5)),
        });
      })
      .catch(() => {
        if (!cancelled) setSittingSlots({ key: sittingSlotKey, times: [] });
      });
    return () => {
      cancelled = true;
    };
    // The draft's time is not an input: only the room, day and length are.
  }, [
    currentSitting?.roomId,
    currentSitting?.estimatedDurationMinutes,
    currentSitting?.branchId,
    currentSitting?.doctorId,
    currentSitting?.id,
    currentSittingDraft?.date,
    selectedAppt?.id,
    sittingSlotKey,
  ]);

  /** null while the room's times for the chosen day are loading. */
  const sittingSlotOptions =
    sittingSlots && sittingSlots.key === sittingSlotKey
      ? sittingSlots.times
      : null;
  const isSittingLocked = currentSitting
    ? ["Engaged", "Checked Out", "Cancelled", "Not Available"].includes(
        currentSitting.status,
      )
    : true;
  const isSittingDirty = Boolean(
    currentSitting &&
      currentSittingDraft &&
      (currentSittingDraft.date !== currentSitting.scheduledDate.slice(0, 10) ||
        currentSittingDraft.time !== currentSitting.scheduledTime.slice(0, 5)),
  );
  // A room-less sitting has no grid to check against; the server still does.
  const isSittingSlotAvailable =
    !isSittingDirty ||
    !currentSitting?.roomId ||
    Boolean(
      currentSittingDraft &&
        sittingSlotOptions?.includes(currentSittingDraft.time),
    );

  const handleSittingStatus = useCallback(
    async (status: string) => {
      if (!currentSitting || status === currentSitting.status) return;
      setIsSavingSittingStatus(true);
      try {
        await procedureWorkflowService.updateScheduledCaseStatus(
          currentSitting.id,
          { status } as ProcedureScheduledCaseStatusPayload,
        );
        toast.success(`Procedure marked ${status}`);
        setSittingReloadToken((token) => token + 1);
        await loadAppointments();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not change the procedure status",
        );
      } finally {
        setIsSavingSittingStatus(false);
      }
    },
    [currentSitting, loadAppointments],
  );

  // Services follow whichever appointment is open. Cleared on close so a
  // reopened modal never shows the previous patient's lines while loading.
  useEffect(() => {
    if (!selectedAppt) {
      setApptServices([]);
      return;
    }

    let cancelled = false;
    void appointmentsService
      .listAppointmentServices(selectedAppt.id)
      .then((lines) => {
        if (!cancelled) {
          setApptServices(lines);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApptServices([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAppt]);

  const handleAddService = useCallback(
    async (payload: AddAppointmentServicePayload) => {
      if (!selectedAppt) {
        return;
      }
      setIsSavingService(true);
      try {
        const lines = await appointmentsService.addAppointmentService(
          selectedAppt.id,
          payload,
        );
        setApptServices(lines);
        setServicesChangedApptId(selectedAppt.id);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not add the service",
        );
      } finally {
        setIsSavingService(false);
      }
    },
    [selectedAppt],
  );

  /**
   * Adds whatever was picked from the combined services/packages dropdown.
   *
   * A procedure goes on by id, so the line keeps its link to the catalogue and
   * is priced server-side. A package cannot: the API's service line has no
   * package concept, only `procedureCatalogId` or a custom name and price. So a
   * package goes on as one custom line at the package price.
   *
   * That is deliberate rather than lazy. Adding its constituent procedures
   * individually would keep the itemisation but charge the sum of their own
   * prices — throwing away the discount that is the entire point of a package,
   * and overbilling the patient. Correct money beats itemisation here. The cost
   * is that nothing downstream can tell this line came from a package; giving
   * it a `packageId` needs a column and a migration, and is worth doing when
   * package reporting is asked for.
   */
  const handleAddCatalogueSelection = useCallback(
    async (value: string) => {
      const selection = parseServiceCatalogueSelection(value);
      if (!selection) {
        return;
      }

      if (selection.kind === "procedure") {
        await handleAddService({ procedureCatalogId: selection.id });
        return;
      }

      // A consultation service has no column on the line, so it goes on the
      // same way a package does: a custom line snapshotting name and price.
      if (selection.kind === "service") {
        const service = consultationServices.find(
          (item) => item.id === selection.id,
        );
        if (!service) {
          toast.error("That service is no longer available");
          return;
        }

        await handleAddService({ name: service.name, unitPrice: service.price });
        return;
      }

      const pack = servicePackages.find((item) => item.id === selection.id);
      if (!pack) {
        toast.error("That package is no longer available");
        return;
      }

      await handleAddService({ name: pack.name, unitPrice: pack.price });
    },
    [consultationServices, handleAddService, servicePackages],
  );

  const packagePickerOptions = useMemo<ServicePickerOption[]>(
    () =>
      servicePackages.map((item) => ({
        kind: "package" as const,
        id: item.id,
        name: item.name,
        subtitle: "Package",
        price: item.price,
        // Packages carry no colour of their own; the fallback gives each a
        // stable one so the list still reads as a list.
        color: resolveServiceColor(null, item.id),
      })),
    [servicePackages],
  );

  const allowedServiceKinds = useMemo<ServiceKind[]>(
    () =>
      permissionsLoading
        ? []
        : [
            ...(hasPermissionSlug(
              permissionSlugs,
              "tenant:medical-masters.services:create",
            )
              ? (["consultation"] as const)
              : []),
            // Adding one from the picker creates it (POST /procedures/catalog).
            ...(hasPermissionSlug(permissionSlugs, "tenant:procedure.catalog:create")
              ? (["procedure"] as const)
              : []),
          ],
    [permissionSlugs, permissionsLoading],
  );

  const handleRemoveService = useCallback(
    async (serviceId: string, serviceName: string) => {
      if (!selectedAppt) {
        return;
      }
      const confirmed = await confirmAction({
        title: `Remove ${serviceName} from this visit?`,
        description: "The service and its charge are taken off the booking.",
        confirmLabel: "Remove",
      });
      if (!confirmed) return;
      setIsSavingService(true);
      try {
        const lines = await appointmentsService.removeAppointmentService(
          selectedAppt.id,
          serviceId,
        );
        setApptServices(lines);
        setServicesChangedApptId(selectedAppt.id);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not remove the service",
        );
      } finally {
        setIsSavingService(false);
      }
    },
    [selectedAppt],
  );

  /**
   * Whether the draft is asking for a slot that exists.
   *
   * Only a move has to satisfy this: editing the comments on a booking whose
   * own slot has since passed must stay possible, so the check is scoped to the
   * fields that actually move it.
   */
  const isDraftSlotAvailable = useMemo(() => {
    if (!apptDraft || !selectedAppt) {
      return true;
    }
    const isMove =
      apptDraft.date !== selectedAppt.date ||
      apptDraft.startTime !== selectedAppt.time ||
      apptDraft.doctorId !== selectedAppt.doctorId;

    return (
      !isMove ||
      apptSlotOptions.some((slot) => slot.time === apptDraft.startTime)
    );
  }, [apptDraft, apptSlotOptions, selectedAppt]);

  /**
   * Saves the modal's edits. Moving the date, time or doctor is a reschedule on
   * the API (it re-checks slot availability and reissues the token), so that
   * goes through the reschedule endpoint; comments are a plain update.
   */
  const handleSaveAppointment = useCallback(async () => {
    if (
      !selectedAppt ||
      !apptDraft ||
      (!isApptDirty && !isSittingDirty && !isServicesDirty)
    ) {
      return;
    }

    setIsSavingAppt(true);
    try {
      // The procedure first: if its room is taken the consultation is left as
      // it was, rather than half the visit moving.
      if (isSittingDirty && currentSitting && currentSittingDraft) {
        await procedureWorkflowService.rescheduleScheduledCase(
          currentSitting.id,
          {
            scheduledDate: currentSittingDraft.date,
            scheduledTime: currentSittingDraft.time,
          },
        );
        setSittingReloadToken((token) => token + 1);
      }

      const isMove =
        apptDraft.date !== selectedAppt.date ||
        apptDraft.startTime !== selectedAppt.time ||
        apptDraft.doctorId !== selectedAppt.doctorId;

      if (isApptDirty && isMove) {
        await appointmentsService.rescheduleAppointment(selectedAppt.id, {
          appointmentDate: apptDraft.date,
          startTime: apptDraft.startTime,
          doctorId: apptDraft.doctorId,
        });
      }
      if (isApptDirty && apptDraft.notes !== (selectedAppt.notes ?? "")) {
        await appointmentsService.updateAppointment(selectedAppt.id, {
          notes: apptDraft.notes,
        });
      }

      // Service lines were already written when they were picked; Save only
      // has to close and reload so the calendar shows them.
      toast.success(
        isSittingDirty && !isApptDirty && !isServicesDirty
          ? "Procedure rescheduled"
          : "Appointment updated",
      );
      setServicesChangedApptId(null);
      closeAppointmentModal();
      await loadAppointments();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the changes",
      );
    } finally {
      setIsSavingAppt(false);
    }
  }, [
    apptDraft,
    closeAppointmentModal,
    currentSitting,
    currentSittingDraft,
    isApptDirty,
    isServicesDirty,
    isSittingDirty,
    loadAppointments,
    selectedAppt,
  ]);

  /**
   * The booking currently being dragged, or null.
   *
   * Held in state rather than read off the drag event because every empty cell
   * needs to know whether to light up, and `dataTransfer` cannot be read during
   * `dragover` — the browser only exposes its contents on drop.
   */
  const [draggingAppointmentId, setDraggingAppointmentId] = useState<
    string | null
  >(null);
  /**
   * The booking currently being moved, if one is.
   *
   * A drop handler closes over the `draggingAppointmentId` of the render that
   * made it, and clearing that state does not retroactively change the closure
   * — so if a drop is delivered twice before React re-renders, the second call
   * still carries the id and moves the booking a second time. That was observed
   * once while testing this against a real day: a booking landed correctly on
   * the dropped-on cell and then moved again, unasked, to a neighbouring slot.
   *
   * A ref rather than state, deliberately: it has to be true the instant the
   * first drop is handled, and a state update would not be visible until the
   * next render — which is exactly the window being closed. Cheap insurance,
   * and it matters more now than it did: drops that the server used to refuse
   * outright now succeed, so a duplicate writes rather than erroring.
   */
  const movingAppointmentIdRef = useRef<string | null>(null);
  /**
   * The booking under the cursor mid-drag, so a cell can say whether it takes it.
   *
   * A cell that would be refused on arrival should look refused while the card
   * is still in the air — an OPD booking dragged across a doctor's Procedure
   * column gets the "no drop" cursor there rather than a toast after the fact.
   */
  const draggingAppointment = useMemo(
    () =>
      draggingAppointmentId
        ? (apiAppointments.find(
            (candidate) => candidate.id === draggingAppointmentId,
          ) ?? null)
        : null,
    [apiAppointments, draggingAppointmentId],
  );

  /**
   * Move a booking onto another doctor, another time, or both.
   *
   * The same `rescheduleAppointment` the popup's Save calls, so a drag and a
   * form edit are one operation with one set of server rules — a drop cannot
   * put a booking somewhere the form would have refused.
   */
  const moveAppointmentToSlot = useCallback(
    async (appointmentId: string, target: AppointmentMoveTarget) => {
      const appointment = apiAppointments.find(
        (candidate) => candidate.id === appointmentId,
      );
      if (!appointment) {
        return;
      }

      // Dropped back where it started. The ordinary way to abandon a drag, so
      // it must not spend a request or claim the day changed.
      if (isSameAppointmentSlot(appointment, target)) {
        return;
      }

      // One move at a time. See `movingAppointmentIdRef`.
      if (movingAppointmentIdRef.current) {
        return;
      }
      movingAppointmentIdRef.current = appointmentId;

      /*
       * An OPD booking belongs in an OPD session and a Procedure booking in a
       * Procedure one. A move changes the doctor and the time; it must not also
       * change what the visit IS.
       *
       * The cell already refuses a mismatched drop, so this is the backstop for
       * one delivered anyway. Converting was tried first and was wrong twice
       * over: it reclassified the visit, and the booking then dropped out of the
       * OPD calendar altogether — the desk watched a patient disappear.
       */
      if (!canMoveIntoSession(appointment, target)) {
        toast.error(
          describeRefusedMove({
            patientName: appointment.patientName,
            visitType: appointment.type,
            targetVisitType: target.visitType ?? "",
          }),
        );
        return;
      }

      const movedDoctor = appointment.doctorId !== target.doctorId;
      const doctorName =
        schedules.find((doctor) => doctor.doctorId === target.doctorId)
          ?.doctorName ?? "another doctor";

      try {
        // No `visitType` is sent: the booking keeps its own, and the server
        // looks for a session of that type on the doctor being moved to.
        await appointmentsService.rescheduleAppointment(appointmentId, {
          appointmentDate: target.dateKey,
          startTime: target.startTime,
          doctorId: target.doctorId,
        });
        toast.success(
          describeAppointmentMove({
            patientName: appointment.patientName,
            doctorName,
            timeLabel: formatTime12(target.startTime),
            movedDoctor,
          }),
        );
        await loadAppointments();
      } catch (error) {
        /*
         * The grid is not rolled back by hand: nothing was moved optimistically,
         * so the card is still where it was and a refresh would only re-fetch
         * what is already on screen. The message is what the desk needs — the
         * server refuses a slot for real reasons (the doctor is on leave, the
         * slot filled while the card was in the air) and those are worth
         * reading.
         */
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not move the appointment",
        );
      } finally {
        // Released whether the move succeeded or the server refused it, so a
        // rejected drop does not leave the calendar unable to move anything.
        movingAppointmentIdRef.current = null;
      }
    },
    [apiAppointments, loadAppointments, schedules],
  );

  /**
   * Jumps the calendar to a searched appointment and opens it — over the
   * search, which stays open underneath, so closing the appointment goes back
   * to the results rather than to the calendar.
   */
  const openSearchResult = useCallback((appointment: Appointment) => {
    setCurrentDate(new Date(`${appointment.date}T00:00:00`));
    setSelectedAppt(appointment);
    setSelectedSlot(null);
    setIsAppointmentModalOpen(true);
  }, []);

  // Back on the results after an appointment opened from them: it may have
  // been moved, rescheduled or cancelled, so they are searched again.
  const wasAppointmentModalOpen = useRef(false);
  useEffect(() => {
    if (
      wasAppointmentModalOpen.current &&
      !isAppointmentModalOpen &&
      isSearchModalOpen
    ) {
      void runAppointmentSearch();
    }
    wasAppointmentModalOpen.current = isAppointmentModalOpen;
  }, [isAppointmentModalOpen, isSearchModalOpen, runAppointmentSearch]);

  const openBookedSlotAppointments = (entry: DoctorTimelineEntry) => {
    if (!entry.isBooked || entry.appointments.length === 0) {
      return;
    }

    setSelectedAppt(null);
    setSelectedSlot(entry);
    setSidebarOpen(true);
  };

  const renderBookedAppointmentCard = (
    appointment: Appointment,
    docColor: string,
    cardHeight: number,
    compact: boolean,
    /**
     * Name the doctor on the card itself.
     *
     * Set in the week view, where a column is a day and holds the whole
     * clinic's bookings, so nothing else on screen says whose a booking is. Off
     * in the day view, where the column header already carries the name and
     * repeating it on every card would only be noise.
     */
    showsDoctor = false,
  ) => {
    const isSelected = selectedAppt?.id === appointment.id;
    const statusMeta = getAppointmentStatusMeta(appointment.status);
    const dot = statusMeta.dot;
    // What kind of visit this is — new consultation, review, or the procedure
    // itself. Derived from the record (series position, follow-up link, booking
    // category) rather than sniffing the notes for the words "follow up", which
    // mislabelled a genuine follow-up as a new visit whenever nobody typed them.
    const visitNature = resolveAppointmentVisitNature({
      type: appointment.type,
      seriesIndex: appointment.seriesIndex,
      isFollowUpBooking: appointment.isFollowUpBooking,
      reason: appointment.followUp,
      notes: appointment.notes,
    });
    const categoryMeta = getAppointmentCategoryMeta(appointment.type);
    const CategoryIcon = categoryMeta.Icon;
    // The body is the visit type and the wide left strip the status, both
    // from Settings › Appearance.
    const cardStyle = resolveAppointmentCardStyle(
      appointment.status,
      visitNature,
    );
    const serviceColor = resolveAppointmentCardColor(
      appointment,
      servicePickerOptions,
    );
    // A dropped booking is muted so a live day reads clearly.
    const isDroppedBooking =
      appointment.status === "Cancelled" || appointment.status === "Not Available";
    // A website booking still in its online checkout: held, not confirmed.
    const isAwaitingPayment = isAwaitingOnlinePaymentBooking(appointment);
    const isOwnAppointment =
      Boolean(authUserId) &&
      !isDoctorDateColumnsMode &&
      appointment.doctorId === authUserId;
    // The honorific is dropped and the given name kept: at this size the chip
    // fits about one word, and "Sharma" tells two doctors apart where "Dr."
    // tells nothing. The full name stays in the tooltip and the aria label.
    const doctorChipLabel = showsDoctor
      ? formatDoctorChipName(appointment.doctorName)
      : "";
    const showTimeLabel = cardHeight >= CARD_TIME_LABEL_MIN_REM * rootFontSize;
    const showFullMeta =
      !compact && cardHeight >= CARD_FULL_META_MIN_REM * rootFontSize;
    /**
     * Where the start time sits.
     *
     * Normally at the end of the top row. But a week column is about 200px
     * wide, and a name, a doctor and a time do not fit in one row that narrow —
     * the patient came out as "abhis…", which is the one thing on the card that
     * must always be legible. So when the card is naming a doctor and has a
     * second row to put it on, the time moves down there and the name gets the
     * width back. On a card too short for a second row it stays put, because a
     * booking with no time on it at all is worse than a truncated name.
     */
    const isTimeOnMetaRow = showsDoctor && showFullMeta;

    const procedureNames = appointment.procedures ?? [];
    /*
     * A native `title` rather than a styled tooltip: the card sits in a
     * scrolling grid that clips its own children, so a positioned tooltip
     * would be cut off by the column it belongs to. The browser's own escapes
     * that container, and it is what the rest of this card already uses for
     * its truncated fields.
     */
    const {
      count: procedureCount,
      tooltip: procedureTooltip,
      summary: procedureSummary,
      hasProcedures,
    } = describeProcedureIcon({
      procedures: procedureNames,
      patientName: appointment.patientName,
    });

    /*
     * The syringe: this booking has procedures booked with it.
     *
     * In the card's top row, beside the name, so it shows on every card down to
     * the shortest — it used to sit on the second row, which a 15-minute card
     * never draws, in a grey that vanished on the coloured card. Only when the
     * booking actually carries procedure lines: a visit typed "Procedure" with
     * nothing booked yet gets no mark. The names are in the tooltip.
     *
     * A link to the procedure record for roles that may open it;
     * `stopPropagation` because the card itself opens the appointment popup.
     */
    const procedureIconSize = compact ? "h-2.5 w-2.5" : "h-3 w-3";
    const procedureCountLabel = procedureCount ? (
      <span className="text-[0.5625rem] font-semibold leading-none tabular-nums">
        {procedureCount}
      </span>
    ) : null;
    const procedureMark = !hasProcedures ? null : canOpenProcedureRecord ? (
      <CalendarTooltip label={procedureTooltip} disabled={!appointment.patientId}>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            navigateTo(
              buildProcedureRecordHref({
                patientId: appointment.patientId,
                patientName: appointment.patientName,
                doctorId: appointment.doctorId,
                date: appointment.date,
                type: appointment.type,
              }),
            );
          }}
          disabled={!appointment.patientId}
          aria-label={procedureTooltip}
          className="flex shrink-0 items-center gap-0.5 rounded p-0.5 text-white transition-colors hover:bg-white/20 disabled:opacity-40"
        >
          <Syringe className={procedureIconSize} aria-hidden="true" />
          {procedureCountLabel}
        </button>
      </CalendarTooltip>
    ) : (
      <CalendarTooltip label={procedureSummary}>
        <span
          aria-label={procedureSummary}
          className="flex shrink-0 items-center gap-0.5 p-0.5 text-white"
        >
          <Syringe className={procedureIconSize} aria-hidden="true" />
          {procedureCountLabel}
        </span>
      </CalendarTooltip>
    );

    return (
      // Deliberately a div with `role="button"`, not a <button>. The procedure
      // shortcut below is itself a button, and a button inside a button is
      // invalid HTML — React reports it as a hydration error and assistive
      // technology cannot reach the inner control. `role` + `tabIndex` + the
      // Enter/Space handler give the card the same keyboard behaviour a real
      // button has, without the nesting.
      <div
        key={appointment.id}
        role="button"
        tabIndex={0}
        /*
         * Dragging a card onto an empty slot moves the booking there — to
         * another time, another doctor, or both. It is the desk's most common
         * change to a day, and doing it through the popup is four controls and
         * a save.
         *
         * Finished and abandoned bookings are not draggable: the popup already
         * locks their date, time and doctor, and a calendar that lets a drag do
         * what its own form refuses is a calendar disagreeing with itself.
         */
        draggable={isAppointmentMovable(appointment)}
        onDragStart={(event) => {
          if (!isAppointmentMovable(appointment) || !canRescheduleAppointment) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(APPOINTMENT_DRAG_MIME, appointment.id);
          // Some browsers refuse a drag that carries no `text/plain`.
          event.dataTransfer.setData("text/plain", appointment.id);
          setDraggingAppointmentId(appointment.id);
        }}
        onDragEnd={() => setDraggingAppointmentId(null)}
        className={`cursor-pointer rounded-md overflow-hidden text-left transition-all border border-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] ${
          draggingAppointmentId === appointment.id ? "opacity-40" : ""
        } ${
          isSelected ? "shadow-lg" : "hover:shadow-md shadow-sm"
        } ${isDroppedBooking ? "opacity-60" : ""} ${
          isAwaitingPayment ? "opacity-70 border-dashed border-white/70" : ""
        }`}
        style={{
          height: cardHeight,
          // The doctor's own colour stays as the selection / own-appointment
          // ring so that signal survives alongside the visit type and status.
          ...cardStyle,
          ...(isSelected
            ? { boxShadow: `0 0 0 2px ${docColor}, 0 4px 12px color-mix(in srgb, ${docColor} 15%, transparent)` }
            : isOwnAppointment
              ? { boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${docColor} 50%, transparent)` }
              : {}),
        }}
        aria-label={`${formatTime12(appointment.time)} ${appointment.patientName}${
          showsDoctor ? ` with ${appointment.doctorName}` : ""
        } — ${appointment.status}`}
        title={`${appointment.time} ${appointment.patientName}${
          showsDoctor ? ` — ${appointment.doctorName}` : ""
        } — ${appointment.status}${
          isAwaitingPayment
            ? ` · ${describeAwaitingPayment(appointment.awaitingOnlinePaymentUntil)}`
            : ""
        } · ${
          // What the visit is for comes first when it is known: it is what the
          // card's colour is saying, so hovering should confirm it.
          appointment.primaryService?.name ?? categoryMeta.label
        }${
          (appointment.serviceCount ?? 0) > 1
            ? ` +${(appointment.serviceCount ?? 0) - 1} more`
            : ""
        }`}
        onClick={() => openBookedAppointment(appointment)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") {
            return;
          }
          // Only when the card itself has focus — a keypress on the procedure
          // shortcut inside it belongs to that button, not to the booking.
          if (event.target !== event.currentTarget) {
            return;
          }
          // Space scrolls the calendar otherwise, which is the opposite of
          // what someone driving this from the keyboard wants.
          event.preventDefault();
          openBookedAppointment(appointment);
        }}
      >
        {/* `leading-tight` and the slimmer padding are load-bearing, not
            styling. The base layer sets `line-height: 1.5`, which every row
            inherits, and two rows at that ratio plus 10px of padding need 52px
            inside a card the 15-minute slot gives 42 — so the second row was
            being cut off by `overflow-hidden`, at every text size. Tightened,
            the same two rows need ~35px and fit with room to spare. */}
        <div
          className={`h-full overflow-hidden leading-tight ${
            compact
              ? "flex items-center gap-1 pl-1 pr-1.5 py-0.5"
              : "flex flex-col justify-center gap-0.5 pl-1.5 pr-2 py-0.5"
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {/* Ringed so the status dot still reads whatever colour the body
                is; without it a same-hue pairing swallows the dot entirely. */}
            <div
              className={`h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/70 ${dot}`}
            />
            <CalendarTooltip label={categoryMeta.label}>
              <CategoryIcon
                className={`shrink-0 text-white/85 ${
                  compact ? "h-2.5 w-2.5" : "h-3 w-3"
                }`}
                aria-label={categoryMeta.label}
              />
            </CalendarTooltip>
            <span
              className={`min-w-0 truncate text-white ${
                compact ? "text-[0.625rem] leading-none" : "text-[0.6875rem]"
              }`}
              style={{ fontWeight: 500 }}
            >
              {appointment.patientName}
            </span>
            {isAwaitingPayment ? (
              <span
                className={`shrink-0 rounded border border-dashed border-white/60 bg-white/20 px-1 text-white ${
                  compact ? "text-[0.5rem] leading-none" : "text-[0.5625rem]"
                }`}
                style={{ fontWeight: 600 }}
                title={describeAwaitingPayment(
                  appointment.awaitingOnlinePaymentUntil,
                )}
              >
                {AWAITING_PAYMENT_LABEL}
              </span>
            ) : null}
            {isOwnAppointment ? (
              <span
                className="shrink-0 rounded px-1 text-[0.5rem] leading-[1.4] text-white"
                style={{ backgroundColor: docColor, fontWeight: 600 }}
              >
                You
              </span>
            ) : null}
            {doctorChipLabel ? (
              <span
                className={`min-w-0 max-w-[8ch] shrink-0 truncate rounded border border-white/30 bg-white/20 px-1 text-white ${
                  compact ? "text-[0.5rem] leading-none" : "text-[0.5625rem]"
                }`}
                style={{ fontWeight: 600 }}
                title={appointment.doctorName}
              >
                {doctorChipLabel}
              </span>
            ) : null}
            {procedureMark}
            {showTimeLabel && !isTimeOnMetaRow ? (
              <span
                className={`ml-auto shrink-0 text-white/70 ${
                  compact ? "text-[0.5625rem] leading-none" : "text-[0.625rem]"
                }`}
              >
                {formatTime12(appointment.time)}
              </span>
            ) : null}
          </div>
          {showFullMeta ? (
            <div className="flex items-center gap-1 pl-3">
              {isTimeOnMetaRow ? (
                <span className="shrink-0 text-[0.5625rem] text-white/80">
                  {formatTime12(appointment.time)}
                </span>
              ) : null}
              {appointment.tokenNumber && !isTimeOnMetaRow ? (
                <span
                  className="shrink-0 rounded bg-white/25 px-1 text-[0.5625rem] font-semibold tabular-nums text-white"
                  title="Queue token"
                >
                  {appointment.tokenNumber}
                </span>
              ) : null}
              <span className="rounded bg-white/20 px-1 text-[0.5625rem] text-white">
                {appointment.status}
              </span>
              {/* The service is what the card's colour says, so it is named
                  here in place of the category, which is the broader fact and
                  is already carried by the icon on the row above. */}
              {isTimeOnMetaRow ? null : serviceColor &&
                appointment.primaryService ? (
                <span
                  className="max-w-[110px] truncate rounded border border-white/25 bg-white/15 px-1 text-[0.5625rem] text-white"
                  title={appointment.primaryService.name}
                >
                  {appointment.primaryService.name}
                </span>
              ) : (
                <span className="rounded border border-white/25 bg-white/15 px-1 text-[0.5625rem] text-white">
                  {categoryMeta.shortLabel}
                </span>
              )}
              {/* Always shown, not only for follow-ups: "no badge" used to mean
                  both "new visit" and "we could not tell", which is exactly the
                  ambiguity this is meant to remove. Except on a week card,
                  which is half the width and has already spent its row on the
                  time and the status. */}
              {isTimeOnMetaRow ? null : (
                <span
                  className="rounded border border-white/25 bg-white/15 px-1 text-[0.5625rem] text-white"
                  title={visitNature}
                >
                  {getVisitNatureShortLabel(visitNature)}
                </span>
              )}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const renderMoreAppointmentsCard = (
    entry: DoctorTimelineEntry,
    hiddenCount: number,
    docColor: string,
    cardHeight: number,
  ) => {
    const isSelected = selectedSlot?.slotId === entry.slotId && !selectedAppt;

    return (
      <button
        key={`${entry.slotId}-more`}
        type="button"
        className={`rounded-md overflow-hidden text-left transition-all border ${
          isSelected
            ? "shadow-lg bg-white dark:bg-zinc-900 border-transparent"
            : "bg-white dark:bg-zinc-950 hover:shadow-md shadow-sm border-gray-200 dark:border-zinc-800"
        }`}
        style={{
          height: cardHeight,
          borderLeftWidth: 3,
          borderLeftColor: docColor,
          ...(isSelected
            ? { boxShadow: `0 0 0 2px ${docColor}, 0 4px 12px color-mix(in srgb, ${docColor} 15%, transparent)` }
            : {}),
        }}
        onClick={() => openBookedSlotAppointments(entry)}
      >
        <div className="flex h-full items-center justify-between gap-2 px-2 py-1 overflow-hidden">
          <div className="min-w-0">
            <p
              className="text-[0.625rem] text-gray-900 dark:text-white truncate"
              style={{ fontWeight: 600 }}
            >
              +{hiddenCount} more
            </p>
            {cardHeight >= 22 ? (
              <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500">
                Show all in slot
              </p>
            ) : null}
          </div>
          <span className="shrink-0 text-[0.625rem] text-gray-400 dark:text-zinc-500">
            {formatTime12(entry.time)}
          </span>
        </div>
      </button>
    );
  };

  const renderApptBlock = (
    entry: DoctorTimelineEntry,
    docColor: string,
    computedTop: number,
    computedHeight: number,
    laneClosure: CalendarLaneClosure | null = null,
    /** The column is a day rather than a doctor, so each card must name one. */
    showsAllDoctors = false,
    /**
     * Where a booking dropped on this column's empty cells would land.
     *
     * The lane already knows its doctor and its date; the cell supplies the
     * time. Absent on a column that cannot receive a drop — the week's
     * all-doctor lanes, which belong to no one doctor and so cannot answer
     * "whose booking does this become".
     */
    laneTarget: { doctorId: string; dateKey: string } | null = null,
    /** The column's date, which with the clock decides whether a slot is over. */
    laneDateKey: string | null = null,
  ) => {
    const bookedAppointments =
      entry.appointments.length > 0
        ? entry.appointments
        : entry.appointment
          ? [entry.appointment]
          : [];
    const hasOverflowAppointments =
      bookedAppointments.length > MAX_VISIBLE_BOOKINGS_PER_SLOT;
    const visibleAppointments = hasOverflowAppointments
      ? bookedAppointments.slice(0, MAX_VISIBLE_BOOKINGS_PER_SLOT)
      : bookedAppointments;
    const renderedCardCount =
      visibleAppointments.length + (hasOverflowAppointments ? 1 : 0);

    if (!entry.isBooked || bookedAppointments.length === 0) {
      /*
       * A closed column keeps its slots on screen so the day still reads as a
       * day, but they stop being an offer: the booking API refuses this date, so
       * presenting an "Add" affordance only leads reception into a rejection or
       * a silent jump to another date. What a closed cell looks like — and why
       * it carries no label and no reason of its own — is the shared cell's.
       */
      return (
        <CalendarEmptySlot
          key={entry.slotId}
          timeLabel={formatTime12(entry.time)}
          durationMinutes={
            timeToMinutes(entry.endTime) - timeToMinutes(entry.time)
          }
          top={computedTop}
          height={computedHeight}
          closure={laneClosure}
          isPast={
            laneDateKey !== null &&
            isCalendarSlotPast(laneDateKey, timeToMinutes(entry.time), now)
          }
          isSelected={selectedSlot?.slotId === entry.slotId}
          onClick={() => openEmptySlot(entry)}
          /*
           * Offered only where the booking could actually land: a doctor's own
           * column, and a cell whose session is the same kind of visit. The
           * refusal is shown as the drag happens rather than reported after it.
           */
          canAcceptDrop={Boolean(
            draggingAppointmentId &&
              laneTarget &&
              (!draggingAppointment ||
                canMoveIntoSession(draggingAppointment, {
                  visitType: entry.type,
                })),
          )}
          onDropBooking={
            laneTarget
              ? () => {
                  const appointmentId = draggingAppointmentId;
                  setDraggingAppointmentId(null);
                  if (appointmentId) {
                    void moveAppointmentToSlot(appointmentId, {
                      doctorId: laneTarget.doctorId,
                      dateKey: laneTarget.dateKey,
                      startTime: entry.time,
                      // The session this cell was drawn from — checked against
                      // the booking's own type, never written onto it.
                      visitType: entry.type,
                    });
                  }
                }
              : undefined
          }
        />
      );
    }

    const stackGap = renderedCardCount > 1 ? slotStackGap : 0;
    const cardHeight =
      renderedCardCount > 1
        ? Math.max(
            (computedHeight - stackGap * (renderedCardCount - 1)) /
              renderedCardCount,
            1,
          )
        : computedHeight;
    const hasSelectedAppointment = bookedAppointments.some(
      (appointment) => appointment.id === selectedAppt?.id,
    );
    const renderCompactCards =
      renderedCardCount > 1 || cardHeight < 28;

    return (
      <div
        key={entry.slotId}
        className={`absolute left-1 right-1 md:left-2 md:right-2 flex flex-col ${
          hasSelectedAppointment ? "z-20" : "z-10"
        }`}
        style={{
          top: computedTop,
          height: computedHeight,
          gap: stackGap,
        }}
      >
        {visibleAppointments.map((appointment) =>
          renderBookedAppointmentCard(
            appointment,
            // A day column is nobody's, so each card takes its own doctor's
            // colour rather than the column's; two doctors booked at the same
            // hour are then two colours as well as two names.
            showsAllDoctors ? appointment.doctorColor || docColor : docColor,
            cardHeight,
            renderCompactCards,
            showsAllDoctors,
          ),
        )}
        {hasOverflowAppointments
          ? renderMoreAppointmentsCard(
              entry,
              bookedAppointments.length - visibleAppointments.length,
              docColor,
              cardHeight,
            )
          : null}
      </div>
    );
  };

  // ─── Session Background ────────────────────────────
  // ─── Doctor Column ─────────────────────────────────
  const renderCalendarLaneColumn = (lane: CalendarLane) => {
    const laneEntries = timelineEntriesByLane.get(lane.id) || [];
    const laneClosure = laneClosures.get(lane.id) ?? null;

    // Build per-appointment positions: greedy — place at time offset or after previous card, whichever is lower

    return (
      <CalendarLaneColumn key={lane.id} totalHeight={dynamicTotalHeight}>
        {/* Hour and half-hour lines */}
        <CalendarLaneRules
          laneId={lane.id}
          labels={timeLabels}
          getTop={getTop}
        />
        {laneEntries.map((entry) => {
          const rawTop = getTop(timeToMinutes(entry.time));
          const rawBottom = getTop(timeToMinutes(entry.endTime));
          const top = rawTop + slotGap / 2;
          const bottom = rawBottom - slotGap / 2;
          const height = Math.max(bottom - top, 1);

          return renderApptBlock(
            entry,
            // A day column belongs to no one doctor, so its cards take their
            // own doctor's colour rather than the column's.
            lane.showsAllDoctors
              ? (entry.appointment?.doctorColor ?? lane.color)
              : lane.color,
            top,
            height,
            laneClosure,
            Boolean(lane.showsAllDoctors),
            // A day column holds every doctor's bookings, so a drop on it
            // cannot say whose the booking becomes. Only a doctor's own column
            // takes one.
            lane.showsAllDoctors
              ? null
              : { doctorId: lane.doctorId, dateKey: lane.dateKey },
            lane.dateKey,
          );
        })}
      </CalendarLaneColumn>
    );
  };

  // ─── Sidebar appointments ──────────────────────────
  /*
   * The list follows the status cards above it.
   *
   * It used to read `allAppointments` while the grid read the filtered set, so
   * the two disagreed. That was survivable while the filter lived in the
   * toolbar; with the cards sitting directly on top of this list, a filter that
   * visibly narrowed the grid and left the list beneath it untouched reads as a
   * broken control.
   *
   * A chosen slot is the exception: "what is in this slot" is a literal
   * question, and answering it with a filtered subset would hide bookings the
   * slot really holds.
   */
  const sidebarAppts = useMemo(() => {
    if (selectedSlot?.isBooked && selectedSlot.appointments.length > 0) {
      return selectedSlot.appointments;
    }

    if (selectedAppt) {
      return visibleAppointments.filter(
        (a) => a.doctorId === selectedAppt.doctorId,
      );
    }
    return visibleAppointments;
  }, [selectedAppt, selectedSlot, visibleAppointments]);

  /** This booking's patient, in the shape the reception wizard seeds from. */
  const toReceptionPatient = useCallback(
    (appointment: Appointment) => ({
      id: appointment.patientId,
      fullName: appointment.patientName,
      patientNumber: getAppointmentDisplayPatientId(appointment),
      phone: appointment.patientPhone ?? null,
    }),
    [],
  );

  /**
   * Books again for a patient who is already in front of reception: the wizard
   * opens with their snapshot loaded, so the search step is skipped and the
   * doctor and slot are chosen fresh.
   */
  const openBookAnother = useCallback(
    (appointment: Appointment) => {
      setSelectedSlot(null);
      openReceptionBooking(
        { patient: toReceptionPatient(appointment) },
        { overAppointment: true },
      );
    },
    [openReceptionBooking, toReceptionPatient],
  );

  // The shared dialog closes itself after handing back the ticked ids.
  const handleSubmitVisibleDoctors = useCallback(
    (doctorIds: string[]) => {
      setSelectedVisibleDoctorIds(
        sanitizeVisibleDoctorIds(allSelectableDoctors, doctorIds),
      );
    },
    [allSelectableDoctors],
  );

  const shouldShowCalendarShimmer =
    isLoadingAppointments && apiAppointments.length === 0;
  const hasAnyTimelineEntries = useMemo(
    () =>
      [...timelineEntriesByLane.values()].some((entries) => entries.length > 0),
    [timelineEntriesByLane],
  );

  // ─── Right Sidebar ─── rendered beside the calendar column on desktop and over the grid on a phone.
  const sidebarPanel = sidebarOpen ? (
    <CalendarWorkspaceSidebar isMobile={isMobile} isPinned={sidebarPinned}>
      <>
        {/* The day's counters, and the filter for each, open the list. */}
        <CalendarStatusPanel
          chips={calendarStatusChips}
          activeKey={statusFilter}
          // The shell speaks in plain string keys; these came from this
          // page's own status vocabulary on the way in.
          onToggle={(key) => toggleStatusFilter(key as AppointmentStatusFilter)}
          onClear={clearStatusFilter}
        />

        {/* What the grid has narrowed the list to — one slot, or one
            doctor — and the way back out of it. */}
        {selectedSlot?.isBooked && !selectedAppt ? (
          <CalendarSidebarContextBar onClear={() => setSelectedSlot(null)}>
            <Clock className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
            <span className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
              {formatTime12(selectedSlot.time)}
            </span>
            <span className="text-[0.625rem] text-gray-300 dark:text-zinc-700">
              &middot;
            </span>
            <span className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
              {sidebarAppts.length} in slot
            </span>
          </CalendarSidebarContextBar>
        ) : selectedAppt ? (
          <CalendarSidebarContextBar onClear={() => setSelectedAppt(null)}>
            <div
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: selectedAppt.doctorColor }}
            />
            <span className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
              {selectedAppt.doctorName}
            </span>
          </CalendarSidebarContextBar>
        ) : null}

        <CalendarSidebarList>
          {sidebarAppts.length === 0 ? (
            <CalendarSidebarEmpty
              icon={CalendarClock}
              label="No appointments"
            />
          ) : (
            sidebarAppts.map((appt) => {
              const isActive = selectedAppt?.id === appt.id;
              const categoryMeta = getAppointmentCategoryMeta(appt.type);
              const isOwnAppointment =
                Boolean(authUserId) &&
                !isDoctorDateColumnsMode &&
                appt.doctorId === authUserId;
              const statusMeta = getAppointmentStatusMeta(appt.status);
              const allowedNext = getAllowedNextStatuses(appt.status);
              const rowVisitNature = resolveAppointmentVisitNature({
                type: appt.type,
                seriesIndex: appt.seriesIndex,
                isFollowUpBooking: appt.isFollowUpBooking,
                reason: appt.followUp,
                notes: appt.notes,
              });
              const isRowPending = Boolean(pendingStatusUpdates[appt.id]);
              const rowProcedures = describeProcedureIcon({
                procedures: appt.procedures ?? [],
                patientName: appt.patientName,
              });
              const canContactPatient = hasAnyPatientContact({
                phone: appt.patientPhone,
                email: appt.patientEmail,
              });
              // A dropped booking has nothing to collect for.
              const canCollectPayment =
                canManageAppointmentBilling &&
                appt.status !== "Cancelled" &&
                appt.status !== "Not Available";

              return (
                <CalendarSidebarCard
                  key={appt.id}
                  // Built like the grid card: visit type in the body,
                  // status in the wide left strip.
                  accent={statusMeta.accent}
                  visitColor={getVisitNatureColorVar(rowVisitNature)}
                  isActive={isActive}
                  ariaLabel={`${appt.patientName}, ${formatTime12(appt.time)}, ${appt.status}`}
                  title={appt.patientName}
                  onOpen={() => openBookedAppointment(appt)}
                  badges={[
                    ...(appt.tokenNumber
                      ? [
                          {
                            key: "token",
                            label: appt.tokenNumber,
                            title: "Queue token",
                          },
                        ]
                      : []),
                    {
                      key: "category",
                      label: categoryMeta.shortLabel,
                    },
                    {
                      // Same fact, same wording as the grid card.
                      key: "visit-nature",
                      label: getVisitNatureShortLabel(rowVisitNature),
                      title: rowVisitNature,
                    },
                    ...(isOwnAppointment
                      ? [
                          {
                            key: "self",
                            label: "You",
                            color: appt.doctorColor,
                          },
                        ]
                      : []),
                    // As on the Queue & Tokens card: the bill is paid in full.
                    ...(isPaidVisit(appt)
                      ? [
                          {
                            key: "paid",
                            label: "Paid",
                            title: "Payment received",
                          },
                        ]
                      : []),
                    // The same syringe as the grid card, only when procedures
                    // are booked with this appointment; the names are its
                    // tooltip.
                    ...(rowProcedures.hasProcedures
                      ? [
                          {
                            key: "procedure",
                            icon: Syringe,
                            label: rowProcedures.count
                              ? String(rowProcedures.count)
                              : "",
                            title: rowProcedures.summary,
                          },
                        ]
                      : []),
                  ]}
                  status={{
                    value: appt.status,
                    options: [
                      { value: appt.status, label: appt.status },
                      ...allowedNext.map((next) => ({
                        value: next,
                        label: next,
                      })),
                    ],
                    onChange: (value) =>
                      handleQuickStatus(
                        appt.id,
                        value as Appointment["status"],
                      ),
                    disabled: isRowPending || !canEditAppointment,
                    ariaLabel: `Status for ${appt.patientName}`,
                  }}
                  identity={`${getAppointmentDisplayPatientId(appt)}${
                    appt.patientPhone ? ` · ${appt.patientPhone}` : ""
                  }`}
                  note={appt.followUp}
                  meta={{
                    icon: Stethoscope,
                    color: appt.doctorColor,
                    label: appt.doctorName.replace("Dr. ", ""),
                    trailing: formatTime12(appt.time),
                  }}
                  actions={[
                    ...(canViewConsultationRecord ? [{
                      key: "emr",
                      icon: FileText,
                      label: "EMR",
                      title: "Open medical record",
                      ariaLabel: `Open medical record for ${appt.patientName}`,
                      // Client-side, not `window.location.assign`. A full
                      // page load throws away the resolved session and
                      // re-races the layout's permission guard; it is also
                      // needlessly slow when the app is already running.
                      onClick: () =>
                        navigateTo(consultationRecordPath(appt, canOpenConsultationRecord)),
                    }] : []),
                    {
                      key: "patient",
                      icon: User,
                      title: "Patient details",
                      ariaLabel: `Open patient record for ${appt.patientName}`,
                      disabled: !appt.patientId,
                      onClick: () =>
                        openPatientDetail(appt.patientId, appt.patientName),
                    },
                    ...(canOpenProcedureRecord && bookingInvolvesProcedure(appt) ? [{
                      key: "procedure",
                      icon: Syringe,
                      title: "Open procedure record",
                      ariaLabel: `Open procedure record for ${appt.patientName}`,
                      disabled: !appt.patientId,
                      onClick: () =>
                        navigateTo(
                          buildProcedureRecordHref({
                            patientId: appt.patientId,
                            patientName: appt.patientName,
                            doctorId: appt.doctorId,
                            date: appt.date,
                            type: appt.type,
                          }),
                        ),
                    }] : []),
                    // Message opens a popup: WhatsApp, Email or Call
                    // (19-11-2026; it used to be an `sms:` link).
                    {
                      key: "message",
                      icon: MessageSquare,
                      title: canContactPatient
                        ? "Contact patient"
                        : "No phone number or email on file",
                      ariaLabel: `Contact ${appt.patientName}`,
                      disabled: !canContactPatient,
                      onClick: () =>
                        setContactAppt({
                          patientId: appt.patientId,
                          patientName: appt.patientName,
                          phone: appt.patientPhone,
                          email: appt.patientEmail,
                          date: appt.date,
                          time: formatTime12(appt.time),
                          doctorName: appt.doctorName,
                        }),
                    },
                    // Payment: icon only, named by its tooltip. Only for roles
                    // that may take money.
                    ...(canManageAppointmentBilling
                      ? [
                          {
                            key: "payment",
                            icon: IndianRupee,
                            title: canCollectPayment
                              ? "Collect payment"
                              : "Nothing to collect on a dropped booking",
                            ariaLabel: `Collect payment for ${appt.patientName}`,
                            disabled: !canCollectPayment,
                            onClick: () =>
                              setPaymentAppt({
                                id: appt.id,
                                patientName: appt.patientName,
                              }),
                          },
                        ]
                      : []),
                  ]}
                />
              );
            })
          )}
        </CalendarSidebarList>
      </>
    </CalendarWorkspaceSidebar>
  ) : null;

  return (
    // The day's list is a full-height column beside the calendar rather
    // than under its toolbar, so its counters sit at the very top. On a
    // phone it covers the grid only, keeping the toolbar toggle reachable.
    <div className="h-full flex overflow-hidden bg-white dark:bg-black">
      {/* Built from hex values the server validated; ids are uuids. */}
      {doctorColorCss ? <style>{doctorColorCss}</style> : null}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      {/* ─── Top Bar ────────────────────────────────────── */}
      {/* The chrome is the shared calendar shell, so the procedure calendar
          renders the identical toolbar from the same source. Everything passed
          into it — the appointment statuses, the quick-book sidebar toggle —
          stays particular to appointments. */}
      <CalendarToolbar
        heading={`Appointments calendar — ${
          isDoctorDateColumnsMode ? "week" : "day"
        } view`}
        left={
          <>
            <CalendarSegmentedToggle
              ariaLabel="Calendar range"
              options={[
                { value: "day", label: "Day" },
                { value: "week", label: "Week" },
              ]}
              value={viewMode}
              onChange={setViewMode}
            />
            <CalendarTotalCount total={stats.total} />
            {/* Search sits with the day and the count rather than trailing the
                status pills. It is a way to leave the day in view, not a filter
                on it, so it reads better beside the controls that choose the
                day than among the ones that narrow it — and the centre group is
                the first thing to run out of room on a narrow window.

                What stood here was the colour legend, naming the service or
                category each card's colour stands for. It has been dropped on
                request; the colours themselves are unchanged, and what they mean
                is still set in Settings › Appearance. */}
            <CalendarSearchButton
              onClick={openSearchModal}
              title="Search appointments across any date"
            />
          </>
        }
        center={
          /* Which day, over the middle of the day. The live badge travels with
             it because it says how fresh the day on screen is, which is a fact
             about the date rather than about the filters. */
          <>
            <CalendarLiveToggle
              isLive={isAutoRefresh}
              onToggle={() => {
                setIsAutoRefresh(!isAutoRefresh);
                toast.info(
                  isAutoRefresh
                    ? "Auto-refresh paused"
                    : "Auto-refresh resumed (every 5 seconds)",
                );
              }}
            />
            <HeaderDatePicker
              date={currentDate}
              onChange={setCurrentDate}
              navigationStepDays={viewMode === "day" ? 1 : 7}
              size="prominent"
              // Follow-ups are booked at fixed intervals, so the common
              // jumps are offered rather than stepped to a day at a time.
              quickJumpWeeks={[2, 4, 6, 8, 10, 12]}
            />
          </>
        }
        right={
          <>
            {canBookVisit ? (
              <CalendarAddButton
                title="Add appointment"
                onClick={() => {
                  // No slot in mind — seed only the day on screen and let
                  // reception choose the doctor and time in the wizard.
                  setSelectedSlot(null);
                  openReceptionBooking({ date: dateKey });
                }}
              />
            ) : null}
            {/* Scopes this calendar alone; the header still scopes the app. */}
            <CalendarBranchSwitcher
              branches={availableBranches}
              selectedId={calendarBranch?.id ?? null}
              headerBranchId={activeBranch?.id ?? null}
              onSelect={setBranchOverrideId}
            />
            <CalendarSidebarToggle
            isOpen={sidebarOpen}
            onToggle={() => {
              if (sidebarOpen) {
                closeSidebar();
              } else {
                setSidebarOpen(true);
              }
            }}
            />
          </>
        }
        mobileRow={
          <CalendarStatusPillsMobile
            chips={calendarStatusChips}
            activeKey={statusFilter}
            // The shell speaks in plain string keys; these came from this
            // page's own status vocabulary on the way in.
            onToggle={(key) => toggleStatusFilter(key as AppointmentStatusFilter)}
            trailing={
              <CalendarMobileStatusTrailing total={stats.total} now={now} />
            }
          />
        }
      />


      {/* ─── Closed-day banner ────────────────────────── */}
      {/* One fact the whole grid shares, stated once. Reception needs the reason
          to be able to tell a patient something, so the closure is named rather
          than the day merely being greyed out. */}
      {bannerClosure ? (
        <CalendarClosedDayBanner
          reason={bannerClosure.reason}
          detail="No appointments can be booked on this date. Existing bookings are still shown and can be rescheduled or cancelled."
        />
      ) : null}

      {/* ─── Main ─────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Calendar — the shared frame: corner, lane headers, gutter, body */}
        <CalendarGridFrame
          isMobile={isMobile}
          laneMinWidth={
            isDoctorDateColumnsMode
              ? GRID_STYLES.LANE_MIN_WIDTH_DAY
              : GRID_STYLES.LANE_MIN_WIDTH_DOCTOR
          }
          headerRef={docHeaderScrollRef}
          gutterRef={timeGutterScrollRef}
          bodyRef={calendarScrollRef}
          onBodyScroll={onBodyScroll}
          corner={
            /* [0,0] Visible doctor settings */
            <CalendarGridCorner
              icon={<Settings2 className="w-3.5 h-3.5" />}
              srLabel="Select visible doctors"
              onClick={() => setIsVisibleDoctorsDialogOpen(true)}
              disabled={allSelectableDoctors.length === 0}
              title="Select visible doctors"
              badgeCount={
                allSelectableDoctors.length > 0 ? visibleDoctors.length : null
              }
            />
          }
          header={
            /* [0,1] Doctor header — scrolls horizontally with the body */
            <>
              {calendarLanes.map((lane) => {
                const laneClosure = laneClosures.get(lane.id) ?? null;
                return (
                  <CalendarLaneHeader
                    key={lane.id}
                    lane={lane}
                    closure={laneClosure}
                    // The reason goes under the column only when the banner is
                    // not already carrying it — otherwise a whole-clinic
                    // closure prints the same sentence once per column on top
                    // of the banner. A doctor's own leave always shows here,
                    // because the banner never speaks for one column.
                    isReasonShownInBanner={Boolean(
                      laneClosure &&
                        bannerClosure &&
                        bannerClosure.kind === laneClosure.kind &&
                        bannerClosure.reason === laneClosure.reason,
                    )}
                  />
                );
              })}
              {false ? (
                <div className="min-w-[160px] md:min-w-[240px] flex-1 border-r border-gray-200 dark:border-zinc-800 px-2 md:px-3 py-2 flex items-center">
                  <Popover
                    open={isMoreDoctorsOpen}
                    onOpenChange={setIsMoreDoctorsOpen}
                  >
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 w-full justify-between gap-1.5 border-gray-200 bg-white px-2.5 text-xs text-gray-800 shadow-sm hover:bg-white dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-950"
                      >
                        <span className="truncate" style={{ fontWeight: 600 }}>
                          {hiddenDoctorCount > 0
                            ? `${hiddenDoctorCount}+ More Doctors`
                            : "Manage Doctors"}
                        </span>
                        <ChevronsUpDown className="w-3 h-3 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-[290px] p-0">
                      <Command>
                        <CommandInput placeholder="Search doctors..." />
                        <CommandList>
                          <CommandEmpty>No more doctors found.</CommandEmpty>
                          <CommandGroup heading="Add doctor columns">
                            {optionalDoctors.map((doctor) => {
                              const isSelected = extraVisibleDoctorIds.includes(
                                doctor.doctorId,
                              );

                              return (
                                <CommandItem
                                  key={doctor.doctorId}
                                  value={`${doctor.doctorName} ${doctor.department} ${doctor.specialization}`}
                                  onSelect={() => handleToggleExtraDoctor()}
                                >
                                  <Check
                                    className={`w-4 h-4 ${
                                      isSelected
                                        ? "opacity-100 text-[var(--brand-primary)]"
                                        : "opacity-0"
                                    }`}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[0.75rem] text-gray-900 dark:text-white">
                                      {doctor.doctorName}
                                    </p>
                                    <p className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
                                      {doctor.specialization
                                        ? `${doctor.department} • ${doctor.specialization}`
                                        : doctor.department}
                                    </p>
                                  </div>
                                </CommandItem>
                              );
                            })}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>
              ) : null}
            </>
          }
          gutter={
            /* [1,0] Time gutter — scrolls vertically with the body */
            <CalendarTimeGutter
              labels={timeLabels}
              totalHeight={dynamicTotalHeight}
              getTop={getTop}
            />
          }
          body={
            /* [1,1] Main grid — scrolls both ways, scrollbar here */
            <div
              className="flex relative"
              style={{ height: dynamicTotalHeight }}
            >
              {/* Doctor columns */}
              {shouldShowCalendarShimmer ? (
                <CalendarLaneSkeletons
                  laneCount={calendarLanes.length || 3}
                  keyPrefix="calendar-shimmer"
                />
              ) : calendarLanes.length === 0 ? (
                <CalendarGridEmptyState
                  message={`No sessions for ${currentDayName}`}
                />
              ) : !hasAnyTimelineEntries ? (
                <CalendarGridEmptyState
                  message={
                    isDoctorDateColumnsMode
                      ? "No appointments across the selected dates"
                      : `No appointments for ${currentDayName}`
                  }
                />
              ) : (
                <>
                  {calendarLanes.map((lane) => renderCalendarLaneColumn(lane))}
                </>
              )}
            </div>
          }
          overlay={
            /* ─── Full-width NOW line overlay (spans gutter + grid) ─── */
            showNowLine ? (
              <CalendarNowLine
                top={nowLineTop}
                scrollTop={calendarScrollTop}
                label={nowTimeLabel}
              />
            ) : null
          }
        />

        {isMobile ? sidebarPanel : null}
      </div>
      </div>
      {isMobile ? null : sidebarPanel}

      <PatientContactDialog
        target={contactAppt}
        onOpenChange={(open) => {
          if (!open) setContactAppt(null);
        }}
      />

      <AppointmentPaymentDialog
        appointment={paymentAppt}
        onOpenChange={(open) => {
          if (!open) {
            setPaymentAppt(null);
            if (paymentReturnsToBill) {
              setBillAppt(paymentReturnsToBill);
              setPaymentReturnsToBill(null);
            }
          }
        }}
        // The card's paid / partial state comes from the bill, so reload the
        // day quietly once money is in.
        onCollected={() => void loadAppointments(false, false)}
      />

      <AppointmentBillDialog
        appointment={billAppt}
        canManageInvoices={canManageInvoices}
        onOpenChange={(open) => {
          if (!open) {
            setBillAppt(null);
          }
        }}
        onCollectPayment={(target) => {
          setBillAppt(null);
          setPaymentReturnsToBill(target);
          setPaymentAppt({ id: target.id, patientName: target.patientName });
        }}
        onChanged={() => void loadAppointments(false, false)}
      />

      {/* Choosing what a booking is for, and — when it turns out not to exist
          yet — maintaining the Services master without leaving the booking.
          What it creates goes onto the appointment straight away rather than
          making reception find it in the list again. */}
      <ServicePickerSheet
        open={isServicePickerOpen}
        onOpenChange={setIsServicePickerOpen}
        services={servicePickerOptions}
        packages={packagePickerOptions}
        isAdding={isSavingService}
        onSelect={(value) => void handleAddCatalogueSelection(value)}
        allowedKinds={allowedServiceKinds}
        onCreated={(saved) => {
          if (saved.kind === "consultation") {
            void reloadConsultationServices();
            // No column on the line for a consultation service, so it goes on
            // as a custom line snapshotting name and price.
            void handleAddService({
              name: saved.name,
              unitPrice: saved.price,
            });
            return;
          }

          // A procedure keeps its link to the catalogue and is priced
          // server-side, so it goes on by id.
          void reloadServiceCatalogue();
          void handleAddService({ procedureCatalogId: saved.id });
        }}
        onPackageCreated={(packageId) =>
          void (async () => {
            try {
              // Read back for the priced total the server stored, then put
              // on the booking the same way a picked package goes on.
              const saved =
                await procedurePackagesService.getPackageById(packageId);
              const price = Number(saved.finalPrice ?? 0);
              setServicePackages((current) => [
                ...current.filter((item) => item.id !== saved.id),
                { id: saved.id, name: saved.name, price },
              ]);
              await handleAddService({ name: saved.name, unitPrice: price });
            } catch {
              toast.error(
                "Package created, but it could not be read back — pick it from the Package tab.",
              );
            }
          })()
        }
      />

      {/* The only way into Reception Booking — it has no route of its own */}
      <Dialog
        open={Boolean(receptionBookingPrefill)}
        onOpenChange={(open) => {
          if (!open) {
            closeReceptionBooking();
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-hidden p-0`}
        >
          <DialogTitle className="sr-only">Reception Booking</DialogTitle>
          <DialogDescription className="sr-only">
            Book a consultation and/or a procedure in one visit.
          </DialogDescription>
          {receptionBookingPrefill ? (
            <ReceptionBookingWizard
              fontVariableClass={receptionFontClass}
              onClose={() => closeReceptionBooking()}
              prefill={receptionBookingPrefill}
              onBooked={(result) => {
                closeReceptionBooking();
                // Whatever popup it was opened over described the visit before
                // this booking; the booked one reopens below once it loads.
                closeAppointmentModal();

                /*
                 * A visit can produce more than one appointment — a consult and
                 * a procedure booked together. The first is the one reception
                 * was making; the rest hang off it and are reachable from the
                 * same patient's day.
                 */
                const bookedAppointmentId =
                  result?.consult?.appointmentId ?? result?.appointmentIds?.[0];

                /*
                 * And it may not be on the day in view: the wizard books any
                 * date. Move the calendar there first, or the fetch below
                 * returns a day that cannot contain the booking and the modal
                 * would wait for a row that is never coming.
                 */
                const bookedDate = result?.consult?.appointmentDate;
                if (bookedDate && /^\d{4}-\d{2}-\d{2}$/.test(bookedDate)) {
                  const [year, month, day] = bookedDate.split("-").map(Number);
                  setCurrentDate(new Date(year, month - 1, day));
                }

                if (bookedAppointmentId) {
                  setPendingBookedAppointmentId(bookedAppointmentId);
                }

                void loadAppointments();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Writing up a sitting, over the calendar. The very same
          `ProcedureRecordPage` the procedures screen opens in its modal layout,
          so the record never drifts between the two ways in. */}
      <Dialog
        // Enforced here too, not only by hiding the buttons: nothing else stands
        // between this modal and a role that may not write the record.
        open={Boolean(recordEntry) && canOpenProcedureRecord}
        onOpenChange={(open) => {
          if (!open) {
            setRecordEntry(null);
            // The record can change a sitting's state, so the grid behind it is
            // refreshed on the way out rather than left stale.
            void loadAppointments();
          }
        }}
      >
        <DialogContent
          /* Closing is deliberate: a stray click on the calendar behind must
             not discard a half-written record. */
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
          showCloseButton={false}
          className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-y-auto p-0`}
        >
          {/* No band here: the record draws its own, with the close in it. */}
          <DialogTitle className="sr-only">Procedure Record</DialogTitle>
          <DialogDescription className="sr-only">
            Document the procedure and collect sign-offs.
          </DialogDescription>
          {recordEntry ? (
            <ProcedureRecordPage
              layoutMode="modal"
              entry={recordEntry}
              onClose={() => setRecordEntry(null)}
            />
          ) : null}
          <ModalBottomSpacer />
        </DialogContent>
      </Dialog>

      {/* Find a booking on any date, not just the one on screen */}
      <Dialog
        open={isSearchModalOpen}
        onOpenChange={(open) => {
          if (open) {
            openSearchModal();
          } else {
            closeSearchModal();
          }
        }}
      >
        <DialogContent className="max-h-[85vh] sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="h-4 w-4" />
              Search Appointments
            </DialogTitle>
            <DialogDescription>
              Search by patient name, ID, mobile or doctor across any date.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void runAppointmentSearch();
            }}
            className="space-y-3"
          >
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Patient name, ID, mobile, or doctor"
              autoFocus
            />
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={searchScope}
                onValueChange={(value) =>
                  setSearchScope(value as AppointmentSearchScope)
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APPOINTMENT_SEARCH_SCOPES.map((scope) => (
                    <SelectItem key={scope} value={scope}>
                      {APPOINTMENT_SEARCH_SCOPE_LABELS[scope]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={searchStatus} onValueChange={setSearchStatus}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {APPOINTMENT_UI_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="submit"
              className="h-9 w-full bg-[var(--brand-primary)] text-xs text-white hover:bg-[var(--brand-primary)]/90"
              disabled={isSearching || !canRunSearch}
            >
              {isSearching ? "Searching…" : "Search"}
            </Button>
            {/* Without this the button was a silent no-op: too short a query
                just cleared the results and said nothing. */}
            {!canRunSearch ? (
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                Type at least 2 characters, or narrow by date or status.
              </p>
            ) : null}
          </form>

          <ScrollArea className="max-h-[46vh]">
            <div className="space-y-1.5 pr-2">
              {searchResults.map((result) => {
                const meta = getAppointmentStatusMeta(result.status);
                return (
                  <button
                    key={result.id}
                    type="button"
                    onClick={() => openSearchResult(result)}
                    className="flex w-full items-center gap-2 rounded-md border border-gray-200 px-2.5 py-2 text-left transition-colors hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                    style={{ borderLeft: `3px solid ${meta.accent}` }}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {result.patientName}
                      </p>
                      <p className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
                        {result.date} · {result.time} · {result.doctorName}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[0.5625rem] ${meta.badge}`}
                    >
                      {result.status}
                    </span>
                  </button>
                );
              })}
              {hasSearched && !isSearching && searchResults.length === 0 ? (
                <p className="py-6 text-center text-xs text-gray-500 dark:text-zinc-400">
                  No appointments matched that search.
                </p>
              ) : null}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Appointment popup — a compact edit form, not a read-only viewer. Every
          row is something you can change; anything already visible on the card
          behind it (date, type, patient id, phone) is deliberately not repeated. */}
      <Dialog
        open={isAppointmentModalOpen && !!selectedAppt}
        onOpenChange={(open) => {
          if (!open) {
            closeAppointmentModal();
          }
        }}
      >
        {/*
         * The same frame the booking wizard uses, because this opens over it and
         * the two were plainly different objects: a 620px column of stacked rows
         * against a 1280px card with a coloured band. Same width, same rounded
         * band, same scrolling body — only the contents differ.
         *
         * `showCloseButton={false}` because the band carries its own; the
         * built-in one is positioned `absolute top-4 right-4` with no stacking
         * context and would sit on the gradient as a dark smudge.
         */}
        <DialogContent
          showCloseButton={false}
          className="flex max-h-[92dvh] w-[min(1180px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        >
          {selectedAppt && apptDraft
            ? (() => {
                const appt = selectedAppt;
                // The status is a chip in the header band and an editable
                // select in the form; neither wants the light-ground badge
                // palette, so its meta is no longer read here.
                const categoryMeta = getAppointmentCategoryMeta(appt.type);
                const draftSlot = apptSlotOptions.find(
                  (slot) => slot.time === apptDraft.startTime,
                );
                const draftEndTime = draftSlot?.endTime ?? appt.endTime;
                const draftDuration = Math.max(
                  0,
                  timeToMinutes(draftEndTime) -
                    timeToMinutes(apptDraft.startTime),
                );
                const allowedNext = getAllowedNextStatuses(appt.status);
                const isPending = Boolean(pendingStatusUpdates[appt.id]);
                // A dropped or finished booking cannot be moved, so the fields
                // that would move it are locked rather than offered and refused.
                const isTerminal =
                  appt.status === "Cancelled" ||
                  appt.status === "Not Available" ||
                  appt.status === "Checked Out";
                // Checked out and paid: the visit is closed. Nothing on the
                // booking, its services or its bill changes any more (the
                // server refuses it too).
                const isVisitClosed =
                  appt.status === "Checked Out" && appt.paymentStatus === "Paid";
                const canEditThisVisit = canEditAppointment && !isVisitClosed;
                const meetingJoinUrl = appt.meeting?.joinUrl?.trim() || null;

                /*
                 * A booking is a consultation, a procedure, or both — and the
                 * popup now shows only the halves it actually has, side by side
                 * when there are two.
                 *
                 * "Both" is a real state rather than a hypothetical: a visit can
                 * put a procedure on a consultation booking, which arrives here
                 * as a service line whose source is `procedure`. So the
                 * procedure half is offered whenever the *category* says so or
                 * a procedure line is on the booking, and the two service lists
                 * are split by the same predicate rather than being one
                 * undifferentiated pile.
                 */
                const procedureServiceLines = apptServices.filter(
                  (line) => resolveServiceLineKind(line.source) === "Procedure",
                );
                const consultServiceLines = apptServices.filter(
                  (line) => resolveServiceLineKind(line.source) !== "Procedure",
                );
                /*
                 * The decision itself lives in a helper, because it is the one
                 * thing in this dialog that cannot be checked by looking: every
                 * booking in the tenant is OPD today, so the procedure branch is
                 * unreachable on screen and would otherwise ship untested.
                 */
                const linkedSittings = appt.linkedSittings ?? [];
                const { hasConsultHalf, hasProcedureHalf, halfSpan } =
                  resolveAppointmentHalves({
                    type: appt.type,
                    serviceLines: apptServices,
                    linkedSittingCount: linkedSittings.length,
                  });
                /**
                 * Opens the procedure record over the calendar — from the header
                 * button and from the "Open procedure record" row alike, so the
                 * two cannot open it differently.
                 *
                 * Named after the procedure, not after whatever service happens
                 * to be first (a consultation line is not a procedure), and tied
                 * to the sitting when the procedure was booked as one, so the
                 * record shows which booking it belongs to.
                 *
                 * The popup stays open underneath, so closing the record goes
                 * back to it rather than to the calendar.
                 */
                const openProcedureRecord = () => {
                  setRecordEntry({
                    patientId: appt.patientId,
                    patientName: appt.patientName,
                    doctorId: appt.doctorId,
                    date: linkedSittings[0]?.date || appt.date,
                    procedureName:
                      procedureServiceLines[0]?.name ??
                      linkedSittings[0]?.name ??
                      appt.procedures?.[0] ??
                      appt.type,
                    scheduledCaseId: linkedSittings[0]?.id ?? null,
                    step: "record",
                  });
                };
                /*
                 * A half that has the whole width lays its own rows into two
                 * columns; a half sharing the width with another stacks them.
                 *
                 * Without this a single-half booking — which is most of them —
                 * put one narrow label column beside a control stretched across
                 * a thousand pixels, with the right half of the dialog empty
                 * below it. Wide is not the same as usable.
                 */
                const halfLayout = halfSpan
                  ? "grid gap-x-8 gap-y-3 lg:grid-cols-2"
                  : "flex flex-col gap-3";

                /**
                 * The service chips, for either half.
                 *
                 * Both halves render the same chip — same colour rule, same
                 * remove button — so a procedure reads the same whichever list
                 * it is sitting in. Written once here rather than twice in the
                 * markup below.
                 */
                const renderServiceChips = (
                  lines: typeof apptServices,
                ) =>
                  lines.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {lines.map((line) => (
                        // Coloured by what the line is, from the shared
                        // category palette — a procedure is the same amber here
                        // as on the calendar card. Colour is never the only
                        // signal: the dot carries a text label for screen
                        // readers, since amber-vs-grey is exactly the
                        // distinction colour blindness takes away.
                        <span
                          key={line.id}
                          className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                          style={serviceChipStyle(
                            resolveServiceLineColor(line, servicePickerOptions),
                          )}
                        >
                          <span className="sr-only">
                            {resolveServiceLineKind(line.source) === "Procedure"
                              ? "Procedure:"
                              : "Other service:"}
                          </span>
                          {line.name}
                          {line.quantity > 1 ? ` ×${line.quantity}` : ""}
                          <span className="opacity-70">
                            ₹{Number(line.amount).toLocaleString("en-IN")}
                          </span>
                          {canEditThisVisit ? (
                            <CalendarTooltip label={`Remove ${line.name}`} disabled={isSavingService}>
                              <button
                                type="button"
                                onClick={() => void handleRemoveService(line.id, line.name)}
                                disabled={isSavingService}
                                aria-label={`Remove ${line.name}`}
                                className="opacity-60 hover:opacity-100 disabled:opacity-40"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </CalendarTooltip>
                          ) : null}
                        </span>
                      ))}
                      <span className="flex items-center px-1 text-xs text-gray-600 dark:text-zinc-400">
                        Total ₹
                        {lines
                          .reduce((sum, line) => sum + Number(line.amount), 0)
                          .toLocaleString("en-IN")}
                      </span>
                    </div>
                  ) : null;

                /**
                 * Procedures booked with this appointment as their own sittings.
                 *
                 * The reception wizard books the consultation and the procedure
                 * as two bookings in one visit, so the procedure is not a line
                 * on this appointment and the list above never showed it. Shown
                 * here as a procedure chip with when, where and what it costs.
                 * Not removable from here: it is its own booking, changed on the
                 * procedure calendar.
                 */
                /*
                 * A sitting booked with this visit can be on another day (the
                 * peel the next morning). A bare "10:00 AM" read as today, so
                 * the day is named whenever it is not this visit's day.
                 */
                const sittingWhen = (sitting: AppointmentLinkedSitting) => {
                  const otherDay =
                    sitting.date &&
                    sitting.date.slice(0, 10) !== appt.date.slice(0, 10);
                  const time = sitting.time ? formatTime12(sitting.time) : "";
                  return otherDay
                    ? [formatBillDate(sitting.date), time]
                        .filter(Boolean)
                        .join(" · ")
                    : time;
                };

                const renderLinkedSittings = () =>
                  (appt.linkedSittings ?? []).length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {(appt.linkedSittings ?? []).map((sitting) => (
                        <React.Fragment key={sitting.id}>
                        <span
                          className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                          // The colour rule a procedure line uses, so the same
                          // procedure looks the same whichever way it was
                          // booked.
                          style={serviceChipStyle(
                            resolveServiceLineColor(
                              {
                                name: sitting.name,
                                procedureCatalogId: sitting.procedureId ?? null,
                              },
                              servicePickerOptions,
                            ),
                          )}
                          title={`${sitting.name} — booked as its own sitting${
                            sitting.status ? ` (${sitting.status})` : ""
                          }`}
                        >
                          <span className="sr-only">Procedure:</span>
                          {sitting.name}
                          <span className="opacity-70">
                            {sittingWhen(sitting)}
                            {sitting.roomName ? ` · ${sitting.roomName}` : ""}
                          </span>
                          <span className="opacity-70">
                            ₹{Number(sitting.price).toLocaleString("en-IN")}
                          </span>
                        </span>
                        {/* The other procedures picked for this sitting at
                            booking. They are billed on it as extras, so they
                            share its time and room — the same chip, without
                            repeating when and where. */}
                        {(sitting.additionalServices ?? []).map(
                          (extra, index) => (
                            <span
                              key={`${sitting.id}-extra-${index}`}
                              className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                              style={serviceChipStyle(
                                resolveServiceLineColor(
                                  {
                                    name: extra.name,
                                    procedureCatalogId:
                                      extra.procedureCatalogId ?? null,
                                  },
                                  servicePickerOptions,
                                ),
                              )}
                              title={`${extra.name} — on the ${sitting.name} sitting`}
                            >
                              <span className="sr-only">
                                {extra.procedureCatalogId
                                  ? "Procedure:"
                                  : "Other service:"}
                              </span>
                              {extra.name}
                              {extra.quantity > 1 ? ` ×${extra.quantity}` : ""}
                              <span className="opacity-70">
                                ₹{Number(extra.amount).toLocaleString("en-IN")}
                              </span>
                            </span>
                          ),
                        )}
                        </React.Fragment>
                      ))}
                      <span className="flex items-center px-1 text-xs text-gray-600 dark:text-zinc-400">
                        Total ₹
                        {sumLinkedSittings(appt.linkedSittings ?? []).toLocaleString(
                          "en-IN",
                        )}
                      </span>
                    </div>
                  ) : null;

                /** The one entry point into the service picker, for either half. */
                const addServiceButton = canEditThisVisit ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 w-fit text-xs"
                    disabled={isSavingService}
                    onClick={() => setIsServicePickerOpen(true)}
                  >
                    <Plus className="mr-1 h-3 w-3" />
                    Add Service
                  </Button>
                ) : null;

                return (
                  <>
                    {/*
                      * The booking wizard's header band, in this dialog's own
                      * words: who and when on the left, the state and the
                      * actions on the right, the close inside the band rather
                      * than floating over it.
                      *
                      * Same gradient, so the popup a booking opens into looks
                      * like the wizard that made it rather than a different
                      * screen borrowed from somewhere else. Inset and rounded
                      * like every other modal's band, not edge to edge.
                      */}
                    <div className="m-5 mb-0 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl bg-[linear-gradient(135deg,var(--procedure),var(--consult))] px-6 py-4 text-white">
                      <div className="min-w-0">
                        <DialogTitle
                          className="truncate text-lg tracking-tight"
                          style={{ fontWeight: 600 }}
                        >
                          {appt.patientName}
                          <span className="ml-2 text-sm font-light text-white/75">
                            {getAppointmentDisplayPatientId(appt)}
                          </span>
                          {appt.tokenNumber ? (
                            <span
                              className="ml-2 rounded bg-white/20 px-1.5 py-0.5 text-xs font-semibold tabular-nums"
                              title="Queue token"
                            >
                              {appt.tokenNumber}
                            </span>
                          ) : null}
                        </DialogTitle>
                        <p className="text-xs font-light text-white/85">
                          {categoryMeta.label} with{" "}
                          {appt.doctorName.replace("Dr. ", "")} •{" "}
                          {formatTime12(appt.time)}
                        </p>
                        <DialogDescription className="sr-only">
                          Appointment for {appt.patientName} at {appt.time}
                        </DialogDescription>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1">
                        {/* No status chip here. It said the same thing as the
                            editable Status row two lines below it, and said it
                            in a pill that looks pressable and is not — which is
                            worse than not showing it, because the one place the
                            status *can* be changed is the one that looked
                            read-only. The band already carries the booking's
                            identity; the state belongs with the control that
                            sets it. */}
                        {/* Labelled, because "open the medical record" is the
                            action people reach for most and an icon alone does
                            not say so. */}
                        {canViewConsultationRecord ? (
                          <CalendarTooltip label="Open medical record" side="bottom">
                            <Button
                              variant="ghost"
                              size="sm"
                              className={`gap-1 px-2 text-xs ${HEADER_BAND_ACTION}`}
                              onClick={() =>
                                navigateTo(consultationRecordPath(appt, canOpenConsultationRecord))
                              }
                            >
                              <FileText className="h-3.5 w-3.5" />
                              EMR
                            </Button>
                          </CalendarTooltip>
                        ) : null}
                        {/* Beside EMR, only when procedures are booked with
                            this appointment: the tooltip names them, and a
                            click opens the procedure record over the calendar,
                            as the "Open procedure record" row does. */}
                        {(() => {
                          const headerProcedures = describeProcedureIcon({
                            procedures: appt.procedures ?? [],
                            patientName: appt.patientName,
                          });
                          if (!headerProcedures.hasProcedures) {
                            return null;
                          }
                          const canOpen =
                            canOpenProcedureRecord && Boolean(appt.patientId);
                          return (
                            <CalendarTooltip label={canOpen ? headerProcedures.tooltip : headerProcedures.summary} side="bottom" disabled={!canOpen}>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className={HEADER_BAND_ACTION}
                                aria-label={
                                  canOpen
                                    ? headerProcedures.tooltip
                                    : headerProcedures.summary
                                }
                                disabled={!canOpen}
                                onClick={openProcedureRecord}
                              >
                                <Syringe className="h-3.5 w-3.5" />
                              </Button>
                            </CalendarTooltip>
                          );
                        })()}
                        <CalendarTooltip label="Patient details" side="bottom" disabled={!appt.patientId}>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Patient details"
                            className={HEADER_BAND_ACTION}
                            disabled={!appt.patientId}
                            onClick={() =>
                              openPatientDetail(appt.patientId, appt.patientName)
                            }
                          >
                            <User className="h-3.5 w-3.5" />
                          </Button>
                        </CalendarTooltip>
                        {canManageAppointmentBilling ? (
                          <CalendarTooltip label={canManageAppointmentBilling ? "Raise a bill" : "No billing permission"} side="bottom" disabled={!appt.patientId || !canManageAppointmentBilling}>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Raise a bill"
                              className={HEADER_BAND_ACTION}
                              disabled={
                                !appt.patientId || !canManageAppointmentBilling
                              }
                              onClick={() =>
                                setBillAppt({
                                  id: appt.id,
                                  patientName: appt.patientName,
                                  patientNumber:
                                    getAppointmentDisplayPatientId(appt),
                                  doctorName: appt.doctorName,
                                  when: `${formatBillDate(appt.date)} • ${formatTime12(appt.time)}`,
                                })
                              }
                            >
                              <Receipt className="h-3.5 w-3.5" />
                            </Button>
                          </CalendarTooltip>
                        ) : null}
                        {canBookVisit ? (
                          <CalendarTooltip label="Book another for this patient" side="bottom">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Book another for this patient"
                              className={HEADER_BAND_ACTION}
                              onClick={() => openBookAnother(appt)}
                            >
                              <CalendarPlus className="h-3.5 w-3.5" />
                            </Button>
                          </CalendarTooltip>
                        ) : null}
                        {/* The dialog's built-in close is turned off for this
                            popup, so the band carries its own — in the band's
                            palette rather than as a dark mark on the gradient. */}
                        <CalendarTooltip label="Close" side="bottom">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className={`${HEADER_BAND_ACTION} ml-1 size-8 rounded-full border border-white/40 bg-white/15 hover:bg-white/25`}
                            aria-label="Close"
                            onClick={closeAppointmentModal}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </CalendarTooltip>
                      </div>
                    </div>

                    {/* Only this scrolls, so the band above and the actions
                        below stay put on a short window — the wizard behaves the
                        same way. */}
                    <div className="min-h-0 flex-1 overflow-y-auto">
                    {/* Patient block — identity in one bordered box, the way the
                        reference software groups it, so the form below is only
                        the appointment itself. */}
                    <div className="px-6 pt-4">
                      <div className={FIELD_ROW_TALL}>
                        <label className={`pt-2 ${FIELD_LABEL}`}>Patient</label>
                        <div className="rounded-md border border-gray-200 px-3 py-2 dark:border-zinc-800">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span
                              className="text-sm text-gray-900 dark:text-white"
                              style={{ fontWeight: 600 }}
                            >
                              {appt.patientName}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-zinc-400">
                              {getAppointmentDisplayPatientId(appt)}
                            </span>
                            {appt.patientAge != null || appt.patientGender ? (
                              <span className="text-xs text-gray-500 dark:text-zinc-400">
                                {[
                                  appt.patientAge != null
                                    ? `${appt.patientAge}y`
                                    : null,
                                  appt.patientGender,
                                ]
                                  .filter(Boolean)
                                  .join(" | ")}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                            {appt.patientPhone ? (
                              <>
                                <a
                                  href={`tel:${appt.patientPhone}`}
                                  className="flex items-center gap-1 text-gray-600 hover:text-[var(--brand-primary)] dark:text-zinc-300"
                                >
                                  <Phone className="h-3.5 w-3.5" />
                                  {appt.patientPhone}
                                </a>
                                <a
                                  href={`sms:${appt.patientPhone}`}
                                  className="flex items-center gap-1 text-gray-600 hover:text-[var(--brand-primary)] dark:text-zinc-300"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                  Message
                                </a>
                              </>
                            ) : (
                              <span className="text-gray-500 dark:text-zinc-500">
                                No phone on file
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={!appt.patientId}
                              onClick={() =>
                                openPatientDetail(
                                  appt.patientId,
                                  appt.patientName,
                                )
                              }
                              className="text-xs text-[var(--brand-primary)] hover:underline disabled:opacity-50"
                            >
                              Patient Summary
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>


                    {/* The form. Label left, control right, one height — and
                        two columns once there is room for them, which is what
                        turns a long vertical scroll into something that reads
                        across. The rows whose control is not a single line take
                        the full width; see `FIELD_ROW_TALL`. */}
                    <div className="grid gap-x-8 gap-y-3 px-6 py-4 lg:grid-cols-2">
                      <div className={FIELD_ROW}>
                        <label className={FIELD_LABEL}>
                          {currentSitting
                            ? "Consultation Date & Time"
                            : "Date & Time"}
                        </label>
                        {/* Wraps instead of squeezing: on a phone the dialog
                            is ~384px wide and these four controls do not fit on
                            one line, and the date input used to absorb all of
                            the shortfall down to nothing. */}
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="date"
                            min={getTodayIsoDate()}
                            value={apptDraft.date}
                            onChange={(event) =>
                              updateApptDraft({ date: event.target.value })
                            }
                            disabled={isTerminal}
                            aria-label="Appointment date"
                            className={`${FIELD_CONTROL} min-w-[7.5rem] flex-1 [&::-webkit-calendar-picker-indicator]:ml-auto`}
                          />
                          <SlotTimeSelect
                            value={apptDraft.startTime}
                            slots={apptSlotOptions.map((slot) => slot.time)}
                            onValueChange={(value) =>
                              updateApptDraft({ startTime: value })
                            }
                            disabled={isTerminal}
                            ariaLabel="Start time"
                            className={`${FIELD_CONTROL} ${TIME_FIELD}`}
                          />
                          {/* End time is derived from the slot the schedule
                              defines; shared with the procedure popup. */}
                          <SlotEndTime
                            endTime={draftEndTime}
                            durationMinutes={draftDuration}
                            labelClassName={FIELD_LABEL}
                            className={`${FIELD_STATIC} ${TIME_FIELD}`}
                          />
                        </div>
                      </div>


                      {/* The procedure's own day and time, beside the
                          consultation's: a sitting the next morning is moved
                          here, against its room's free times. */}
                      {currentSitting && currentSittingDraft ? (
                        <div className={FIELD_ROW}>
                          <label className={FIELD_LABEL}>
                            Procedure Date &amp; Time
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              type="date"
                              min={getTodayIsoDate()}
                              value={currentSittingDraft.date}
                              onChange={(event) =>
                                setSittingDraft({
                                  ...currentSittingDraft,
                                  date: event.target.value,
                                })
                              }
                              disabled={isSittingLocked}
                              aria-label="Procedure date"
                              className={`${FIELD_CONTROL} min-w-[7.5rem] flex-1 [&::-webkit-calendar-picker-indicator]:ml-auto`}
                            />
                            {currentSitting.roomId ? (
                              <Select
                                value={currentSittingDraft.time}
                                onValueChange={(value) =>
                                  setSittingDraft({
                                    ...currentSittingDraft,
                                    time: value,
                                  })
                                }
                                disabled={isSittingLocked}
                              >
                                <SelectTrigger
                                  aria-label="Procedure start time"
                                  className={`${FIELD_CONTROL} ${TIME_FIELD}`}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {!sittingSlotOptions?.includes(
                                    currentSittingDraft.time,
                                  ) ? (
                                    <SelectItem value={currentSittingDraft.time}>
                                      {formatTime12(currentSittingDraft.time)}
                                    </SelectItem>
                                  ) : null}
                                  {(sittingSlotOptions ?? []).map((time) => (
                                    <SelectItem key={time} value={time}>
                                      {formatTime12(time)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <Input
                                type="time"
                                step={900}
                                value={currentSittingDraft.time}
                                onChange={(event) =>
                                  setSittingDraft({
                                    ...currentSittingDraft,
                                    time: event.target.value,
                                  })
                                }
                                disabled={isSittingLocked}
                                aria-label="Procedure start time"
                                className={`${FIELD_CONTROL} ${TIME_FIELD}`}
                              />
                            )}
                            <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                              {currentSitting.estimatedDurationMinutes}m
                              {currentSitting.roomLabel
                                ? ` · ${currentSitting.roomLabel}`
                                : ""}
                            </span>
                            {isSittingDirty && !isSittingSlotAvailable ? (
                              <p className="w-full text-xs text-amber-600 dark:text-amber-400">
                                {sittingSlotOptions === null
                                  ? "Checking the room's free times..."
                                  : sittingSlotOptions.length === 0
                                    ? "The room has no free time on this date. Pick another date."
                                    : "That time is not free in the room. Choose one of the listed times."}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      {/* Said plainly rather than left for the save to fail on:
                          a practitioner with no session that day has no slot to
                          move the booking into. */}
                      {!isDraftSlotAvailable ? (
                        <div
                          className={`${FIELD_ROW} ${currentSitting ? "lg:col-span-2" : ""}`}
                        >
                          <span />
                          <p className="text-xs text-amber-600 dark:text-amber-400">
                            {apptSlotOptions.length === 0
                              ? "This practitioner has no slots on the chosen date. Pick another date or practitioner."
                              : "That time is not on this practitioner's schedule. Choose one of the listed times."}
                          </p>
                        </div>
                      ) : null}

                      <div className={FIELD_ROW}>
                        <label className={FIELD_LABEL}>
                          {currentSitting ? "Consultation Status" : "Status"}
                        </label>
                        <Select
                          value={appt.status}
                          onValueChange={(value) =>
                            handleQuickStatus(
                              appt.id,
                              value as Appointment["status"],
                            )
                          }
                          disabled={
                            isPending ||
                            !canEditThisVisit ||
                            allowedNext.length === 0
                          }
                        >
                          <SelectTrigger className={FIELD_CONTROL}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={appt.status}>
                              {appt.status}
                            </SelectItem>
                            {allowedNext.map((status) => (
                              <SelectItem key={status} value={status}>
                                {status}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Each half has its own status: the consultation can
                          be Checked Out while tomorrow's peel is still
                          Scheduled. */}
                      {currentSitting ? (
                        <div className={FIELD_ROW}>
                          <label className={FIELD_LABEL}>Procedure Status</label>
                          <Select
                            value={currentSitting.status}
                            onValueChange={(value) =>
                              void handleSittingStatus(value)
                            }
                            disabled={
                              isSavingSittingStatus ||
                              !canChangeSittingStatus ||
                              getAllowedNextProcedureStatuses(
                                currentSitting.status,
                              ).length === 0
                            }
                          >
                            <SelectTrigger className={FIELD_CONTROL}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={currentSitting.status}>
                                {currentSitting.status}
                              </SelectItem>
                              {getAllowedNextProcedureStatuses(
                                currentSitting.status,
                              ).map((status) => (
                                <SelectItem key={status} value={status}>
                                  {status}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ) : null}

                      {/* What kind of booking this is, in the same colours and
                          icon the calendar card uses, so the pane and the grid
                          can never disagree. It leads the two halves below
                          because it is what decides which of them appear.

                          Called "Appointment Type" rather than "Category": the
                          desk asks "what type of appointment is this", and the
                          word category said nothing about the answer being OPD
                          or a procedure.

                          Read-only on purpose. It drives the card colour, the
                          derived visit nature and which services belong on the
                          booking, so switching it after the fact is a real
                          decision rather than a dropdown — and the appointment
                          draft does not carry `type` today. Changing it means
                          rebooking. */}
                      <div className={`${FIELD_ROW} lg:col-span-2`}>
                        <label className={FIELD_LABEL}>Appointment Type</label>
                        <div className={`${FIELD_STATIC} gap-2`}>
                          <categoryMeta.Icon
                            className={`h-3.5 w-3.5 shrink-0 ${categoryMeta.colors.text}`}
                            aria-hidden="true"
                          />
                          <span
                            className={`rounded border px-2 py-0.5 text-xs ${categoryMeta.colors.badge}`}
                          >
                            {categoryMeta.label}
                          </span>
                          {hasConsultHalf ? (
                            <span
                              className={`rounded border px-2 py-0.5 text-xs ${getVisitNatureBadgeClass(
                                resolveAppointmentVisitNature({
                                  type: appt.type,
                                  seriesIndex: appt.seriesIndex,
                                  isFollowUpBooking: appt.isFollowUpBooking,
                                  reason: appt.followUp,
                                  notes: appt.notes,
                                }),
                              )}`}
                            >
                              {resolveAppointmentVisitNature({
                                type: appt.type,
                                seriesIndex: appt.seriesIndex,
                                isFollowUpBooking: appt.isFollowUpBooking,
                                reason: appt.followUp,
                                notes: appt.notes,
                              })}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/*
                        * The two halves of a booking, side by side when it has
                        * both.
                        *
                        * A consultation booking wants its practitioner and what
                        * it is charged for; a procedure booking wants the same
                        * plus the room it occupies. Showing every one of those
                        * rows on every booking meant a procedure-only sitting
                        * carried an empty "Services" list and a consultation
                        * carried a "Room" it would never use.
                        *
                        * Each half is a column of the dialog's own grid, so with
                        * one half it fills the width and with two they sit
                        * beside each other without a second layout.
                        */}
                      {hasConsultHalf ? (
                        <div className={`${halfLayout} ${halfSpan}`}>
                          <p className={`${HALF_HEADING} lg:col-span-2`}>
                            Consultation
                          </p>
                          <div className={FIELD_ROW}>
                            <label className={FIELD_LABEL}>Practitioner</label>
                            <Select
                              value={apptDraft.doctorId}
                              onValueChange={(value) =>
                                updateApptDraft({ doctorId: value })
                              }
                              disabled={isTerminal}
                            >
                              <SelectTrigger className={FIELD_CONTROL}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {schedules.map((doctor) => (
                                  <SelectItem
                                    key={doctor.doctorId}
                                    value={doctor.doctorId}
                                  >
                                    {doctor.doctorName}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className={FIELD_ROW_TALL_INNER}>
                            <label className={`pt-2 ${FIELD_LABEL}`}>
                              Services
                            </label>
                            <div className="flex flex-col gap-2">
                              {/* The consultation is charged as the visit's
                                  fee, not as a service line, so it is shown as
                                  the fee. Only services actually added to the
                                  booking appear as chips under it. */}
                              <div className={`${FIELD_STATIC} flex-wrap gap-1.5 text-sm`}>
                                {/* Which consultation the fee is for, as the
                                    booking recorded it ("Consult type: …"). */}
                                <span className="text-gray-500 dark:text-zinc-400">
                                  {splitConsultTypeNote(appt.notes).consultType
                                    ? `${splitConsultTypeNote(appt.notes).consultType} fee`
                                    : "Consultation fee"}
                                </span>
                                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                                  ₹{Number(appt.fee ?? 0).toLocaleString("en-IN")}
                                </span>
                                {isAwaitingOnlinePaymentBooking(appt) ? (
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[0.6875rem] ${statusToneBadge("warning")}`}
                                    title={describeAwaitingPayment(
                                      appt.awaitingOnlinePaymentUntil,
                                    )}
                                  >
                                    {AWAITING_PAYMENT_LABEL}
                                  </span>
                                ) : appt.paymentStatus ? (
                                  <span className="text-xs text-gray-500 dark:text-zinc-500">
                                    · {appt.paymentStatus}
                                  </span>
                                ) : null}
                              </div>
                              {consultServiceLines.length === 0 ? (
                                <p className="text-xs text-gray-400 dark:text-zinc-500">
                                  No extra services added.
                                </p>
                              ) : null}
                              {renderServiceChips(consultServiceLines)}
                              {addServiceButton}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {hasProcedureHalf ? (
                        <div className={`${halfLayout} ${halfSpan}`}>
                          <p className={`${HALF_HEADING} lg:col-span-2`}>
                            Procedure
                          </p>
                          {/* Only when there is no consultation half above it.
                              A booking carries one practitioner, so showing the
                              same person twice under two labels would read as
                              two people. */}
                          {hasConsultHalf ? null : (
                          <div className={FIELD_ROW}>
                            <label className={FIELD_LABEL}>Procedure Practitioner</label>
                            <Select
                              value={apptDraft.doctorId}
                              onValueChange={(value) =>
                                updateApptDraft({ doctorId: value })
                              }
                              disabled={isTerminal}
                            >
                              <SelectTrigger className={FIELD_CONTROL}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {schedules.map((doctor) => (
                                  <SelectItem
                                    key={doctor.doctorId}
                                    value={doctor.doctorId}
                                  >
                                    {doctor.doctorName}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          )}
                          <div className={FIELD_ROW_TALL_INNER}>
                            <label className={`pt-2 ${FIELD_LABEL}`}>
                              Procedure Services
                            </label>
                            <div className="flex flex-col gap-2">
                              {procedureServiceLines.length > 0
                                ? renderServiceChips(procedureServiceLines)
                                : null}
                              {renderLinkedSittings()}
                              {procedureServiceLines.length === 0 &&
                              linkedSittings.length === 0 ? (
                                <p className={`${FIELD_STATIC} text-sm text-gray-500 dark:text-zinc-400`}>
                                  None on this booking yet.
                                </p>
                              ) : null}
                              {addServiceButton}
                            </div>
                          </div>
                          {/* Was labelled "Resource", which said nothing about what
                              it does: it puts the booking in a room.

                              A procedure booked as its own sitting already has
                              its room and time on that booking, so they are
                              shown rather than offered for change here — the
                              room picker below would move this appointment,
                              not the sitting. */}
                          {linkedSittings.length > 0 &&
                          procedureServiceLines.length === 0 ? (
                            <div className={FIELD_ROW}>
                              <label className={FIELD_LABEL}>Room</label>
                              <div className={`${FIELD_STATIC} flex-wrap gap-x-3 gap-y-1 text-sm text-gray-900 dark:text-white`}>
                                {linkedSittings.map((sitting) => (
                                  <span key={sitting.id}>
                                    {sitting.roomName ?? "No room"}
                                    <span className="text-gray-500 dark:text-zinc-400">
                                      {sittingWhen(sitting)
                                        ? ` · ${sittingWhen(sitting)}`
                                        : ""}
                                      {linkedSittings.length > 1
                                        ? ` · ${sitting.name}`
                                        : ""}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                          <div className={FIELD_ROW}>
                            <label className={FIELD_LABEL}>Room</label>
                            <Select
                              value={appt.resourceId ?? "none"}
                              onValueChange={(value) =>
                                void handleResourceChange(appt.id, value)
                              }
                              disabled={
                                isSavingResource ||
                                !canEditThisVisit ||
                                rooms.length === 0
                              }
                            >
                              <SelectTrigger className={FIELD_CONTROL}>
                                <SelectValue
                                  placeholder={
                                    rooms.length === 0
                                      ? "No rooms configured"
                                      : "No room"
                                  }
                                />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">No room</SelectItem>
                                {rooms.map((room) => (
                                  <SelectItem key={room.id} value={room.id}>
                                    {room.name} · {room.type}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          )}
                        </div>
                      ) : null}

                      {/* Straight into this patient's procedure record. The
                          page already accepts a `patientId` deep link and
                          pre-fills from the booking, so the visit type,
                          procedure name and doctor carry across rather than
                          being retyped. */}
                      {canOpenProcedureRecord && hasProcedureHalf ? (
                      <div className={FIELD_ROW}>
                        <label className={FIELD_LABEL}>Procedure</label>
                        <button
                          type="button"
                          disabled={!appt.patientId}
                          // Over the calendar, not away from it: navigating
                          // threw away the day on screen, the filters and the
                          // popup the desk was working in.
                          onClick={openProcedureRecord}
                          className={`${FIELD_STATIC} w-fit gap-1.5 text-sm text-[var(--brand-primary)] hover:underline disabled:opacity-50 disabled:no-underline`}
                        >
                          <Syringe className="h-4 w-4" aria-hidden="true" />
                          Open procedure record
                        </button>
                      </div>
                      ) : null}

                      <div className={FIELD_ROW_TALL}>
                        <label className={`pt-2 ${FIELD_LABEL}`}>
                          Comments
                        </label>
                        {/* Two field-heights tall, so the block sits on the same
                            rhythm as the single-line rows above it. */}
                        <Textarea
                          value={apptDraft.notes}
                          onChange={(event) =>
                            updateApptDraft({ notes: event.target.value })
                          }
                          rows={2}
                          placeholder="Anything the desk should know"
                          disabled={isVisitClosed}
                          className="min-h-[72px] resize-none text-sm"
                        />
                      </div>

                      {appt.type === "Teleconsultation" ? (
                        <div className={FIELD_ROW}>
                          <label className={FIELD_LABEL}>Video call</label>
                          {meetingJoinUrl ? (
                            <a
                              href={meetingJoinUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={`${FIELD_STATIC} w-fit gap-1.5 text-sm text-[var(--brand-primary)] hover:underline`}
                            >
                              <Video className="h-4 w-4" />
                              Join call
                            </a>
                          ) : canBookAppointments ? (
                            <button
                              type="button"
                              onClick={() => void handleRetryMeeting(appt)}
                              disabled={Boolean(pendingMeetingRetries[appt.id])}
                              className={`${FIELD_STATIC} w-fit gap-1.5 text-sm text-amber-600 disabled:opacity-60 dark:text-amber-400`}
                              title="This teleconsult has no working link yet"
                            >
                              <RefreshCw className="h-4 w-4" />
                              {pendingMeetingRetries[appt.id]
                                ? "Creating…"
                                : "Retry link"}
                            </button>
                          ) : (
                            <span
                              className={`${FIELD_STATIC} text-xs text-gray-400 dark:text-zinc-500`}
                            >
                              No link yet
                            </span>
                          )}
                        </div>
                      ) : null}

                      {appt.cancellationReason ? (
                        <div className={FIELD_ROW_TALL}>
                          <label className="pt-2 text-xs text-red-500">
                            {appt.status === "Not Available"
                              ? "Not Available"
                              : "Cancelled"}
                          </label>
                          <p className="py-2 text-sm text-red-600 dark:text-red-400">
                            {appt.cancellationReason}
                          </p>
                        </div>
                      ) : null}
                    </div>

                    {appt.updatedAt ? (
                      <p className="px-4 pb-2 text-xs text-gray-400 dark:text-zinc-600">
                        Last updated{" "}
                        {new Date(appt.updatedAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </p>
                    ) : null}

                    </div>

                    {/* Footer */}
                    <div className="flex shrink-0 items-center gap-2 border-t border-gray-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-black">
                      {canEditThisVisit ? (
                        <Button
                          variant="outline"
                          className={`${FIELD_CONTROL} gap-1.5`}
                          // The booking wizard, opened on this visit and filled in
                          // with it, rather than a separate edit page: the same
                          // screen a booking is made on is the one it is changed
                          // on, consultation and procedure together.
                          // Over the popup, so closing the wizard comes back here.
                          onClick={() => {
                            openReceptionBooking(
                              {
                                editAppointmentId: appt.id,
                                patient: {
                                  id: appt.patientId,
                                  fullName: appt.patientName,
                                  patientNumber: appt.patientNumber ?? "",
                                  phone: appt.patientPhone || null,
                                },
                              },
                              { overAppointment: true },
                            );
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Full edit
                        </Button>
                      ) : null}
                      {isVisitClosed ? (
                        <span className="text-xs text-gray-500 dark:text-zinc-400">
                          Checked out and paid · this visit can no longer be changed
                        </span>
                      ) : null}
                      <div className="ml-auto flex items-center gap-2">
                        <Button
                          variant="outline"
                          className={FIELD_CONTROL}
                          onClick={closeAppointmentModal}
                        >
                          Close
                        </Button>
                        {(canEditThisVisit || canMoveSitting) && !isVisitClosed ? (
                          <Button
                            className={`${FIELD_CONTROL} bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90`}
                            disabled={
                              (!isApptDirty &&
                                !isSittingDirty &&
                                !isServicesDirty) ||
                              isSavingAppt ||
                              !isDraftSlotAvailable ||
                              !isSittingSlotAvailable
                            }
                            onClick={() => void handleSaveAppointment()}
                          >
                            {isSavingAppt ? "Saving…" : "Save"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </>
                );
              })()
            : null}
          <ModalBottomSpacer />
        </DialogContent>
      </Dialog>


      {/* Reason required before a booking is dropped */}
      <Dialog
        open={!!dropReasonDialog}
        onOpenChange={(open) => {
          if (!open) {
            setDropReasonDialog(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              {dropReasonDialog?.status === "Not Available"
                ? "Mark as Not Available"
                : "Cancel Appointment"}
            </DialogTitle>
            <DialogDescription>
              Recording why the slot was lost for{" "}
              <span style={{ fontWeight: 600 }}>
                {dropReasonDialog?.patientLabel}
              </span>
              . This is kept on the appointment.
            </DialogDescription>
          </DialogHeader>

          <Form {...dropReasonForm}>
            <form onSubmit={handleConfirmDropReason} className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  Reason <span className="text-red-500">*</span>
                </p>
                <Controller
                  control={dropReasonForm.control}
                  name="reasonOption"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select reason" />
                      </SelectTrigger>
                      <SelectContent>
                        {getAppointmentDropReasonOptions(
                          dropReasonDialog?.status ?? "Cancelled",
                        ).map((option) => (
                          <SelectItem key={option} value={option}>
                            {option === "other" ? "Other" : option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {dropReasonForm.formState.errors.reasonOption?.message ? (
                  <p className="text-xs text-red-500">
                    {dropReasonForm.formState.errors.reasonOption.message}
                  </p>
                ) : null}

                {dropReasonOption === "other" ? (
                  <>
                    <Controller
                      control={dropReasonForm.control}
                      name="reasonOther"
                      render={({ field }) => (
                        <Textarea
                          {...field}
                          value={field.value ?? ""}
                          placeholder="Enter reason"
                          rows={3}
                          className="resize-none"
                        />
                      )}
                    />
                    {dropReasonForm.formState.errors.reasonOther?.message ? (
                      <p className="text-xs text-red-500">
                        {dropReasonForm.formState.errors.reasonOther.message}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDropReasonDialog(null)}
                >
                  Keep Appointment
                </Button>
                <Button
                  type="submit"
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  {dropReasonDialog?.status === "Not Available"
                    ? "Mark Not Available"
                    : "Cancel Appointment"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!unpaidStartDialog}
        onOpenChange={(open) => {
          if (!open && !isSubmittingUnpaidStart) {
            setUnpaidStartDialog(null);
            unpaidStartForm.reset({
              reasonOption: "",
              reasonOther: "",
            });
          }
        }}
      >
        <DialogContent className="sm:max-w-md bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Start Consultation Without Payment
            </DialogTitle>
            <DialogDescription>
              Invoice is unpaid for{" "}
              <span style={{ fontWeight: 600 }}>
                {unpaidStartDialog?.patientLabel}
              </span>
              . Enter reason to continue.
            </DialogDescription>
          </DialogHeader>

          <Form {...unpaidStartForm}>
            <form onSubmit={handleConfirmStartUnpaid} className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  Reason <span className="text-red-500">*</span>
                </p>
                <Controller
                  control={unpaidStartForm.control}
                  name="reasonOption"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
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
                  )}
                />
                {unpaidStartForm.formState.errors.reasonOption?.message ? (
                  <p className="text-xs text-red-500">
                    {unpaidStartForm.formState.errors.reasonOption.message}
                  </p>
                ) : null}

                {unpaidStartReasonOption === "other" ? (
                  <>
                    <Controller
                      control={unpaidStartForm.control}
                      name="reasonOther"
                      render={({ field }) => (
                        <Textarea
                          {...field}
                          value={field.value ?? ""}
                          placeholder="Enter custom reason"
                          rows={3}
                          disabled={isSubmittingUnpaidStart}
                          className="resize-none"
                        />
                      )}
                    />
                    {unpaidStartForm.formState.errors.reasonOther?.message ? (
                      <p className="text-xs text-red-500">
                        {unpaidStartForm.formState.errors.reasonOther.message}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className="border-gray-200 dark:border-zinc-700"
                  disabled={isSubmittingUnpaidStart}
                  onClick={() => {
                    setUnpaidStartDialog(null);
                    unpaidStartForm.reset({
                      reasonOption: "",
                      reasonOther: "",
                    });
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="bg-amber-600 hover:bg-amber-700 text-white"
                  disabled={isSubmittingUnpaidStart}
                >
                  Continue Without Payment
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <CalendarVisibleLanesDialog
        open={isVisibleDoctorsDialogOpen}
        onOpenChange={setIsVisibleDoctorsDialogOpen}
        title="Select visible doctors"
        description="Choose which doctor columns you want to keep visible in the appointments calendar."
        searchPlaceholder="Search doctors..."
        noun="doctors"
        minSelectionMessage="Select at least one doctor to show in the calendar."
        emptyIcon={Stethoscope}
        emptyTitle="No doctors found"
        emptyHint="Try a different name, department, or specialization."
        options={doctorVisibilityOptions}
        visibleIds={visibleDoctorIds}
        defaultIds={defaultVisibleDoctorIds}
        currentlyVisibleCount={
          isDoctorDateColumnsMode ? null : visibleDoctors.length
        }
        onApply={handleSubmitVisibleDoctors}
      />
    </div>
  );
}
