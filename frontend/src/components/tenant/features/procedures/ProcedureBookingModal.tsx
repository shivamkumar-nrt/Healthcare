"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarPlus,
  FileText,
  Loader2,
  MessageSquare,
  Minus,
  Pencil,
  Phone,
  Plus,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  buildConsultationEmrHref,
  findLatestEmrConsultationId,
} from "@/components/tenant/features/patients/patient-emr-entry.helpers";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bookingService, type BookingProvider } from "@/services/booking.service";
import { appointmentsService } from "@/services/appointments.service";
import { procedureRoomsService } from "@/services/procedure-rooms.service";
import {
  procedureInventoryService,
  type ProcedureEquipment,
} from "@/services/procedure-inventory.service";
import {
  procedureWorkflowService,
  type ProcedureScheduledCase,
} from "@/services/procedure-workflow.service";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { useAuth } from "@/contexts/AuthContext";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { buildScheduleContactActionHref } from "@/components/tenant/features/schedule/ScheduleCalendarContactActions.helpers";
import {
  SLOT_TIME_FIELD,
  SlotEndTime,
  SlotTimeSelect,
} from "@/components/tenant/features/schedule/SlotTimeSelect";
import {
  addMinutesToTime,
  buildFreeSlotTimes,
  buildIntervalSlotTimes,
  formatTime12,
  getNowMinutes,
} from "@/components/tenant/features/schedule/slot-time.helpers";
import {
  buildServicePickerOptions,
  serviceChipStyle,
  type ServicePickerOption,
} from "@/components/tenant/features/services/service-catalogue.helpers";
import { ServicePickerSheet } from "@/components/tenant/features/services/ServicePickerSheet";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import { consultationServicesService } from "@/services/consultation-services.service";
import {
  getProcedurePatientPhone,
  PROCEDURE_STATUS_SEQUENCE,
} from "./procedure-calendar.helpers";
import {
  addSittingService,
  buildSittingPriceLines,
  canEditSittingServices,
  describeSlotProblem,
  removeSittingService,
  toSittingServiceInput,
  type SittingServiceLine,
  formatRupees,
  isDraftDirty,
  isSittingMove,
  isSittingSlotSelectable,
  isSittingTimeLocked,
  type SittingPriceSource,
} from "./procedure-booking-modal.helpers";
import { getTodayIsoDate } from "@/lib/iso-date";

/**
 * Opening a booking on the procedure calendar, as the OPD calendar opens one.
 *
 * A compact **edit form**, not a read-only viewer — which is the whole point of
 * the OPD popup and the thing the procedure side was missing. Every row here is
 * something you can change and save without leaving the day you are looking at;
 * anything already legible on the card behind it is deliberately not repeated.
 *
 * The rows mirror the appointment popup one for one, with the procedure's own
 * vocabulary where the two domains differ:
 *
 *   Patient · Date & Time · Status · Practitioner · Category · Room
 *   → then Consent and Anaesthesia, which are a procedure's equivalent of the
 *     appointment's Services line: the things that must be settled before the
 *     sitting can start.
 *
 * `Repeat` has no counterpart and is left out rather than faked — a repeating
 * procedure is a package of sittings, which is booked as a package and not as a
 * recurrence. `Full edit` opens the full detail for everything this form does
 * not carry.
 */

const ANAESTHESIA_OPTIONS = [
  "None",
  "Local",
  "General",
  "Spinal",
  "Sedation",
] as const;

const CONSENT_OPTIONS = ["Pending", "Signed", "Waived"] as const;

export type ProcedureBookingDraft = {
  scheduledDate: string;
  scheduledTime: string;
  status: ProcedureScheduledCase["status"];
  doctorId: string;
  roomId: string;
  consentStatus: string;
  anesthesiaType: string;
  specialInstructions: string;
  /**
   * Equipment the sitting is expected to need.
   *
   * This row is the procedure's answer to the appointment popup's Services
   * line: a set of things attached to the booking, added and removed in place.
   * Saved through the same `PUT` as everything else here rather than the
   * dedicated equipment endpoint, so one Save means one write and a failure
   * cannot leave the room changed but the trolley not.
   */
  plannedEquipment: PlannedEquipmentLine[];
  /**
   * The sitting's billed extras, added with + and taken off with − while it
   * is Scheduled (02-11-2026). Saved through the same `PUT`.
   */
  services: SittingServiceLine[];
};

export type PlannedEquipmentLine = {
  equipmentId?: string;
  label: string;
  quantity: number;
  notes?: string;
};

