"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import {
  AlertCircle,
  CalendarClock,
  ChevronDownIcon,
  Save,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import {
  formatPhoneForInput,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import {
  EMPTY_FAMILY_DECISION,
  FamilyOnNumberPanel,
  familyDecisionError,
  useFamilyOnNumber,
  type FamilyDecision,
} from "@/components/tenant/features/patients/family-on-number";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/components/ui/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { appointmentsService } from "@/services/appointments.service";

import {
  appointmentPaymentMethods,
  appointmentPaymentStates,
  type AppointmentPaymentMethod,
  type AppointmentPaymentState,
  validateAppointmentBillingSelection,
} from "./AppointmentBookingForm.billing.helpers";
import {
  normalizeRemotePatientSearchQuery,
  shouldRequestRemotePatientSearch,
} from "./AppointmentBookingForm.search.helpers";
import {
  filterElapsedScheduleSlots,
  getAppointmentTimeSlotPickerState,
  resolveAvailableAppointmentSlots,
  groupAppointmentSlotsByPeriod,
  getSelectedAvailableSlot,
  normalizeSlotTime,
  type AppointmentTimeSlotPickerState,
} from "./AppointmentBookingForm.slot.helpers";
import {
  formatDateInputValue,
  getAvailableQuickBookSlots,
  mapAppointmentTypeToVisitType,
  quickBookAppointmentTypeOptions,
  quickBookSchema,
  type QuickBookDoctorSchedule,
  type QuickBookSlot,
} from "./ScheduleCalendarQuickBookSidebar.helpers";
import { displayRef } from "@/lib/display-ref";

export interface QuickBookPatient {
  id: string;
  patientNumber?: string;
  name: string;
  email: string;
  phone: string;
}

export interface AppointmentFormInitialValues {
  patientId?: string;
  patientName?: string;
  patientPhone?: string;
  patientEmail?: string;
  appointmentType?: (typeof quickBookAppointmentTypeOptions)[number];
  doctorId?: string;
  date?: string;
  time?: string;
  status?: "Scheduled" | "Waiting" | "Cancelled";
  paymentState?: AppointmentPaymentState;
  paymentMethod?: AppointmentPaymentMethod;
  reason?: string;
  notes?: string;
}

export interface AppointmentFormSubmitPayload {
  patientId?: string;
  /** A new patient on a number the clinic already has: a family member. */
  registerAsFamilyMember?: boolean;
  familyRelation?: string;
  patientName: string;
  patientPhone: string;
  patientEmail: string;
  appointmentType: (typeof quickBookAppointmentTypeOptions)[number];
  visitType: string;
  doctorId: string;
  date: string;
  time: string;
  endTime: string;
  status: "Scheduled" | "Waiting" | "Cancelled";
  paymentState: AppointmentPaymentState;
  paymentMethod?: AppointmentPaymentMethod;
  reason: string;
  notes: string;
}

interface AppointmentBookingFormProps {
  formId?: string;
  branchId?: string;
  currentDate: Date;
  schedules: QuickBookDoctorSchedule[];
  patients: QuickBookPatient[];
  searchPatients?: (query: string) => Promise<QuickBookPatient[]>;
  initialValues?: AppointmentFormInitialValues;
  lockedDoctorId?: string;
  fixedVisitType?: string;
  hideAppointmentType?: boolean;
  showPaymentControls?: boolean;
  submitLabel?: string;
  newPatientLabel?: string;
  layoutMode?: "sidebar" | "page";
  footer?: ReactNode;
  onSubmit: (payload: AppointmentFormSubmitPayload) => void | Promise<void>;
  onNewPatientClick?: () => void;
}

const appointmentStatusOptions = ["Scheduled", "Waiting", "Cancelled"] as const;

const appointmentFormSchema = quickBookSchema
  .extend({
    status: z.enum(appointmentStatusOptions),
    paymentState: z.enum(appointmentPaymentStates),
    paymentMethod: z.enum(appointmentPaymentMethods).optional(),
    reason: z.string().trim().max(200, "Reason must be 200 characters or less"),
  })
  .superRefine((values, ctx) => {
    const error = validateAppointmentBillingSelection({
      paymentState: values.paymentState,
      paymentMethod: values.paymentMethod,
    });

    if (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: error,
        path: ["paymentMethod"],
      });
    }
  });

type AppointmentFormValues = z.infer<typeof appointmentFormSchema>;

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function getDisplayPatientId(patient: Pick<QuickBookPatient, "patientNumber" | "id">): string {
  return displayRef(patient.patientNumber, patient.id) ?? "";
}

function toFormDefaults(
  currentDate: Date,
  initialValues?: AppointmentFormInitialValues,
): AppointmentFormValues {
  return {
    patientName: initialValues?.patientName ?? "",
    patientPhone: formatPhoneForInput(initialValues?.patientPhone ?? ""),
    patientEmail: initialValues?.patientEmail ?? "",
    appointmentType: initialValues?.appointmentType ?? "In-Person Visit",
    doctorId: initialValues?.doctorId ?? "",
    date: initialValues?.date ?? formatDateInputValue(currentDate),
    time: initialValues?.time ?? "",
    status: initialValues?.status ?? "Scheduled",
    paymentState: initialValues?.paymentState ?? "unpaid",
    paymentMethod: initialValues?.paymentMethod,
    reason: initialValues?.reason ?? "",
    notes: initialValues?.notes ?? "",
  };
}

