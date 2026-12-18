"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  ArrowLeft,
  Loader2,
  Pill,
  Receipt,
  Video,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { z } from "zod";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  getAppointmentProgress,
  portalAppointmentStatusLabel,
} from "@/components/tenant/features/patient-portal/patient-appointment-progress.helpers";
import { getAppointmentStatusMeta } from "@/components/tenant/features/schedule/appointment-status.helpers";
import {
  formatLocalDateOnly,
  portalSlotClass,
} from "@/components/tenant/features/patient-portal/patient-book.helpers";
import {
  buildPatientPortalRefundSummary,
  getPatientPortalInvoiceTone,
} from "@/components/tenant/features/patient-portal/patient-portal-invoice.helpers";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import {
  PORTAL_CALENDAR_CLASSNAMES,
  PortalDesktopShell,
  PortalSlotNote,
  portalViewHref,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import {
  cancelPatientAppointment,
  getPatientAppointmentRescheduleAvailability,
  reschedulePatientAppointment,
  type PatientBookingAvailabilitySlot,
} from "@/services/patient-portal.service";
import { displayRef, joinRefs } from "@/lib/display-ref";
import { toHumanReadableEmrText } from "@/lib/emr-note-display";

const rescheduleFormSchema = z.object({
  appointmentDate: z.string().trim().min(1, "Date is required"),
  startTime: z.string().trim().min(1, "Please select an available slot"),
});

type RescheduleFormValues = z.infer<typeof rescheduleFormSchema>;

function toDisplayTime(value: string): string {
  const [hourRaw, minuteRaw] = value.split(":");
  const hour = Number.parseInt(hourRaw ?? "0", 10);
  const minute = Number.parseInt(minuteRaw ?? "0", 10);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return value;
  }

  const period = hour >= 12 ? "PM" : "AM";
  const normalized = ((hour + 11) % 12) + 1;
  return `${String(normalized).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
}

function toDateFromIso(value: string): Date | undefined {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function formatRescheduleDateLabel(value: string): string {
  const date = toDateFromIso(value);
  if (!date) {
    return "Select date";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function mapRescheduleServerError(
  message: string,
  setError: ReturnType<typeof useForm<RescheduleFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();

  if (lowered.includes("slot") || lowered.includes("time")) {
    setError("startTime", { type: "server", message });
    return true;
  }
  if (lowered.includes("date")) {
    setError("appointmentDate", { type: "server", message });
    return true;
  }

  return false;
}

function isDisabledRescheduleDay(date: Date): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (date < today) {
    return true;
  }

  return date.getDay() === 0;
}

export function PatientAppointmentDetailPage() {
  const { id } = useParams();
  const appointmentId = Array.isArray(id) ? id[0] : id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { portalData, refresh } = usePatientPortalData();
  const { appointments, invoices, prescriptions } = portalData;
  const apt = appointments.find((item) => item.id === appointmentId);
  const [isRescheduleOpen, setIsRescheduleOpen] = useState(false);
  const [slots, setSlots] = useState<PatientBookingAvailabilitySlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [availabilityMessage, setAvailabilityMessage] = useState<string | null>(
    null,
  );
  const [availabilityRefreshNonce, setAvailabilityRefreshNonce] = useState(0);
  const meetingJoinUrl = apt?.meeting?.joinUrl?.trim() || null;

  const {
    control,
    handleSubmit,
    reset,
    watch,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<RescheduleFormValues>({
    resolver: zodResolver(rescheduleFormSchema),
    defaultValues: {
      appointmentDate: apt?.date ?? "",
      startTime: apt?.time ?? "",
    },
  });

  const selectedRescheduleDate = watch("appointmentDate");

  useEffect(() => {
    if (!apt || !isRescheduleOpen) {
      return;
    }

    setAvailabilityMessage(null);
    setSlots([]);
    setAvailabilityRefreshNonce(0);
    reset({
      appointmentDate: apt.date,
      startTime: apt.time,
    });
  }, [apt, isRescheduleOpen, reset]);

  useEffect(() => {
    if (!apt || !isRescheduleOpen || !selectedRescheduleDate) {
      if (!isRescheduleOpen) {
        setSlots([]);
        setAvailabilityMessage(null);
      }
      return;
    }

    let active = true;

    const run = async () => {
      setLoadingSlots(true);
      setAvailabilityMessage(null);

      try {
        const response = await getPatientAppointmentRescheduleAvailability(
          apt.id,
          { appointmentDate: selectedRescheduleDate },
        );
        if (!active) {
          return;
        }

        // Booked slots stay on screen (in red) so the patient sees the day.
        const availableSlots = response.slots.filter(
          (slot) => slot.isAvailable,
        );
        setSlots(response.slots);

        const currentSlot = getValues("startTime");
        if (
          currentSlot &&
          !availableSlots.some((slot) => slot.startTime === currentSlot)
        ) {
          setValue("startTime", "", { shouldValidate: false });
        }
      } catch (error) {
        if (!active) {
          return;
        }

        setSlots([]);
        setAvailabilityMessage(
          error instanceof Error
            ? error.message
            : "Unable to load available slots right now.",
        );
      } finally {
        if (active) {
          setLoadingSlots(false);
        }
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, [
    apt,
    availabilityRefreshNonce,
    getValues,
    isRescheduleOpen,
    selectedRescheduleDate,
    setValue,
  ]);

  const invoice = apt?.invoiceId
    ? invoices.find((item) => item.id === apt.invoiceId)
    : null;
  const prescription = apt?.prescriptionId
    ? prescriptions.find((item) => item.id === apt.prescriptionId)
    : null;
  const dateObj = apt ? new Date(apt.date) : null;
  const invoiceTone = invoice
    ? getPatientPortalInvoiceTone(invoice.status)
    : null;
  const refundSummary = invoice
    ? buildPatientPortalRefundSummary({
        currency: invoice.currency,
        refundStatus: invoice.refundStatus,
        refundAmount: invoice.refundAmount,
        refundProcessedDate: invoice.refundProcessedDate,
        refundRequestedDate: invoice.refundRequestedDate,
        status: invoice.status,
      })
    : null;
  const appointmentProgress = apt
    ? getAppointmentProgress({
        appointmentStatus: apt.status,
        clinicStatus: apt.clinicStatus,
        invoiceStatus: invoice?.status ?? null,
      })
    : getAppointmentProgress({ appointmentStatus: "" });
  const tlIndex = appointmentProgress.currentIndex;

  const freeSlotCount = slots.filter((slot) => slot.isAvailable).length;
  const morningSlots = useMemo(
    () =>
      slots.filter((slot) => {
        const hour = Number.parseInt(slot.startTime.split(":")[0] ?? "0", 10);
        return Number.isFinite(hour) && hour < 12;
      }),
    [slots],
  );
  const afternoonSlots = useMemo(
    () =>
      slots.filter((slot) => {
        const hour = Number.parseInt(slot.startTime.split(":")[0] ?? "0", 10);
        return Number.isFinite(hour) && hour >= 12;
      }),
    [slots],
  );

  const onSubmit = handleSubmit(async (values) => {
    if (!apt) {
      return;
    }

    try {
      await reschedulePatientAppointment(apt.id, values);
      await refresh();
      setIsRescheduleOpen(false);
      toast.success("Appointment rescheduled successfully.");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to reschedule appointment right now.";
      mapRescheduleServerError(message, setError);
      if (message.toLowerCase().includes("already full")) {
        setValue("startTime", "", { shouldValidate: true });
        setAvailabilityRefreshNonce((current) => current + 1);
      }
      toast.error(message);
    }
  });

  const handleCancelAppointment = async () => {
    if (!apt || isCancelling) {
      return;
    }

    try {
      setIsCancelling(true);
      await cancelPatientAppointment(apt.id);
      await refresh();
      toast.success("Appointment cancelled successfully.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to cancel appointment right now.",
      );
    } finally {
      setIsCancelling(false);
    }
  };

  const handleJoinCall = () => {
    if (!meetingJoinUrl) {
      toast.error(
        "Meeting link is not available yet. Please contact the clinic.",
      );
      return;
    }
    window.open(meetingJoinUrl, "_blank", "noopener,noreferrer");
  };

  if (!apt || !dateObj) {
    return (
      <PortalDesktopShell eyebrow="Appointment" desktopOnly={false}>
        <div className="rounded-[14px] border border-gray-200 bg-white py-16 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <AlertCircle className="mx-auto mb-3 h-12 w-12 text-gray-300" />
          <p className="text-gray-500">
            This appointment is not in your record any more.
          </p>
        </div>
      </PortalDesktopShell>
    );
  }

  // The status as the OPD board names it (Scheduled, Waiting, ...).
  const statusLabel = portalAppointmentStatusLabel(apt);
  const statusChipClass =
    apt.status === "Upcoming"
      ? "border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 text-[var(--brand-primary)]"
      : apt.status === "Cancelled"
        ? "border-red-200 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-900/20"
        : "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-900/20";
  const visitFacts = [
    {
      label: "Date",
      value: dateObj.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
    },
    { label: "Time", value: toDisplayTime(apt.time) },
    { label: "Clinic", value: apt.clinicName || "—" },
    { label: "Consultation", value: `${apt.type} · ${apt.appointmentType}` },
  ];
  const pillButton =
    "inline-flex items-center gap-1 rounded-[20px] border border-gray-200 bg-white px-2.5 py-1 text-[0.6875rem] text-gray-600 transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300";
  const primaryPill =
    "inline-flex items-center gap-1 rounded-[20px] border border-[var(--brand-primary)] bg-[var(--brand-primary)] px-2.5 py-1 text-[0.6875rem] text-white transition-colors hover:bg-[var(--brand-primary-hover)]";
  const label =
    "text-[0.625rem] uppercase tracking-[1.2px] text-gray-400 dark:text-zinc-500";
  const linkRow =
    "grid w-full grid-cols-[32px_1fr_auto_14px] items-center gap-3 border-t border-gray-100 px-[18px] py-2.5 text-left transition-colors hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-800/40";

  /*
   * One compact card, in the register style of Home: the doctor, status and
   * actions on one row, the four facts in a strip, notes and progress, then
   * the visit's invoice and prescription as rows that open them.
   */
  return (
    <PortalDesktopShell
      eyebrow={`Appointment · ${statusLabel}`}
      desktopOnly={false}
    >
      <button
        type="button"
        className="mb-3 inline-flex items-center gap-1.5 text-[0.75rem] text-gray-500 transition-colors hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white"
        style={{ fontWeight: 500 }}
        onClick={() =>
          router.push(
            portalViewHref("consultation", searchParams.get("tenantSlug")),
          )
        }
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to consultations
      </button>

      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
      >
        {/* Doctor, status and actions */}
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
          <div className="relative shrink-0">
            <Avatar className="h-10 w-10">
              <AvatarFallback
                className="bg-[#e0a938] text-[0.8125rem] text-[#1a4a5c]"
                style={{ fontWeight: 700 }}
              >
                {apt.doctorAvatar}
              </AvatarFallback>
            </Avatar>
            {apt.type === "Video" && (
              <div className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-violet-500 ring-2 ring-white">
                <Video className="h-2.5 w-2.5 text-white" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className="text-[0.9375rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {apt.doctorName}
              </h1>
              <Badge
                variant="outline"
                className={`rounded-[20px] px-2 py-0 text-[0.65625rem] ${
                  apt.clinicStatus
                    ? getAppointmentStatusMeta(statusLabel).badge
                    : statusChipClass
                }`}
              >
                {apt.status === "Upcoming" && (
                  <CalendarDays className="mr-1 h-3 w-3" />
                )}
                {apt.status === "Completed" && (
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                )}
                {apt.status === "Cancelled" && (
                  <XCircle className="mr-1 h-3 w-3" />
                )}
                {statusLabel}
              </Badge>
            </div>
            <p className="mt-0.5 truncate text-[0.71875rem] text-gray-500 dark:text-zinc-400">
              {[apt.department, apt.clinicName].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {apt.status === "Upcoming" && (
              <>
                {apt.type === "Video" && (
                  <button className={primaryPill} onClick={handleJoinCall}>
                    <Video className="h-3 w-3" /> Join call
                  </button>
                )}
                {apt.canReschedule && (
                  <button
                    className={pillButton}
                    onClick={() => setIsRescheduleOpen(true)}
                  >
                    <CalendarClock className="h-3 w-3" /> Reschedule
                  </button>
                )}
                <button
                  className={pillButton}
                  onClick={() => void handleCancelAppointment()}
                  disabled={isCancelling}
                >
                  {isCancelling ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {isCancelling ? "Cancelling..." : "Cancel"}
                </button>
              </>
            )}
            {apt.status === "Completed" && (
              <button
                className={primaryPill}
                onClick={() => router.push(patientPortalRoutes.book)}
              >
                <CalendarDays className="h-3 w-3" /> Book again
              </button>
            )}
          </div>
        </div>

        {/* Facts strip */}
        <div className="grid grid-cols-2 gap-px bg-gray-100 sm:grid-cols-4 dark:bg-zinc-800">
          {visitFacts.map((fact) => (
            <div
              key={fact.label}
              className="bg-[#fafbfc] px-[18px] py-2.5 dark:bg-zinc-900"
            >
              <p className={label} style={{ fontWeight: 600 }}>
                {fact.label}
              </p>
              <p
                className="mt-0.5 truncate text-[0.8125rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {fact.value}
              </p>
            </div>
          ))}
        </div>

        {/* Notes and progress */}
        {(apt.notes || apt.status !== "Cancelled") && (
          <div className="grid gap-4 border-t border-gray-100 px-[18px] py-3.5 md:grid-cols-[1fr_1.4fr] dark:border-zinc-800">
            <div className="min-w-0">
              <p className={label} style={{ fontWeight: 600 }}>
                Notes
              </p>
              {/* A follow-up booked from a consultation carries that visit's
                  notes, stored with [START_CONSULTATION_*] markers; read them
                  as labelled lines (Symptoms:, Examination:, ...) (A215). */}
              <p className="mt-1 whitespace-pre-line text-[0.8125rem] text-gray-600 dark:text-zinc-400">
                {toHumanReadableEmrText(apt.notes) || "—"}
              </p>
            </div>
            {apt.status !== "Cancelled" && (
              <div className="min-w-0">
                <p className={label} style={{ fontWeight: 600 }}>
                  Progress
                </p>
                <div className="mt-2 flex items-start">
                  {appointmentProgress.steps.map((step, i) => {
                    const done = i <= tlIndex;
                    const isCurrent = i === tlIndex;
                    const last = i === appointmentProgress.steps.length - 1;
                    return (
                      <div
                        key={step.key}
                        className={`flex items-start ${last ? "" : "flex-1"}`}
                      >
                        <div className="flex w-14 flex-col items-center">
                          <div
                            className={`flex h-5 w-5 items-center justify-center rounded-full ${
                              done
                                ? isCurrent
                                  ? "bg-[var(--brand-primary)] ring-[3px] ring-[var(--brand-primary)]/20"
                                  : "bg-[var(--brand-primary)]"
                                : "bg-gray-100 dark:bg-zinc-800"
                            }`}
                          >
                            {done ? (
                              <CheckCircle2 className="h-3 w-3 text-white" />
                            ) : (
                              <span className="h-1.5 w-1.5 rounded-full bg-gray-300 dark:bg-zinc-600" />
                            )}
                          </div>
                          <span
                            className={`mt-1 text-center text-[0.625rem] ${done ? "text-[var(--brand-primary)]" : "text-gray-400"}`}
                            style={{ fontWeight: done ? 600 : 400 }}
                          >
                            {step.label}
                          </span>
                        </div>
                        {!last && (
                          <div
                            className={`mt-2.5 h-0.5 flex-1 ${i < tlIndex ? "bg-[var(--brand-primary)]" : "bg-gray-200 dark:bg-zinc-700"}`}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* The visit's records */}
        {invoice ? (
          <button
            type="button"
            className={linkRow}
            onClick={() =>
              router.push(`${patientPortalRoutes.invoices}/${invoice.id}`)
            }
          >
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-[9px] ${invoiceTone?.iconBg ?? "bg-emerald-50 dark:bg-emerald-900/20"}`}
            >
              <Receipt
                className={`h-3.5 w-3.5 ${invoiceTone?.iconText ?? "text-emerald-600 dark:text-emerald-400"}`}
              />
            </span>
            <span className="min-w-0">
              <span
                className="block truncate text-[0.8125rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                Invoice · {invoice.invoiceNo}
              </span>
              {refundSummary ? (
                <span className="block truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  {refundSummary}
                </span>
              ) : null}
            </span>
            <span className="flex items-center gap-2">
              <span
                className={`text-[0.875rem] tabular-nums ${invoiceTone?.amount ?? "text-amber-600"}`}
                style={{ fontWeight: 700 }}
              >
                {formatCurrencyAmount(invoice.total, invoice.currency)}
              </span>
              <Badge
                variant="outline"
                className={`rounded-[20px] px-2 py-0 text-[0.625rem] ${invoiceTone?.badge ?? "border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-800 dark:bg-amber-900/20"}`}
              >
                {invoice.status}
              </Badge>
            </span>
            <ExternalLink className="h-3.5 w-3.5 text-gray-300" />
          </button>
        ) : null}

        {prescription ? (
          <button
            type="button"
            className={linkRow}
            onClick={() => router.push(patientPortalRoutes.prescriptions)}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-violet-50 dark:bg-violet-900/20">
              <Pill className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            </span>
            <span className="min-w-0">
              <span
                className="block truncate text-[0.8125rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {joinRefs(["Prescription", displayRef(prescription.diagnosis, prescription.id)])}
              </span>
              <span className="block truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                {prescription.medicines.length > 0
                  ? prescription.medicines.map((m) => m.name).join(", ")
                  : "No medicines"}
              </span>
            </span>
            <span />
            <ExternalLink className="h-3.5 w-3.5 text-gray-300" />
          </button>
        ) : null}

        {!invoice && !prescription ? (
          <p className="border-t border-gray-100 px-[18px] py-3 text-[0.75rem] text-gray-400 dark:border-zinc-800">
            The invoice and prescription for this visit will appear here.
          </p>
        ) : null}
      </motion.section>

      <Dialog open={isRescheduleOpen} onOpenChange={setIsRescheduleOpen}>
        <DialogContent className="flex max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] flex-col overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="m-4 mb-0 shrink-0">
            <DialogTitle>Reschedule appointment</DialogTitle>
            <DialogDescription className="text-xs">
              Pick a new date and slot. Doctor, clinic and consultation type
              stay the same.
            </DialogDescription>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/40 bg-white/15 px-3 py-2 text-[0.75rem] text-white">
              <span style={{ fontWeight: 600 }}>{apt.doctorName}</span>
              <span className="text-white/50">•</span>
              <span>{apt.department}</span>
              <span className="text-white/50">•</span>
              <span>{apt.clinicName}</span>
              <span className="ml-auto text-white/85">
                Currently{" "}
                <span style={{ fontWeight: 600 }}>
                  {dateObj.toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                  , {toDisplayTime(apt.time)}
                </span>
              </span>
            </div>
          </DialogHeader>

          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              <div className="grid gap-5 md:grid-cols-[auto_1fr]">
                <Controller
                  control={control}
                  name="appointmentDate"
                  render={({ field }) => (
                    <div>
                      <p
                        className="mb-2 text-[0.625rem] uppercase tracking-wider text-gray-400"
                        style={{ fontWeight: 600 }}
                      >
                        New date <span className="text-red-500">*</span>
                      </p>
                      <div className="rounded-xl border border-gray-200 p-1 dark:border-zinc-800">
                        <Calendar
                          mode="single"
                          selected={toDateFromIso(field.value)}
                          defaultMonth={toDateFromIso(field.value)}
                          onSelect={(value) => {
                            if (!value) {
                              return;
                            }
                            field.onChange(formatLocalDateOnly(value));
                            setValue("startTime", "", {
                              shouldValidate: false,
                            });
                          }}
                          disabled={isDisabledRescheduleDay}
                          classNames={PORTAL_CALENDAR_CLASSNAMES}
                        />
                      </div>
                      {errors.appointmentDate?.message ? (
                        <p className="mt-1 text-xs text-red-500">
                          {errors.appointmentDate.message}
                        </p>
                      ) : null}
                    </div>
                  )}
                />

                <div className="min-w-0">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p
                      className="text-[0.625rem] uppercase tracking-wider text-gray-400"
                      style={{ fontWeight: 600 }}
                    >
                      Slots on{" "}
                      {formatRescheduleDateLabel(selectedRescheduleDate)}
                    </p>
                    <span className="shrink-0 text-[0.6875rem] text-gray-400">
                      {freeSlotCount} available
                    </span>
                  </div>
                  <div className="min-h-[240px] rounded-xl border border-gray-200 bg-[#fafbfc] p-4 dark:border-zinc-800 dark:bg-zinc-800/40">
                    {loadingSlots ? (
                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Loading available slots...
                      </div>
                    ) : null}

                    {!loadingSlots && availabilityMessage ? (
                      <p className="text-xs text-red-500">
                        {availabilityMessage}
                      </p>
                    ) : null}

                    {!loadingSlots &&
                    !availabilityMessage &&
                    freeSlotCount === 0 ? (
                      <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center">
                        <CalendarDays className="mb-2 h-8 w-8 text-gray-300" />
                        <p className="text-[0.8125rem] text-gray-500 dark:text-zinc-400">
                          No free slots on this date.
                        </p>
                        <p className="text-[0.75rem] text-gray-400">
                          Pick another date on the calendar.
                        </p>
                      </div>
                    ) : null}

                    {[
                      { label: "Morning", items: morningSlots },
                      { label: "Afternoon", items: afternoonSlots },
                    ].map((group) =>
                      !loadingSlots && group.items.length > 0 ? (
                        <div key={group.label} className="mb-4 last:mb-0">
                          <p
                            className="mb-2 text-[0.625rem] uppercase tracking-wider text-gray-400"
                            style={{ fontWeight: 600 }}
                          >
                            {group.label}
                          </p>
                          <Controller
                            control={control}
                            name="startTime"
                            render={({ field }) => (
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                                {group.items.map((slot) => (
                                  <button
                                    key={`${slot.scheduleSessionId}-${slot.startTime}`}
                                    type="button"
                                    disabled={!slot.isAvailable}
                                    className={portalSlotClass(
                                      slot,
                                      field.value === slot.startTime,
                                    )}
                                    style={{
                                      fontWeight:
                                        field.value === slot.startTime
                                          ? 600
                                          : 500,
                                    }}
                                    onClick={() =>
                                      field.onChange(slot.startTime)
                                    }
                                  >
                                    {toDisplayTime(slot.startTime)}
                                    <PortalSlotNote slot={slot} />
                                  </button>
                                ))}
                              </div>
                            )}
                          />
                        </div>
                      ) : null,
                    )}

                    {errors.startTime?.message ? (
                      <p className="mt-3 text-xs text-red-500">
                        {errors.startTime.message}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="shrink-0 px-4 py-4 sm:px-6">
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setIsRescheduleOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="rounded-full bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                disabled={isSubmitting || loadingSlots}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Rescheduling...
                  </>
                ) : (
                  <>
                    <CalendarClock className="mr-1.5 h-4 w-4" />
                    Confirm reschedule
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PortalDesktopShell>
  );
}