function toDraft(item: ProcedureScheduledCase): ProcedureBookingDraft {
  return {
    scheduledDate: item.scheduledDate ?? "",
    scheduledTime: (item.scheduledTime ?? "").slice(0, 5),
    status: item.status,
    doctorId: item.doctorId ?? "",
    roomId: (item as { roomId?: string | null }).roomId ?? "",
    consentStatus: item.consentStatus ?? "Pending",
    anesthesiaType: item.anesthesiaType ?? "None",
    specialInstructions:
      (item as { specialInstructions?: string | null }).specialInstructions ??
      "",
    plannedEquipment: (item.plannedEquipment ?? []).map((line) => ({
      equipmentId: line.equipmentId,
      label: line.label,
      quantity: line.quantity || 1,
      notes: line.notes,
    })),
    services: (
      (item as unknown as SittingExtras).additionalServices ?? []
    ).map((line) => {
      const quantity = Number(line.quantity ?? 1) || 1;
      return {
        procedureCatalogId: line.procedureCatalogId ?? null,
        name: line.name,
        quantity,
        unitPrice:
          line.unitPrice != null
            ? Number(line.unitPrice)
            : Number(line.amount ?? 0) / quantity,
      };
    }),
  };
}

/*
 * The appointment popup's field classes, so the two popups line up control for
 * control: one height, label column the same width, dashed read-only end time.
 */
const FIELD_CONTROL = "h-9 text-sm";
const FIELD_LABEL = "text-xs text-gray-500 dark:text-zinc-400";
const FIELD_STATIC = "flex h-9 items-center";

/*
 * A sitting with no room has no availability grid to ask, so its start is
 * offered from the working day at this step; the server still checks it.
 */
const ROOMLESS_DAY = { start: "06:00", end: "22:00", stepMinutes: 15 } as const;

/** Fields the list payload carries that the generated type does not yet name. */
type SittingExtras = Pick<
  SittingPriceSource,
  "procedureBaseCost" | "procedureCalendarColor" | "additionalServices"
> & {
  consultationAppointmentId?: string | null;
};

/**
 * An action inside the dialog's coloured header band.
 *
 * The grey these carried is for a white header; on the gradient it is nearly
 * invisible. White on a translucent white ground instead — `hover:text-white`
 * included, or the ghost button's own hover colour turns them dark on hover.
 */
const HEADER_BAND_ACTION =
  "text-white hover:bg-white/20 hover:text-white disabled:opacity-40";

/**
 * A labelled row in the booking form — the appointment popup's `FIELD_ROW`:
 * label left in a 104px column, control right, one height.
 *
 * Declared here rather than inside the modal on purpose. A component defined in
 * a render body is a new component *type* on every render, so React unmounts
 * the previous subtree and mounts a fresh one — which threw away the focused
 * field on every keystroke, so a note had to be typed one letter per click.
 */