function mapAppointmentFormServerError(
  message: string,
  setError: ReturnType<typeof useForm<AppointmentFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();

  if (lowered.includes("payment method")) {
    setError("paymentMethod", { type: "server", message });
    return true;
  }
  if (lowered.includes("payment")) {
    setError("paymentState", { type: "server", message });
    return true;
  }
  if (lowered.includes("slot") || lowered.includes("time")) {
    setError("time", { type: "server", message });
    return true;
  }
  if (lowered.includes("date")) {
    setError("date", { type: "server", message });
    return true;
  }
  if (lowered.includes("doctor")) {
    setError("doctorId", { type: "server", message });
    return true;
  }
  if (lowered.includes("email")) {
    setError("patientEmail", { type: "server", message });
    return true;
  }
  if (lowered.includes("phone")) {
    setError("patientPhone", { type: "server", message });
    return true;
  }
  if (lowered.includes("reason")) {
    setError("reason", { type: "server", message });
    return true;
  }
  if (lowered.includes("patient") || lowered.includes("name")) {
    setError("patientName", { type: "server", message });
    return true;
  }

  return false;
}

function BookingSection({
  title,
  description,
  children,
  bordered = true,
}: {
  title: string;
  description: string;
  children: ReactNode;
  bordered?: boolean;
}) {
  return (
    <section
      className={`px-4 py-5 md:px-6 ${bordered ? "border-b border-gray-200 dark:border-zinc-800" : ""}`}
    >
      <div className="grid items-start gap-4 md:grid-cols-[280px_1fr] md:gap-8">
        <div>
          <h3 className="mb-1 text-sm text-gray-900 dark:text-white">{title}</h3>
          <p className="text-xs leading-relaxed text-gray-600 dark:text-zinc-400">{description}</p>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

function TimeSlotButtonGroup({
  availableSlots,
  value,
  onChange,
  state,
  compact = false,
  className,
  ...props
}: {
  availableSlots: QuickBookSlot[];
  value: string;
  onChange: (value: string) => void;
  state: AppointmentTimeSlotPickerState;
  compact?: boolean;
} & Omit<ComponentProps<"div">, "onChange">) {
  if (state.kind !== "ready") {
    return (
      <div
        {...props}
        className={cn(
          "border-input bg-input-background text-muted-foreground flex w-full items-center rounded-md border",
          compact ? "h-8 px-2.5 text-xs" : "min-h-10 px-3 text-sm",
          className,
        )}
      >
        {state.fieldMessage}
      </div>
    );
  }

  const slotGroups = groupAppointmentSlotsByPeriod(availableSlots);
  const normalizedValue = normalizeSlotTime(value);

  if (compact) {
    return (
      <div
        {...props}
        role="group"
        aria-label="Available appointment time slots"
        className={cn("grid w-full grid-cols-2 gap-1.5", className)}
      >
        {availableSlots.map((slot) => {
          const isSelected = normalizedValue === normalizeSlotTime(slot.time);

          return (
            <button
              key={`${slot.time}-${slot.type}`}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange(slot.time)}
              className={cn(
                "h-8 rounded-md border px-2.5 text-center text-xs font-medium shadow-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/20",
                isSelected
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                  : "border-input bg-input-background text-foreground hover:border-[var(--brand-primary)]/50 hover:bg-[var(--brand-primary)]/5",
              )}
            >
              {slot.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      {...props}
      role="group"
      aria-label="Available appointment time slots"
      className={cn("space-y-4", className)}
    >
      {(["morning", "evening"] as const).map((period) => {
        const periodSlots = slotGroups[period];
        if (periodSlots.length === 0) {
          return null;
        }

        return (
          <div key={period} className="space-y-2">
            <p className="text-xs font-medium tracking-wide text-gray-600 uppercase dark:text-zinc-400">
              {period}
            </p>
            <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3">
              {periodSlots.map((slot) => {
                const isSelected =
                  normalizedValue === normalizeSlotTime(slot.time);

                return (
                  <button
                    key={`${slot.time}-${slot.type}`}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onChange(slot.time)}
                    className={cn(
                      "min-h-10 rounded-md border px-3 py-2 text-center text-sm font-medium shadow-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/20",
                      isSelected
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                        : "border-input bg-input-background text-foreground hover:border-[var(--brand-primary)]/50 hover:bg-[var(--brand-primary)]/5",
                    )}
                  >
                    {slot.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AppointmentBookingForm({
  formId,
  branchId,
  currentDate,
  schedules,
  patients,
  searchPatients,
  initialValues,
  lockedDoctorId,
  fixedVisitType,
  hideAppointmentType = false,
  showPaymentControls = false,
  submitLabel = "Book Appointment",
  newPatientLabel = "Add new patient",
  layoutMode = "sidebar",
  footer,
  onSubmit,
  onNewPatientClick,
}: AppointmentBookingFormProps) {
  const isPageMode = layoutMode === "page";
  const isSidebarMode = !isPageMode;

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: toFormDefaults(currentDate, initialValues),
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [showResults, setShowResults] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<QuickBookPatient | null>(null);
  const [isNewPatient, setIsNewPatient] = useState(false);
  const [familyDecision, setFamilyDecision] = useState<FamilyDecision>(
    EMPTY_FAMILY_DECISION,
  );
  const [remoteResults, setRemoteResults] = useState<QuickBookPatient[]>([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [lastRequestedQuery, setLastRequestedQuery] = useState<string | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const selectedDoctorId = useWatch({ control: form.control, name: "doctorId" });
  const selectedDate = useWatch({ control: form.control, name: "date" });
  const selectedAppointmentType = useWatch({
    control: form.control,
    name: "appointmentType",
  });
  const resolvedVisitType =
    fixedVisitType ?? mapAppointmentTypeToVisitType(selectedAppointmentType);
  const paymentState = useWatch({ control: form.control, name: "paymentState" });
  // A new patient's number may already carry a family: show who is on it,
  // to pick one of them or to add this person beside them.
  const newPatientPhone = useWatch({ control: form.control, name: "patientPhone" });
  const newPatientName = useWatch({ control: form.control, name: "patientName" });
  const newPatientPhoneForApi =
    isNewPatient && newPatientPhone && isPhoneValidForCurrency(newPatientPhone)
      ? normalizePhoneForApi(newPatientPhone)
      : null;
  const { members: familyOnNumber } = useFamilyOnNumber(newPatientPhoneForApi);
  const [availabilitySlots, setAvailabilitySlots] = useState<QuickBookSlot[] | null>(
    null,
  );
  const [availabilityRefreshNonce, setAvailabilityRefreshNonce] = useState(0);
  const [excludedSlotKeys, setExcludedSlotKeys] = useState<string[]>([]);
  const isDoctorSelectionLocked = useMemo(
    () =>
      Boolean(
        lockedDoctorId &&
          schedules.some((schedule) => schedule.doctorId === lockedDoctorId),
      ),
    [lockedDoctorId, schedules],
  );

  const normalizedSearchQuery = useMemo(
    () => normalizeRemotePatientSearchQuery(searchQuery),
    [searchQuery],
  );

  const localSearchResults = useMemo(() => {
    if (normalizedSearchQuery.length < 2) {
      return [];
    }

    return patients
      .filter((patient) => {
        const haystack = [
          patient.name,
          patient.phone,
          patient.email,
          patient.patientNumber,
          patient.id,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedSearchQuery);
      })
      .slice(0, 8);
  }, [normalizedSearchQuery, patients]);

  const mergedSearchResults = useMemo(() => {
    if (remoteResults.length === 0) {
      return localSearchResults;
    }

    const seen = new Set<string>();
    const merged: QuickBookPatient[] = [];

    [...remoteResults, ...localSearchResults].forEach((patient) => {
      if (seen.has(patient.id)) {
        return;
      }
      seen.add(patient.id);
      merged.push(patient);
    });

    return merged.slice(0, 8);
  }, [localSearchResults, remoteResults]);

  const scheduleSlots = useMemo(
    () => getAvailableQuickBookSlots(schedules, selectedDoctorId, selectedDate),
    [schedules, selectedDoctorId, selectedDate],
  );
  const preservedInitialTime = useMemo(() => {
    if (
      initialValues?.doctorId === selectedDoctorId &&
      initialValues?.date === selectedDate
    ) {
      return initialValues.time ?? null;
    }

    return null;
  }, [initialValues?.date, initialValues?.doctorId, initialValues?.time, selectedDate, selectedDoctorId]);
  const visibleSlotExclusionKeys = useMemo(
    () =>
      new Set(
        excludedSlotKeys.filter((key) =>
          key.startsWith(`${selectedDoctorId}|${selectedDate}|`),
        ),
      ),
    [excludedSlotKeys, selectedDate, selectedDoctorId],
  );
  const availableSlots = useMemo(() => {
    // availabilitySlots is null until the availability call resolves; until then the
    // raw schedule is shown, so elapsed slots are filtered here to avoid offering a
    // slot the server will reject.
    const resolvedSlots =
      availabilitySlots ??
      filterElapsedScheduleSlots({
        scheduleSlots,
        appointmentDate: selectedDate,
        preservedTime: preservedInitialTime,
      });
    return resolvedSlots.filter(
      (slot) =>
        !visibleSlotExclusionKeys.has(
          `${selectedDoctorId}|${selectedDate}|${slot.time}`,
        ),
    );
  }, [
    availabilitySlots,
    preservedInitialTime,
    scheduleSlots,
    selectedDoctorId,
    selectedDate,
    visibleSlotExclusionKeys,
  ]);
  const slotPickerState = useMemo(
    () => getAppointmentTimeSlotPickerState(selectedDoctorId, availableSlots),
    [availableSlots, selectedDoctorId],
  );

  useEffect(() => {
    setAvailabilitySlots(null);
    setExcludedSlotKeys([]);
    form.reset(toFormDefaults(currentDate, initialValues));

    if (initialValues?.patientId || initialValues?.patientName) {
      const matchedPatient = patients.find(
        (patient) =>
          patient.id === initialValues?.patientId ||
          (initialValues?.patientName && patient.name === initialValues.patientName),
      );

      if (matchedPatient) {
        setSelectedPatient(matchedPatient);
        setIsNewPatient(false);
      } else if (initialValues?.patientName) {
        setSelectedPatient({
          id: initialValues.patientId ?? `external-${initialValues.patientName}`,
          patientNumber: initialValues.patientId,
          name: initialValues.patientName,
          phone: formatPhoneForInput(initialValues.patientPhone ?? ""),
          email: initialValues.patientEmail ?? "",
        });
        setIsNewPatient(false);
      }
    } else {
      setSelectedPatient(null);
      setIsNewPatient(false);
    }

    setSearchQuery("");
    setShowResults(false);
    setRemoteResults([]);
    setLastRequestedQuery(null);
  }, [currentDate, form, initialValues, patients]);

  useEffect(() => {
    if (!isDoctorSelectionLocked || !lockedDoctorId) {
      return;
    }

    if (form.getValues("doctorId") === lockedDoctorId) {
      return;
    }

    form.setValue("doctorId", lockedDoctorId, {
      shouldDirty: false,
      shouldTouch: false,
      shouldValidate: true,
    });
    form.clearErrors("doctorId");
  }, [form, isDoctorSelectionLocked, lockedDoctorId]);

  useEffect(() => {
    if (!branchId || !selectedDoctorId || !selectedDate) {
      setAvailabilitySlots(null);
      return;
    }

    let cancelled = false;

    void appointmentsService
      .getAvailability({
        doctorId: selectedDoctorId,
        branchId,
        appointmentDate: selectedDate,
        visitType: resolvedVisitType,
      })
      .then((availability) => {
        if (cancelled) {
          return;
        }

        setAvailabilitySlots(
          resolveAvailableAppointmentSlots({
            scheduleSlots,
            availabilitySlots: availability.slots.map((slot) => ({
              startTime: slot.startTime,
              endTime: slot.endTime,
              visitType: slot.visitType,
              availableCount: slot.availableCount,
              isAvailable: slot.isAvailable,
            })),
            preservedTime: preservedInitialTime,
          }),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setAvailabilitySlots(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    availabilityRefreshNonce,
    branchId,
    preservedInitialTime,
    scheduleSlots,
    resolvedVisitType,
    selectedDate,
    selectedDoctorId,
  ]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowResults(false);
      }
    };

    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  useEffect(() => {
    const currentTime = form.getValues("time");
    const selectedSlot = getSelectedAvailableSlot(availableSlots, currentTime);
    if (!selectedSlot) {
      const preservedSlot = getSelectedAvailableSlot(
        availableSlots,
        preservedInitialTime ?? "",
      );
      if (preservedSlot) {
        form.setValue("time", preservedSlot.time, {
          shouldDirty: false,
          shouldTouch: false,
          shouldValidate: false,
        });
        form.clearErrors("time");
        return;
      }
      form.setValue("time", "", { shouldValidate: false });
      form.clearErrors("time");
    } else if (currentTime) {
      if (normalizeSlotTime(currentTime) !== selectedSlot.time) {
        form.setValue("time", selectedSlot.time, {
          shouldDirty: false,
          shouldTouch: false,
          shouldValidate: false,
        });
      }
      form.clearErrors("time");
    }
  }, [availableSlots, form, preservedInitialTime]);

  useEffect(() => {
    if (!searchPatients) {
      return;
    }

    const shouldRequest = shouldRequestRemotePatientSearch({
      showResults,
      normalizedQuery: normalizedSearchQuery,
      lastRequestedQuery,
    });

    if (!shouldRequest) {
      return;
    }

    let cancelled = false;
    const timeoutId = window.setTimeout(async () => {
      try {
        setIsSearchingPatients(true);
        const results = await searchPatients(normalizedSearchQuery);
        if (cancelled) {
          return;
        }
        setRemoteResults(results);
        setLastRequestedQuery(normalizedSearchQuery);
      } catch {
        if (!cancelled) {
          setRemoteResults([]);
        }
      } finally {
        if (!cancelled) {
          setIsSearchingPatients(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [lastRequestedQuery, normalizedSearchQuery, searchPatients, showResults]);

  const handleSelectPatient = useCallback(
    (patient: QuickBookPatient) => {
      const formattedPhone = formatPhoneForInput(patient.phone ?? "");
      setSelectedPatient({
        ...patient,
        phone: formattedPhone,
      });
      setIsNewPatient(false);
      setSearchQuery("");
      setShowResults(false);
      form.setValue("patientName", patient.name, { shouldValidate: true });
      form.setValue("patientPhone", formattedPhone, { shouldValidate: true });
      form.setValue("patientEmail", patient.email ?? "", { shouldValidate: true });
      form.clearErrors(["patientName", "patientPhone", "patientEmail"]);
    },
    [form],
  );

  const handleNewPatient = useCallback(() => {
    setSelectedPatient(null);
    setIsNewPatient(true);
    setFamilyDecision(EMPTY_FAMILY_DECISION);
    setSearchQuery("");
    setShowResults(false);
    setRemoteResults([]);
    setLastRequestedQuery(null);
    form.setValue("patientName", "", { shouldValidate: false });
    form.setValue("patientPhone", "", { shouldValidate: false });
    form.setValue("patientEmail", "", { shouldValidate: false });
    form.clearErrors(["patientName", "patientPhone", "patientEmail"]);
    onNewPatientClick?.();
  }, [form, onNewPatientClick]);

  const handleClearPatient = useCallback(() => {
    setSelectedPatient(null);
    setIsNewPatient(false);
    setFamilyDecision(EMPTY_FAMILY_DECISION);
    setSearchQuery("");
    setShowResults(false);
    setRemoteResults([]);
    setLastRequestedQuery(null);
    form.setValue("patientName", "", { shouldValidate: false });
    form.setValue("patientPhone", "", { shouldValidate: false });
    form.setValue("patientEmail", "", { shouldValidate: false });
    form.clearErrors(["patientName", "patientPhone", "patientEmail"]);
  }, [form]);

  const handleSelectTimeSlot = useCallback(
    (value: string) => {
      form.setValue("time", normalizeSlotTime(value), {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
      form.clearErrors("time");
    },
    [form],
  );

  const submitHandler = form.handleSubmit(async (values) => {
    const selectedSlot = getSelectedAvailableSlot(availableSlots, values.time);
    if (!selectedSlot) {
      form.setError("time", {
        type: "manual",
        message: slotPickerState.submitErrorMessage,
      });
      return;
    }

    const familyProblem = isNewPatient
      ? familyDecisionError(familyOnNumber, familyDecision)
      : null;
    if (familyProblem) {
      form.setError("patientPhone", { type: "manual", message: familyProblem });
      return;
    }

    try {
      await onSubmit({
        patientId: selectedPatient?.id,
        ...(isNewPatient && familyOnNumber.length > 0
          ? {
              registerAsFamilyMember: true,
              familyRelation: familyDecision.familyRelation,
            }
          : {}),
        patientName: values.patientName.trim(),
        patientPhone: values.patientPhone.trim(),
        patientEmail: values.patientEmail.trim(),
        appointmentType: values.appointmentType,
        visitType: fixedVisitType ?? mapAppointmentTypeToVisitType(values.appointmentType),
        doctorId: values.doctorId,
        date: values.date,
        time: values.time,
        endTime: selectedSlot.endTime,
        status: values.status,
        paymentState: values.paymentState,
        paymentMethod: values.paymentMethod,
        reason: values.reason.trim(),
        notes: values.notes.trim(),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save appointment";
      mapAppointmentFormServerError(message, form.setError);
      if (message.toLowerCase().includes("already full")) {
        const slotKey = `${values.doctorId}|${values.date}|${values.time}`;
        setExcludedSlotKeys((currentKeys) =>
          currentKeys.includes(slotKey) ? currentKeys : [...currentKeys, slotKey],
        );
        form.setValue("time", "", { shouldValidate: true });
        setAvailabilityRefreshNonce((currentValue) => currentValue + 1);
      }
    }
  });

  return (
    <Form {...form}>
      <form
        id={formId}
        onSubmit={submitHandler}
        className={`flex h-full min-h-0 flex-col ${isSidebarMode ? "overflow-hidden" : ""}`}
      >
        <div className={`min-h-0 ${isSidebarMode ? "flex-1 overflow-y-auto" : ""}`}>
          {isPageMode ? (
            <>
              {!hideAppointmentType ? (
                <BookingSection
                  title="Appointment Type"
                  description="Select the type of consultation for this appointment."
                >
                  <div className="max-w-md">
                    <FormField
                      control={form.control}
                      name="appointmentType"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            Type <span className="text-red-500">*</span>
                          </FormLabel>
                          <Select
                            onValueChange={field.onChange}
                            value={field.value}
                            disabled={isDoctorSelectionLocked}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select appointment type..." />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {quickBookAppointmentTypeOptions.map((option) => (
                                <SelectItem key={option} value={option}>
                                  {option}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </BookingSection>
              ) : null}

              <BookingSection
                title="Select Patient"
                description="Search existing patients by name, phone or ID, or add a new patient on the go."
              >
                <div className="space-y-3">
                  {selectedPatient && !isNewPatient ? (
                    <div className="flex items-center gap-3 rounded-lg border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 p-3">
                      <Avatar className="h-10 w-10">
                        <AvatarFallback className="text-xs text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                          {getInitials(selectedPatient.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm text-gray-900 dark:text-white">{selectedPatient.name}</p>
                          <Badge className="bg-[var(--brand-primary)]/10 px-1.5 py-0 text-[0.625rem] text-[var(--brand-primary)]">
                            {getDisplayPatientId(selectedPatient)}
                          </Badge>
                        </div>
                        <p className="truncate text-xs text-gray-500 dark:text-zinc-400">
                          {selectedPatient.phone}
                        </p>
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={handleClearPatient}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <div ref={searchRef} className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <Input
                        className="pl-9"
                        placeholder="Search by name, phone or patient ID..."
                        value={searchQuery}
                        onChange={(event) => {
                          setSearchQuery(event.target.value);
                          setShowResults(true);
                        }}
                        onFocus={() => setShowResults(true)}
                      />

                      {showResults && normalizedSearchQuery.length >= 2 && (
                        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[320px] overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
                          {mergedSearchResults.length > 0 ? (
                            <>
                              <div className="border-b border-gray-100 px-3 py-2 dark:border-zinc-800">
                                <p className="text-[0.6875rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                                  {mergedSearchResults.length} patient{mergedSearchResults.length > 1 ? "s" : ""} found
                                </p>
                              </div>
                              {mergedSearchResults.map((patient) => (
                                <button
                                  key={patient.id}
                                  type="button"
                                  onClick={() => handleSelectPatient(patient)}
                                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800/50"
                                >
                                  <Avatar className="h-8 w-8 shrink-0">
                                    <AvatarFallback className="text-[0.625rem] text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                                      {getInitials(patient.name)}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <p className="truncate text-sm text-gray-900 dark:text-white">{patient.name}</p>
                                      <span className="shrink-0 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                        {getDisplayPatientId(patient)}
                                      </span>
                                    </div>
                                    <p className="truncate text-xs text-gray-500 dark:text-zinc-400">
                                      {formatPhoneForInput(patient.phone)}
                                    </p>
                                  </div>
                                </button>
                              ))}
                            </>
                          ) : (
                            <div className="px-3 py-4 text-center text-xs text-gray-400 dark:text-zinc-500">
                              {isSearchingPatients ? "Searching patients..." : `No patients found for "${searchQuery}"`}
                            </div>
                          )}

                          <div className="border-t border-gray-100 dark:border-zinc-800">
                            <button
                              type="button"
                              onClick={handleNewPatient}
                              className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-900/10"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                                <UserPlus className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                              </div>
                              <div>
                                <span className="text-sm text-emerald-700 dark:text-emerald-400">{newPatientLabel}</span>
                                <p className="text-xs text-gray-400 dark:text-zinc-500">Register quickly and continue booking</p>
                              </div>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {!selectedPatient && !isNewPatient && normalizedSearchQuery.length < 2 && (
                    <button
                      type="button"
                      onClick={handleNewPatient}
                      className="flex items-center gap-2 text-xs text-[var(--brand-primary)] transition-colors hover:text-[#1d7a9c]"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      {newPatientLabel}
                    </button>
                  )}

                  {(selectedPatient || isNewPatient) && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="patientName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              Patient Name <span className="text-red-500">*</span>
                            </FormLabel>
                            <FormControl>
                              <Input placeholder="Patient full name" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="patientPhone"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              Phone Number <span className="text-red-500">*</span>
                            </FormLabel>
                            <FormControl>
                              <Input
                                type="tel"
                                inputMode="tel"
                                autoComplete="tel"
                                placeholder="+91 XXXXXXXXXX"
                                {...field}
                                onChange={(event) =>
                                  field.onChange(formatPhoneForInput(event.target.value))
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="patientEmail"
                        render={({ field }) => (
                          <FormItem className="sm:col-span-2">
                            <FormLabel>Email</FormLabel>
                            <FormControl>
                              <Input placeholder="patient@example.com" type="email" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  )}
                  {isNewPatient ? (
                    <FamilyOnNumberPanel
                      className="mt-3"
                      members={familyOnNumber}
                      newMemberName={newPatientName ?? ""}
                      decision={familyDecision}
                      onDecisionChange={(next) => {
                        setFamilyDecision(next);
                        form.clearErrors("patientPhone");
                      }}
                      onUseExisting={(member) =>
                        handleSelectPatient({
                          id: member.id,
                          patientNumber: member.patientNumber,
                          name: member.fullName,
                          email: "",
                          phone: newPatientPhone ?? "",
                        })
                      }
                    />
                  ) : null}
                </div>
              </BookingSection>

              <BookingSection
                title="Select Doctor"
                description="Choose the doctor for this appointment."
              >
                <div className="max-w-xl">
                  <FormField
                    control={form.control}
                    name="doctorId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Doctor <span className="text-red-500">*</span>
                        </FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                          disabled={isDoctorSelectionLocked}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full min-w-0">
                              <SelectValue placeholder="Select doctor..." />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent searchable searchPlaceholder="Search doctor...">
                            {schedules.map((schedule) => (
                              <SelectItem
                                key={schedule.doctorId}
                                value={schedule.doctorId}
                                searchText={`${schedule.doctorName} ${schedule.department} ${schedule.specialization}`}
                              >
                                {schedule.doctorName} - {schedule.department}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </BookingSection>

              <BookingSection
                title="Date & Time Slot"
                description="Pick a date and available time slot."
              >
                <div className="space-y-4">
                  <div className="max-w-xl">
                    <FormField
                      control={form.control}
                      name="date"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            Appointment Date <span className="text-red-500">*</span>
                          </FormLabel>
                          <Popover>
                            <PopoverTrigger asChild>
                              <FormControl>
                                <Button
                                  type="button"
                                  variant="outline"
                                  data-empty={!field.value}
                                  className="border-input bg-input-background text-foreground hover:bg-input-background dark:bg-zinc-900 h-9 w-full justify-between px-3 text-left font-normal shadow-none data-[empty=true]:text-muted-foreground"
                                >
                                  <span className={field.value ? "font-semibold" : "font-normal"}>
                                    {field.value
                                      ? format(new Date(`${field.value}T00:00:00`), "dd-MM-yyyy")
                                      : "Select date"}
                                  </span>
                                  <ChevronDownIcon className="size-4 text-muted-foreground opacity-50" />
                                </Button>
                              </FormControl>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={field.value ? new Date(`${field.value}T00:00:00`) : undefined}
                                onSelect={(value) => {
                                  if (!value) {
                                    return;
                                  }
                                  field.onChange(formatDateInputValue(value));
                                }}
                                defaultMonth={field.value ? new Date(`${field.value}T00:00:00`) : currentDate}
                                disabled={(value) => value < new Date(new Date().setHours(0, 0, 0, 0))}
                              />
                            </PopoverContent>
                          </Popover>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50/40 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
                    <FormField
                      control={form.control}
                      name="time"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            Available Slots <span className="text-red-500">*</span>
                          </FormLabel>
                          <FormControl>
                            <TimeSlotButtonGroup
                              availableSlots={availableSlots}
                              value={field.value}
                              onChange={handleSelectTimeSlot}
                              state={slotPickerState}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {!selectedDoctorId && (
                      <div className="flex items-center gap-2 text-xs text-gray-400 dark:text-zinc-500">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Please select a doctor first to see available slots.
                      </div>
                    )}
                  </div>
                </div>
              </BookingSection>

              <BookingSection
                title="Reason & Notes"
                description="Briefly describe the reason for visit and any additional notes."
                bordered={false}
              >
                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="reason"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Reason for Visit</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. Chest pain, Follow-up, Routine checkup..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Status</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select status" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {appointmentStatusOptions.map((option) => (
                                <SelectItem key={option} value={option}>
                                  {option}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {showPaymentControls && (
                      <FormField
                        control={form.control}
                        name="paymentState"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Payment</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select payment" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="paid">Paid now</SelectItem>
                                <SelectItem value="unpaid">Without payment</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}
                  </div>

                  {showPaymentControls && paymentState === "paid" && (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="paymentMethod"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              Payment Method <span className="text-red-500">*</span>
                            </FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select payment method" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {appointmentPaymentMethods.map((option) => (
                                  <SelectItem key={option} value={option}>
                                    {option}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  )}

                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Additional Notes</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Any special instructions or notes..."
                            rows={3}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </BookingSection>
            </>
          ) : (
            <div className="space-y-4 px-3 py-3">
              <div className="space-y-3">
                <div className="mb-1 flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
                    <UserPlus className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      Patient Details
                    </h3>
                    <p className="mt-0.5 text-[0.625rem] leading-4 text-gray-500 dark:text-zinc-400">
                      Search an existing patient or add a new one before booking.
                    </p>
                  </div>
                </div>

                {selectedPatient && !isNewPatient ? (
                  <div className="flex items-center gap-2 rounded-md border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 p-2.5">
                    <Avatar className="h-8 w-8">
                      <AvatarFallback className="text-[0.625rem] text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                        {getInitials(selectedPatient.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                          {selectedPatient.name}
                        </p>
                        <Badge className="bg-[var(--brand-primary)]/10 px-1.5 py-0 text-[0.5625rem] text-[var(--brand-primary)]">
                          {getDisplayPatientId(selectedPatient)}
                        </Badge>
                      </div>
                      <p className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">{selectedPatient.phone}</p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={handleClearPatient}>
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ) : (
                  <div ref={searchRef} className="relative min-w-0">
                    <Search className="absolute left-2.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
                    <Input
                      className="h-8 min-w-0 pl-8 text-xs"
                      placeholder="Search by name, phone or patient ID"
                      value={searchQuery}
                      onChange={(event) => {
                        setSearchQuery(event.target.value);
                        setShowResults(true);
                      }}
                      onFocus={() => setShowResults(true)}
                    />

                    {showResults && normalizedSearchQuery.length >= 2 && (
                      <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[260px] overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
                        {mergedSearchResults.length > 0 ? (
                          mergedSearchResults.map((patient) => (
                            <button
                              key={patient.id}
                              type="button"
                              onClick={() => handleSelectPatient(patient)}
                              className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800/50"
                            >
                              <Avatar className="h-7 w-7 shrink-0">
                                <AvatarFallback className="text-[0.5625rem] text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                                  {getInitials(patient.name)}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-[0.6875rem] text-gray-900 dark:text-white">{patient.name}</span>
                                  <span className="shrink-0 text-[0.5625rem] text-gray-400 dark:text-zinc-500">{getDisplayPatientId(patient)}</span>
                                </div>
                                <p className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
                                  {formatPhoneForInput(patient.phone)}
                                </p>
                              </div>
                            </button>
                          ))
                        ) : (
                          <div className="px-3 py-4 text-center text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            {isSearchingPatients ? "Searching patients..." : `No patients found for "${searchQuery}"`}
                          </div>
                        )}

                        <div className="border-t border-gray-100 dark:border-zinc-800">
                          <button
                            type="button"
                            onClick={handleNewPatient}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-900/10"
                          >
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                              <UserPlus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            </div>
                            <span className="text-[0.6875rem] text-emerald-700 dark:text-emerald-400">{newPatientLabel}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!selectedPatient && !isNewPatient && normalizedSearchQuery.length < 2 && (
                  <button
                    type="button"
                    onClick={handleNewPatient}
                    className="flex items-center gap-1.5 text-[0.625rem] text-[var(--brand-primary)] transition-colors hover:text-[#1d7a9c]"
                  >
                    <UserPlus className="h-3 w-3" />
                    {newPatientLabel}
                  </button>
                )}

                {(selectedPatient || isNewPatient) && (
                  <div className="grid grid-cols-1 gap-2">
                    <FormField
                      control={form.control}
                      name="patientName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                            Patient Name <span className="text-red-500">*</span>
                          </FormLabel>
                          <FormControl>
                            <Input className="h-8 text-xs" placeholder="Patient full name" {...field} />
                          </FormControl>
                          <FormMessage className="text-[0.625rem]" />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="patientPhone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                            Phone Number <span className="text-red-500">*</span>
                          </FormLabel>
                          <FormControl>
                            <Input
                              className="h-8 text-xs"
                              type="tel"
                              inputMode="tel"
                              autoComplete="tel"
                              placeholder="+91 XXXXXXXXXX"
                              {...field}
                              onChange={(event) =>
                                field.onChange(formatPhoneForInput(event.target.value))
                              }
                            />
                          </FormControl>
                          <FormMessage className="text-[0.625rem]" />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="patientEmail"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">Email</FormLabel>
                          <FormControl>
                            <Input className="h-8 text-xs" placeholder="patient@example.com" type="email" {...field} />
                          </FormControl>
                          <FormMessage className="text-[0.625rem]" />
                        </FormItem>
                      )}
                    />
                  </div>
                )}
                {isNewPatient ? (
                  <FamilyOnNumberPanel
                    className="mt-2"
                    members={familyOnNumber}
                    newMemberName={newPatientName ?? ""}
                    decision={familyDecision}
                    onDecisionChange={(next) => {
                      setFamilyDecision(next);
                      form.clearErrors("patientPhone");
                    }}
                    onUseExisting={(member) =>
                      handleSelectPatient({
                        id: member.id,
                        patientNumber: member.patientNumber,
                        name: member.fullName,
                        email: "",
                        phone: newPatientPhone ?? "",
                      })
                    }
                  />
                ) : null}
              </div>

              <div className="space-y-3 border-t border-gray-200 pt-3 dark:border-zinc-800">
                <div className="mb-1 flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
                    <CalendarClock className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      Appointment Setup
                    </h3>
                    <p className="mt-0.5 text-[0.625rem] leading-4 text-gray-500 dark:text-zinc-400">
                      Choose doctor, date, slot, and appointment details.
                    </p>
                  </div>
                </div>

                {!hideAppointmentType ? (
                  <FormField
                    control={form.control}
                    name="appointmentType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                          Appointment Type <span className="text-red-500">*</span>
                        </FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="h-8 min-w-0 text-xs">
                              <SelectValue placeholder="Select appointment type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {quickBookAppointmentTypeOptions.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage className="text-[0.625rem]" />
                      </FormItem>
                    )}
                  />
                ) : null}

                <FormField
                  control={form.control}
                  name="doctorId"
                  render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                        Doctor <span className="text-red-500">*</span>
                      </FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                        disabled={isDoctorSelectionLocked}
                      >
                        <FormControl>
                          <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                            <SelectValue placeholder="Select doctor" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent searchable searchPlaceholder="Search doctor...">
                          {schedules.map((schedule) => (
                            <SelectItem
                              key={schedule.doctorId}
                              value={schedule.doctorId}
                              searchText={`${schedule.doctorName} ${schedule.department} ${schedule.specialization}`}
                            >
                              {schedule.doctorName} - {schedule.department}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                        Date <span className="text-red-500">*</span>
                      </FormLabel>
                      <Popover>
                        <PopoverTrigger asChild>
                          <FormControl>
                            <Button
                              type="button"
                              variant="outline"
                              data-empty={!field.value}
                              className="border-input bg-input-background text-foreground hover:bg-input-background dark:bg-zinc-900 h-8 w-full justify-between px-3 text-left text-xs font-normal shadow-none data-[empty=true]:text-muted-foreground"
                            >
                              <span className={field.value ? "font-semibold" : "font-normal"}>
                                {field.value
                                  ? format(new Date(`${field.value}T00:00:00`), "dd-MM-yyyy")
                                  : "Select date"}
                              </span>
                              <ChevronDownIcon className="size-4 text-muted-foreground opacity-50" />
                            </Button>
                          </FormControl>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={field.value ? new Date(`${field.value}T00:00:00`) : undefined}
                            onSelect={(value) => {
                              if (!value) {
                                return;
                              }
                              field.onChange(formatDateInputValue(value));
                              form.setValue("time", "", { shouldValidate: false });
                              form.clearErrors("time");
                            }}
                            defaultMonth={field.value ? new Date(`${field.value}T00:00:00`) : currentDate}
                            disabled={(value) => value < new Date(new Date().setHours(0, 0, 0, 0))}
                          />
                        </PopoverContent>
                      </Popover>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="time"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                        Slot <span className="text-red-500">*</span>
                      </FormLabel>
                      <Select
                        onValueChange={handleSelectTimeSlot}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                            <SelectValue
                              placeholder={
                                slotPickerState.kind === "ready"
                                  ? "Choose slot"
                                  : slotPickerState.fieldMessage ?? "Choose slot"
                              }
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {availableSlots.map((slot) => (
                            <SelectItem
                              key={`${slot.time}-${slot.type}`}
                              value={slot.time}
                            >
                              {slot.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="reason"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">Reason for Visit</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-xs" placeholder="e.g. Follow-up" {...field} />
                      </FormControl>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">Status</FormLabel>
                      <Select
                        onValueChange={(value) => {
                          field.onChange(value);
                          form.setValue("time", "", { shouldValidate: false });
                          form.clearErrors("time");
                        }}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                            <SelectValue placeholder="Select status" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {appointmentStatusOptions.map((option) => (
                            <SelectItem key={option} value={option}>
                              {option}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />

                {showPaymentControls && (
                  <FormField
                    control={form.control}
                    name="paymentState"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">Payment</FormLabel>
                        <Select
                          onValueChange={(value) => {
                            field.onChange(value);
                            form.clearErrors("time");
                            void form.trigger("time");
                          }}
                          value={field.value}
                        >
                          <FormControl>
                            <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                              <SelectValue placeholder="Select payment" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="paid">Paid now</SelectItem>
                            <SelectItem value="unpaid">Without payment</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage className="text-[0.625rem]" />
                      </FormItem>
                    )}
                  />
                )}

                {showPaymentControls && paymentState === "paid" && (
                  <FormField
                    control={form.control}
                    name="paymentMethod"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                          Payment Method <span className="text-red-500">*</span>
                        </FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                              <SelectValue placeholder="Select payment method" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {appointmentPaymentMethods.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage className="text-[0.625rem]" />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">Notes</FormLabel>
                      <FormControl>
                        <Textarea className="min-h-14 text-xs" rows={3} placeholder="Any special instructions" {...field} />
                      </FormControl>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />
              </div>
            </div>
          )}
        </div>

        {footer ? (
          footer
        ) : isSidebarMode ? (
          <div className="sticky bottom-0 shrink-0 border-t border-gray-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-black">
            <Button
              type="submit"
              className="h-9 w-full gap-1.5 bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90"
              disabled={form.formState.isSubmitting}
            >
              <Save className="h-3.5 w-3.5" />
              {form.formState.isSubmitting ? "Saving..." : submitLabel}
            </Button>
          </div>
        ) : null}
      </form>
    </Form>
  );
}