function Row({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: React.ReactNode;
  /**
   * Take both columns.
   *
   * The dialog lays these into two columns on a wide screen, so a row is a cell
   * in that grid rather than a band across the whole modal. A row whose control
   * is not a single line — the patient card, the equipment list, the
   * instructions — is halved badly by that and wraps into a narrow ribbon, so it
   * opts out and spans instead.
   */
  wide?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-[104px_1fr] gap-3 ${
        wide ? "items-start" : "items-center"
      } ${wide ? "lg:col-span-2" : ""}`}
    >
      {/* A tall control's label sits level with its first line, as the
          appointment popup's `FIELD_ROW_TALL` does. */}
      <span className={`${wide ? "pt-2" : ""} ${FIELD_LABEL}`}>{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function ProcedureBookingModal({
  item,
  onSaved,
  onClose,
  onOpenRecord,
  onOpenFullDetail,
  onBookAnother,
}: {
  item: ProcedureScheduledCase;
  onSaved: () => void;
  onClose: () => void;
  /** Left out for a role that may not write the record; its ways in are then hidden. */
  onOpenRecord?: () => void;
  onOpenFullDetail: () => void;
  /**
   * Book again for the patient in front of the desk — the wizard opens with
   * their snapshot loaded, as the OPD appointment popup's own button does.
   */
  onBookAnother?: (item: ProcedureScheduledCase) => void;
}) {
  const { activeBranch, navigateTo } = useTenantDashboardContext();
  // Reception books sittings but does not open the clinical record behind them.
  const { canOpenConsultationRecord } = useClinicalRecordAccess();
  const { can } = useAuth();
  /*
   * Procedure staff who sign only their own part of the record — the
   * therapist sign-off without `status`, which runs the floor — see a sitting
   * but do not manage it: the popup is read-only and offers just the record and
   * the patient's details.
   */
  const viewOnly =
    can("procedure.workflow", "therapist-sign-off") &&
    !can("procedure.workflow", "status");
  const canUpdate = !viewOnly && can("procedure.workflow", "update");

  /**
   * The consultation the EMR button opens, or null when this patient has none.
   *
   * A sitting carries no consultation of its own — there is no `appointmentId`
   * on a scheduled case — so the record has to be found from the patient. Null
   * is a real answer: someone booked only for a procedure may never have had a
   * consultation, and the button is disabled rather than offered and dead.
   */
  const [emrConsultationId, setEmrConsultationId] = useState<string | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    setEmrConsultationId(null);
    // No lookup for a role that will never be offered the button.
    if (!canOpenConsultationRecord) return;
    void findLatestEmrConsultationId(item.patientId).then((consultationId) => {
      if (active) {
        setEmrConsultationId(consultationId);
      }
    });
    return () => {
      active = false;
    };
  }, [item.patientId, canOpenConsultationRecord]);
  /*
   * The app-wide "open the patient record here" service.
   *
   * Every other surface opens the record over whatever the user was looking at
   * rather than routing away from it, and a procedure is no different — the
   * calendar behind this dialog is exactly what somebody checking a patient's
   * history wants to come back to. The routed page still exists for deep links.
   */
  const { openPatientDetail } = usePatientDetailModal();
  const [draft, setDraft] = useState<ProcedureBookingDraft>(() => toDraft(item));
  const savedDraft = useMemo(() => toDraft(item), [item]);
  const [saving, setSaving] = useState(false);
  /** The server's refusal of the last save, shown beside the Save button. */
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The room's free start times for one room/day/therapist. */
  const [roomSlots, setRoomSlots] = useState<{
    key: string;
    times: string[];
  } | null>(null);
  const [doctors, setDoctors] = useState<BookingProvider[]>([]);
  const [therapists, setTherapists] = useState<BookingProvider[]>([]);
  /** The doctor of the consultation this sitting was booked with, if any. */
  const [consultingDoctor, setConsultingDoctor] = useState<{
    appointmentId: string;
    name: string;
  } | null>(null);
  const [equipment, setEquipment] = useState<ProcedureEquipment[]>([]);

  // Re-seeded when a different booking is opened, so the form never shows the
  // previous one's edits against this one's patient.
  useEffect(() => {
    setDraft(toDraft(item));
    setSaveError(null);
  }, [item]);

  useEffect(() => {
    let cancelled = false;
    const branchId = item.branchId ?? activeBranch?.id;

    void Promise.allSettled([
      bookingService.listProviders({ type: "doctor", branchId }),
      bookingService.listProviders({ type: "therapist", branchId }),
      procedureInventoryService.listEquipment({ limit: 100 }),
    ]).then(([providerResult, therapistResult, equipmentResult]) => {
      if (cancelled) return;
      setDoctors(
        providerResult.status === "fulfilled" ? providerResult.value : [],
      );
      setTherapists(
        therapistResult.status === "fulfilled" ? therapistResult.value : [],
      );
      setEquipment(
        equipmentResult.status === "fulfilled" ? equipmentResult.value.data : [],
      );
    });

    return () => {
      cancelled = true;
    };
  }, [activeBranch?.id, item.branchId]);

  // The consultation booked beside this sitting names the practitioner; the
  // sitting's own person is whoever performs it.
  const extras = item as unknown as SittingExtras;
  const consultationAppointmentId = extras.consultationAppointmentId ?? null;
  useEffect(() => {
    if (!consultationAppointmentId) return;
    let cancelled = false;
    void appointmentsService
      .getAppointmentById(consultationAppointmentId)
      .then((appointment) => {
        if (!cancelled && appointment?.doctorName) {
          setConsultingDoctor({
            appointmentId: consultationAppointmentId,
            name: appointment.doctorName,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [consultationAppointmentId]);
  const practitionerName =
    consultingDoctor?.appointmentId === consultationAppointmentId
      ? consultingDoctor?.name
      : null;

  /*
   * Who performs the sitting: a therapist, or a doctor doing it themselves.
   * Only doctors were offered before, so a sitting performed by a therapist
   * showed an empty field and could not be kept on save.
   */
  const performerOptions = useMemo(() => {
    const seen = new Set<string>();
    const pick = (list: BookingProvider[]) =>
      list.filter((person) => {
        if (seen.has(person.id)) return false;
        seen.add(person.id);
        return true;
      });
    return { therapists: pick(therapists), doctors: pick(doctors) };
  }, [doctors, therapists]);
  const performerKnown =
    performerOptions.therapists.some((person) => person.id === draft.doctorId) ||
    performerOptions.doctors.some((person) => person.id === draft.doctorId);

  const durationMinutes = item.estimatedDurationMinutes || 30;
  const endTime = useMemo(
    () =>
      draft.scheduledTime
        ? addMinutesToTime(draft.scheduledTime, durationMinutes)
        : "",
    [draft.scheduledTime, durationMinutes],
  );

  /*
   * The start times on offer, from the people's own availability — the call
   * the booking wizard makes since sittings are booked against people, not
   * rooms (02-11-2026): an Aesthetic Consultation's consultant (with its
   * therapist, if any), any other sitting's performer. The sitting being
   * edited does not block itself, nor does its consultation make anyone busy.
   */
  const consultantId = item.consultantId ?? null;
  const slotStaffId = consultantId ?? draft.doctorId;
  const roomSlotKey = `${slotStaffId}|${draft.scheduledDate}|${draft.doctorId}`;
  useEffect(() => {
    if (!slotStaffId || !draft.scheduledDate || !item.branchId) return;
    let cancelled = false;
    const key = `${slotStaffId}|${draft.scheduledDate}|${draft.doctorId}`;
    void procedureRoomsService
      .getStaffAvailability({
        staffId: slotStaffId,
        role: consultantId ? "consultant" : "therapist",
        therapistId:
          consultantId && draft.doctorId && draft.doctorId !== consultantId
            ? draft.doctorId
            : undefined,
        date: draft.scheduledDate,
        durationMinutes,
        branchId: item.branchId,
        excludeScheduledCaseId: item.id,
        excludeAppointmentId: consultationAppointmentId ?? undefined,
      })
      .then((availability) => {
        if (cancelled) return;
        setRoomSlots({
          key,
          times: buildFreeSlotTimes(availability.slots, {
            date: draft.scheduledDate,
            today: getTodayIsoDate(),
            nowMinutes: getNowMinutes(),
          }),
        });
      })
      .catch(() => {
        if (!cancelled) setRoomSlots({ key, times: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [
    slotStaffId,
    consultantId,
    draft.scheduledDate,
    draft.doctorId,
    durationMinutes,
    item.branchId,
    item.id,
    consultationAppointmentId,
  ]);

  /** Free start times, or null while they are loading. */
  const slotTimes = useMemo<string[] | null>(() => {
    if (!slotStaffId) {
      return draft.scheduledDate
        ? buildIntervalSlotTimes({
            ...ROOMLESS_DAY,
            date: draft.scheduledDate,
            today: getTodayIsoDate(),
            nowMinutes: getNowMinutes(),
          })
        : [];
    }
    return roomSlots?.key === roomSlotKey ? roomSlots.times : null;
  }, [slotStaffId, draft.scheduledDate, roomSlots, roomSlotKey]);

  const isTimeLocked = isSittingTimeLocked(item.status);
  const isMove = isSittingMove(draft, savedDraft);
  const isSlotSelectable = isSittingSlotSelectable({
    isMove,
    staffId: slotStaffId,
    time: draft.scheduledTime,
    freeTimes: slotTimes,
  });
  const isDirty = isDraftDirty(draft, savedDraft);

  const priceLines = useMemo(
    () =>
      buildSittingPriceLines({
        procedureId: item.procedureId,
        procedureName: item.procedureName,
        procedureBaseCost: extras.procedureBaseCost,
        procedureCalendarColor: extras.procedureCalendarColor,
        totalCost: item.totalCost,
        includedInPackage:
          typeof item.packageItemIndex === "number",
        // The draft's, so + and − show in the chips and total straight away.
        additionalServices: draft.services.map((line) => ({
          name: line.name,
          procedureCatalogId: line.procedureCatalogId,
          quantity: line.quantity,
          amount: line.unitPrice * line.quantity,
        })),
      }),
    [
      item.procedureId,
      item.procedureName,
      item.totalCost,
      item.packageItemIndex,
      extras.procedureBaseCost,
      extras.procedureCalendarColor,
      draft.services,
    ],
  );

  // + and − on the services: only while the sitting is Scheduled, and only for
  // someone who may update it. The server refuses the same.
  const servicesEditable = canUpdate && canEditSittingServices(item.status);
  const servicesChanged =
    JSON.stringify(draft.services) !== JSON.stringify(savedDraft.services);
  const [isServicePickerOpen, setServicePickerOpen] = useState(false);
  const [servicePickerOptions, setServicePickerOptions] = useState<
    ServicePickerOption[]
  >([]);
  // The Services list, read when the drawer first opens rather than with
  // every booking popup.
  useEffect(() => {
    if (!isServicePickerOpen || servicePickerOptions.length > 0) return;
    let cancelled = false;
    const branchId = item.branchId || undefined;
    void Promise.allSettled([
      consultationServicesService.listServices({
        status: "Active",
        pageSize: 200,
        branchId,
      }),
      procedureCatalogService.listProcedures({ branchId }, { pageSize: 200 }),
    ]).then(([consultResult, procedureResult]) => {
      if (cancelled) return;
      setServicePickerOptions(
        buildServicePickerOptions({
          consultationServices:
            consultResult.status === "fulfilled"
              ? consultResult.value.data.map((service) => ({
                  ...service,
                  price: Number(service.price ?? 0),
                }))
              : [],
          procedures:
            procedureResult.status === "fulfilled"
              ? (procedureResult.value.data ?? []).filter(
                  (procedure) => procedure.isActive,
                )
              : [],
          branchId: item.branchId ?? null,
        }),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [isServicePickerOpen, servicePickerOptions.length, item.branchId]);

  const phone = getProcedurePatientPhone(item);
  const messageHref = buildScheduleContactActionHref("message", phone);
  const callHref = buildScheduleContactActionHref("call", phone);

  const set = useCallback(
    <TKey extends keyof ProcedureBookingDraft>(
      key: TKey,
      value: ProcedureBookingDraft[TKey],
    ) => {
      setSaveError(null);
      setDraft((current) => ({ ...current, [key]: value }));
    },
    [],
  );

  const handleSave = async () => {
    if (saving || !isDirty || !isSlotSelectable) return;
    setSaving(true);
    setSaveError(null);
    try {
      await procedureWorkflowService.updateScheduledCase(item.id, {
        patientId: item.patientId,
        procedureId: item.procedureId,
        branchId: item.branchId,
        doctorId: draft.doctorId || item.doctorId,
        scheduledDate: draft.scheduledDate,
        scheduledTime: draft.scheduledTime,
        status: draft.status,
        consentStatus: draft.consentStatus,
        anesthesiaType:
          draft.anesthesiaType as ProcedureBookingDraft["anesthesiaType"],
        specialInstructions: draft.specialInstructions,
        plannedEquipment: draft.plannedEquipment,
        // No room: sittings are booked against people now, so saving clears
        // an old sitting's room.
        // Sent only when + or − changed them: the API refuses a change of
        // services once the sitting has left Scheduled.
        ...(servicesChanged
          ? { additionalServices: toSittingServiceInput(draft.services) }
          : {}),
      } as Parameters<typeof procedureWorkflowService.updateScheduledCase>[1]);
      toast.success("Booking updated");
      onSaved();
    } catch (error) {
      // The server has the last word on the slot — taken, past, or a room from
      // another branch — so its reason is shown here as well as in the toast.
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Failed to update the booking";
      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* The booking wizard's header band, so a sitting opened from the grid
          looks like the wizard that booked it — and like the OPD appointment
          popup, which is the same object on the other calendar. Inset and
          rounded like every other modal's band, not edge to edge. */}
      <div className="m-5 mb-0 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl bg-[linear-gradient(135deg,var(--procedure),var(--consult))] px-6 py-4 text-white">
        <div className="min-w-0">
          <DialogTitle
            className="truncate text-lg tracking-tight"
            style={{ fontWeight: 600 }}
          >
            {item.patientName}
            <span className="ml-2 text-sm font-light text-white/75">
              {item.patientNumber}
            </span>
          </DialogTitle>
          <p className="truncate text-xs font-light text-white/85">
            {item.procedureName} • {item.doctorName.replace("Dr. ", "")}
            {item.scheduledTime
              ? ` • ${formatTime12(item.scheduledTime.slice(0, 5))}`
              : ""}
          </p>
          <DialogDescription className="sr-only">
            {item.procedureName} for {item.patientName}
          </DialogDescription>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {/* No status chip here. It repeated the editable Status row two
              lines below, in a pill that looks pressable and is not — so the
              one place the status can be set was the one reading as
              decoration. The appointment popup on the OPD calendar drops it
              for the same reason. */}
          {canOpenConsultationRecord ? (
            <Button
              variant="ghost"
              size="sm"
              className={`gap-1 px-2 text-xs ${HEADER_BAND_ACTION}`}
              title={
                emrConsultationId
                  ? "Open medical record"
                  : "This patient has no consultation to open"
              }
              aria-label={`Open medical record for ${item.patientName}`}
              disabled={!emrConsultationId}
              onClick={() =>
                emrConsultationId &&
                navigateTo(buildConsultationEmrHref(emrConsultationId))
              }
            >
              <FileText className="h-3.5 w-3.5" />
              EMR
            </Button>
          ) : null}
          {onOpenRecord ? (
            <Button
              variant="ghost"
              size="sm"
              className={`gap-1 px-2 text-xs ${HEADER_BAND_ACTION}`}
              title="Write up this sitting"
              onClick={onOpenRecord}
            >
              <FileText className="h-3.5 w-3.5" />
              Record
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className={`h-7 w-7 ${HEADER_BAND_ACTION}`}
            title="Patient details"
            aria-label={`Open patient record for ${item.patientName}`}
            disabled={!item.patientId}
            onClick={() => openPatientDetail(item.patientId, item.patientName)}
          >
            <User className="h-3.5 w-3.5" />
          </Button>
          {/* Was "Open in calendar", which navigated to the calendar this
              dialog is already open on top of. The OPD popup puts "book another
              for this patient" here and that is the action the desk actually
              reaches for next, so the two now offer the same one. */}
          {onBookAnother && !viewOnly ? (
            <Button
              variant="ghost"
              size="icon"
              className={`h-7 w-7 ${HEADER_BAND_ACTION}`}
              title="Book another for this patient"
              aria-label={`Book another appointment for ${item.patientName}`}
              disabled={!item.patientId || !onBookAnother}
              onClick={() => onBookAnother?.(item)}
            >
              <CalendarPlus className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {/* The dialog's built-in close is turned off for this one, so the
              band carries its own rather than leaving a dark mark on the
              gradient. */}
          <Button
            variant="ghost"
            size="icon"
            className={`ml-1 size-8 rounded-full border border-white/40 bg-white/15 hover:bg-white/25 ${HEADER_BAND_ACTION}`}
            title="Close"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Laid out as the appointment popup's form: label left in one column,
          control right at one height, two columns once there is room. */}
      <div className="grid min-h-0 flex-1 gap-x-8 overflow-y-auto content-start gap-y-3 px-6 py-4 lg:grid-cols-2">
        <Row label="Patient" wide>
          <div className="rounded-md border border-gray-200 px-3 py-2 dark:border-zinc-800">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {item.patientName}
              </span>
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                {item.patientNumber}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {phone ? (
                <>
                  <a
                    href={callHref ?? undefined}
                    className="flex items-center gap-1 text-gray-600 hover:text-[var(--brand-primary)] dark:text-zinc-300"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    {phone}
                  </a>
                  {messageHref ? (
                    <a
                      href={messageHref}
                      className="flex items-center gap-1 text-gray-600 hover:text-[var(--brand-primary)] dark:text-zinc-300"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Message
                    </a>
                  ) : null}
                </>
              ) : (
                <span className="text-gray-500 dark:text-zinc-500">
                  No phone on file
                </span>
              )}
              <button
                type="button"
                disabled={!item.patientId}
                onClick={() =>
                  openPatientDetail(item.patientId, item.patientName)
                }
                className="text-xs text-[var(--brand-primary)] hover:underline disabled:opacity-50"
              >
                Patient Summary
              </button>
            </div>
          </div>
        </Row>

        <Row label="Date & Time">
          {/* The appointment popup's row: date, a searchable list of the
              room's free start times, and the end derived from the
              procedure's length — wrapping rather than crushing the date on
              a narrow screen. */}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              min={getTodayIsoDate()}
              value={draft.scheduledDate}
              onChange={(event) => set("scheduledDate", event.target.value)}
              disabled={isTimeLocked || viewOnly}
              aria-label="Procedure date"
              className={`${FIELD_CONTROL} min-w-[7.5rem] flex-1 [&::-webkit-calendar-picker-indicator]:ml-auto`}
            />
            <SlotTimeSelect
              value={draft.scheduledTime}
              slots={slotTimes ?? []}
              onValueChange={(value) => set("scheduledTime", value)}
              disabled={isTimeLocked || viewOnly}
              ariaLabel="Procedure start time"
              className={`${FIELD_CONTROL} ${SLOT_TIME_FIELD}`}
            />
            {/* Derived from the procedure's own duration rather than typed:
                the end of a sitting is decided by what is being done. */}
            <SlotEndTime
              endTime={endTime}
              durationMinutes={durationMinutes}
              labelClassName={FIELD_LABEL}
              className={`${FIELD_STATIC} ${SLOT_TIME_FIELD}`}
            />
            {!isSlotSelectable ? (
              <p className="w-full text-xs text-amber-600 dark:text-amber-400">
                {describeSlotProblem(slotTimes)}
              </p>
            ) : null}
          </div>
        </Row>

        <Row label="Status">
          <Select
            value={draft.status}
            disabled={viewOnly}
            onValueChange={(value) =>
              set("status", value as ProcedureScheduledCase["status"])
            }
          >
            <SelectTrigger className={`${FIELD_CONTROL} w-full`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROCEDURE_STATUS_SEQUENCE.map((status) => (
                <SelectItem key={status} value={status}>
                  {status}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>

        {/* Who saw the patient: the doctor of the consultation booked with
            this sitting. The person performing it is the Therapist below. */}
        <Row label="Practitioner">
          <p className={`${FIELD_STATIC} text-sm text-gray-900 dark:text-white`}>
            {practitionerName ? (
              <>
                {practitionerName}
                <span className="ml-1.5 text-xs text-gray-500 dark:text-zinc-400">
                  · consultation
                </span>
              </>
            ) : (
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                No consultation booked with this sitting
              </span>
            )}
          </p>
        </Row>

        <Row label="Therapist">
          <Select
            value={draft.doctorId}
            disabled={viewOnly}
            onValueChange={(value) => set("doctorId", value)}
          >
            <SelectTrigger className={`${FIELD_CONTROL} w-full`}>
              <SelectValue placeholder="Select therapist" />
            </SelectTrigger>
            <SelectContent>
              {/* The one already on the sitting is always offered, so the
                  field never shows blank while the lists load. */}
              {draft.doctorId && !performerKnown ? (
                <SelectItem value={draft.doctorId}>
                  {item.doctorName || "Current performer"}
                </SelectItem>
              ) : null}
              {performerOptions.therapists.length > 0 ? (
                <SelectGroup>
                  <SelectLabel>Therapists</SelectLabel>
                  {performerOptions.therapists.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.fullName}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
              {performerOptions.doctors.length > 0 ? (
                <SelectGroup>
                  <SelectLabel>Doctors</SelectLabel>
                  {performerOptions.doctors.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.fullName}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
            </SelectContent>
          </Select>
        </Row>

        {/* The appointment popup's procedure chips: the procedure at its
            catalogue price, each extra billed on the sitting, and a total. */}
        <Row label="Procedure" wide>
          <div className="flex flex-wrap gap-1.5">
            {priceLines.lines.map((line, position) => (
              <span
                key={line.key}
                className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                style={serviceChipStyle(line.color)}
              >
                <span className="sr-only">{line.kind}:</span>
                {line.name}
                {line.quantity > 1 ? ` ×${line.quantity}` : ""}
                <span className="opacity-70">{formatRupees(line.amount)}</span>
                {/* The procedure itself is the sitting and stays; its extras
                    come off with − while it is Scheduled. */}
                {servicesEditable && line.key !== "procedure" ? (
                  <button
                    type="button"
                    aria-label={`Remove ${line.name}`}
                    title={`Remove ${line.name}`}
                    className="rounded-sm opacity-70 transition-opacity hover:opacity-100"
                    onClick={() =>
                      set(
                        "services",
                        removeSittingService(draft.services, position - 1),
                      )
                    }
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                ) : null}
              </span>
            ))}
            {servicesEditable ? (
              <button
                type="button"
                aria-label="Add service"
                title="Add service"
                onClick={() => setServicePickerOpen(true)}
                className="flex h-6 w-6 items-center justify-center self-center rounded-md border border-dashed border-gray-300 text-gray-600 transition-colors hover:border-gray-400 hover:text-gray-900 dark:border-zinc-700 dark:text-zinc-300"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {item.procedureCategory ? (
              <span className="flex items-center rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-600 dark:bg-zinc-900 dark:text-zinc-300">
                {item.procedureCategory}
              </span>
            ) : null}
            <span className="flex items-center px-1 text-xs text-gray-600 dark:text-zinc-400">
              Total {formatRupees(priceLines.total)}
            </span>
            {/* The package this sitting comes from, and what is still owed
                on it — the balance is collected from the ₹ button. */}
            {item.packageBilling ? (
              <span
                className={`flex items-center rounded-md border px-2 py-1 text-xs ${
                  item.packageBilling.amountDue > 0
                    ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                    : "border-gray-200 text-gray-600 dark:border-zinc-700 dark:text-zinc-300"
                }`}
              >
                {item.packageBilling.packageName} · sitting{" "}
                {typeof item.packageItemIndex === "number"
                  ? item.packageItemIndex
                  : item.packageBilling.sittingsCompleted}{" "}
                of {item.packageBilling.sittingsPurchased} · package{" "}
                {formatRupees(item.packageBilling.total)} ·{" "}
                {item.packageBilling.amountDue > 0
                  ? `${formatRupees(item.packageBilling.amountDue)} balance due`
                  : "paid"}
              </span>
            ) : null}

          </div>
        </Row>

        {consultantId ? (
          <Row label="Consultant">
            <span className={FIELD_STATIC}>
              {item.consultantName ?? "Aesthetic Consultant"}
            </span>
          </Row>
        ) : null}

        {/* What has to be settled before the sitting can start. */}
        <Row label="Consent">
          <Select
            value={draft.consentStatus}
            disabled={viewOnly}
            onValueChange={(value) => set("consentStatus", value)}
          >
            <SelectTrigger className={`${FIELD_CONTROL} w-full`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CONSENT_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>

        <Row label="Anaesthesia">
          <Select
            value={draft.anesthesiaType}
            disabled={viewOnly}
            onValueChange={(value) => set("anesthesiaType", value)}
          >
            <SelectTrigger className={`${FIELD_CONTROL} w-full`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ANAESTHESIA_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>

        {/* Things attached to the booking, added and removed in place rather
            than on another screen. */}
        <Row label="Equipment" wide>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {draft.plannedEquipment.length === 0 ? (
                <span className="text-xs text-gray-400 dark:text-zinc-500">
                  None planned
                </span>
              ) : (
                draft.plannedEquipment.map((line, index) => (
                  <span
                    key={`${line.equipmentId ?? line.label}-${index}`}
                    className="flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs text-gray-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {line.label}
                    {line.quantity > 1 ? ` ×${line.quantity}` : ""}
                    {viewOnly ? null : (
                    <button
                      type="button"
                      aria-label={`Remove ${line.label}`}
                      onClick={() =>
                        set(
                          "plannedEquipment",
                          draft.plannedEquipment.filter(
                            (_, position) => position !== index,
                          ),
                        )
                      }
                      className="opacity-60 hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                    )}
                  </span>
                ))
              )}
            </div>
            <Select
              value=""
              disabled={viewOnly}
              onValueChange={(value) => {
                const chosen = equipment.find((entry) => entry.id === value);
                if (!chosen) return;
                // Adding the same item twice is a slip, not a request for two
                // of them: quantity is what says "two", and the chip shows it.
                const existing = draft.plannedEquipment.findIndex(
                  (line) => line.equipmentId === chosen.id,
                );
                set(
                  "plannedEquipment",
                  existing >= 0
                    ? draft.plannedEquipment.map((line, position) =>
                        position === existing
                          ? { ...line, quantity: line.quantity + 1 }
                          : line,
                      )
                    : [
                        ...draft.plannedEquipment,
                        {
                          equipmentId: chosen.id,
                          label: chosen.name,
                          quantity: 1,
                        },
                      ],
                );
              }}
            >
              <SelectTrigger className="h-8 w-fit min-w-[10rem] text-xs">
                <SelectValue placeholder="Add equipment" />
              </SelectTrigger>
              <SelectContent>
                {equipment.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Row>

        {onOpenRecord ? (
          <Row label="Record">
            <button
              type="button"
              onClick={onOpenRecord}
              className={`${FIELD_STATIC} gap-1.5 text-sm text-[var(--brand-primary)] hover:underline`}
            >
              <Pencil className="h-3.5 w-3.5" /> Open procedure record
            </button>
          </Row>
        ) : null}

        <Row label="Instructions" wide>
          <Textarea
            value={draft.specialInstructions}
            onChange={(event) => set("specialInstructions", event.target.value)}
            disabled={viewOnly}
            placeholder="Anything theatre should know"
            className="min-h-[72px] text-sm"
          />
        </Row>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-gray-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-black">
        {viewOnly ? (
          <span />
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={onOpenFullDetail}
          >
            <Pencil className="h-3.5 w-3.5" /> Full edit
          </Button>
        )}
        <div className="flex min-w-0 items-center gap-2">
          {/* The server's reason when it refuses the save — a taken or past
              slot, or a room from another branch. */}
          {saveError ? (
            <p
              role="alert"
              className="min-w-0 truncate text-xs text-red-600 dark:text-red-400"
              title={saveError}
            >
              {saveError}
            </p>
          ) : null}
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          {/* Off until something changes, as on the appointment popup. */}
          {canUpdate ? (
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || !isDirty || !isSlotSelectable}
            >
              {saving ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : null}
              Save
            </Button>
          ) : null}
        </div>
      </div>

      {/* The same Services drawer the booking wizard adds from. Creating a
          new service is left to the booking and the master (allowedKinds
          empty); this only picks from what exists. */}
      <ServicePickerSheet
        open={isServicePickerOpen}
        onOpenChange={setServicePickerOpen}
        services={servicePickerOptions}
        packages={[]}
        isAdding={false}
        allowedKinds={[]}
        onCreated={() => undefined}
        onSelect={(value) => {
          const [kind, id] = value.split(":");
          const option = servicePickerOptions.find(
            (entry) => entry.kind === kind && entry.id === id,
          );
          if (!option) return;
          set("services", addSittingService(draft.services, option));
          setServicePickerOpen(false);
        }}
      />
    </>
  );
}
