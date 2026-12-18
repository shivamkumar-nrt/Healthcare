"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  MapPin,
  Star,
  Building2,
  Stethoscope,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Calendar as CalendarIcon,
  Clock,
  Video,
  Phone,
  CheckCircle2,
  CreditCard,
  Shield,
  Loader2,
  User,
  FileText,
  Lock,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Calendar } from "@/components/ui/calendar";
import {
  launchRazorpayCheckout,
  BookingPaymentFlowError,
  runPatientBookingPaymentFlow,
  type PatientBookingPaymentContext,
} from "@/components/tenant/features/clinic-frontend/booking-payment.helpers";
import {
  buildPatientBookingClinicOptions,
  defaultConsultationTypeId,
  doctorFeeRange,
  formatLocalDateOnly,
  portalSlotClass,
  getFutureFollowUpDate,
  parseLockedPrescriptionFollowUpParams,
  resolveLockedPrescriptionFollowUp,
  resolvePreferredBookingClinicId,
} from "@/components/tenant/features/patient-portal/patient-book.helpers";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { formatCurrencyAmount } from "@/lib/currency-format";
import {
  PORTAL_CALENDAR_CLASSNAMES,
  PortalDesktopShell,
  PortalSearch,
  PortalSlotNote,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { motion, AnimatePresence } from "motion/react";
import {
  cancelPatientAppointment,
  checkPatientInvoicePayment,
  createPatientBooking,
  createPatientBookingPaymentOrder,
  isPatientInvoiceSettled,
  getPatientBookingAvailability,
  getPatientBookingDoctors,
  getPatientBookingTenants,
  type PatientBookingAvailabilitySlot,
  type PatientBookingDoctorMeta,
  verifyPatientBookingPayment,
} from "@/services/patient-portal.service";
import { toast } from "sonner";

const APPOINTMENT_TYPES = [
  {
    id: "in-person",
    label: "In-Person Visit",
    desc: "Visit the clinic physically",
    icon: MapPin,
    color: "text-[var(--brand-primary)]",
    bg: "bg-[var(--brand-primary)]/10",
    activeClass:
      "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/20",
  },
  {
    id: "video",
    label: "Video Call",
    desc: "Secure video consultation",
    icon: Video,
    color: "text-purple-500",
    bg: "bg-purple-500/10",
    activeClass: "border-purple-500 bg-purple-500/5 ring-2 ring-purple-500/20",
  },
  {
    id: "phone",
    label: "Phone Call",
    desc: "Consult over phone",
    icon: Phone,
    color: "text-emerald-500",
    bg: "bg-emerald-500/10",
    activeClass:
      "border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/20",
  },
];

const STEPS = [
  { id: 1, label: "Clinic", icon: Building2 },
  { id: 2, label: "Doctor", icon: Stethoscope },
  { id: 3, label: "Type", icon: FileText },
  { id: 4, label: "Schedule", icon: CalendarIcon },
  { id: 5, label: "Confirm", icon: CheckCircle2 },
];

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

function toDoctorInitials(value: string | null | undefined): string {
  return (value ?? "")
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function toDoctorDepartmentLabel(
  input:
    | {
        specialization?: string | null;
        departmentName?: string | null;
      }
    | null
    | undefined,
): string {
  return input?.specialization ?? input?.departmentName ?? "General Medicine";
}

function mapVisitType(type: string): string {
  if (type === "video" || type === "phone") {
    return "Teleconsultation";
  }
  return "OPD";
}

export function PatientBookPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { portalData, refresh } = usePatientPortalData();
  const { patient, clinics } = portalData;
  const preferredTenantSlug = searchParams.get("tenantSlug");
  const bookingSource = searchParams.get("source");
  const lockedPrescriptionFollowUp = useMemo(
    () =>
      parseLockedPrescriptionFollowUpParams({
        source: searchParams.get("source"),
        prescriptionId: searchParams.get("prescriptionId"),
        tenantId: searchParams.get("tenantId"),
        tenantSlug: searchParams.get("tenantSlug"),
        doctorId: searchParams.get("doctorId"),
        branchId: searchParams.get("branchId"),
        departmentId: searchParams.get("departmentId"),
        followUpDate: searchParams.get("followUpDate"),
      }),
    [searchParams],
  );
  const lockedFollowUpInitialDate = useMemo(
    () => getFutureFollowUpDate(lockedPrescriptionFollowUp?.followUpDate),
    [lockedPrescriptionFollowUp],
  );
  const [step, setStep] = useState(1);
  const [search, setSearch] = useState("");
  const [selectedClinic, setSelectedClinic] = useState("");
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [appointmentType, setAppointmentType] = useState("");
  const [consultationTypeId, setConsultationTypeId] = useState("");
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [bookingDone, setBookingDone] = useState(false);
  const [pendingPaymentBooking, setPendingPaymentBooking] =
    useState<PatientBookingPaymentContext | null>(null);
  const [bookingTenants, setBookingTenants] = useState<
    Awaited<ReturnType<typeof getPatientBookingTenants>>
  >([]);
  const [doctorMeta, setDoctorMeta] = useState<PatientBookingDoctorMeta[]>([]);
  const [slots, setSlots] = useState<PatientBookingAvailabilitySlot[]>([]);
  const [visibleMonth, setVisibleMonth] = useState(() => new Date());
  const [availableDateKeys, setAvailableDateKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [loadingAvailableDates, setLoadingAvailableDates] = useState(false);
  const [loadingClinics, setLoadingClinics] = useState(false);
  const [loadingDoctors, setLoadingDoctors] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [lockedFollowUpStatus, setLockedFollowUpStatus] = useState<
    "idle" | "loading" | "ready" | "blocked"
  >(lockedPrescriptionFollowUp ? "loading" : "idle");
  const [lockedFollowUpMessage, setLockedFollowUpMessage] = useState<
    string | null
  >(null);

  const bookingClinicOptions = useMemo(
    () =>
      buildPatientBookingClinicOptions({
        tenants: bookingTenants,
        clinics,
      }),
    [bookingTenants, clinics],
  );
  const clinic = bookingClinicOptions.find((c) => c.id === selectedClinic);
  const filteredDoctors = doctorMeta;
  const doctor = doctorMeta.find((d) => d.id === selectedDoctor);
  const selectedDoctorMeta = doctorMeta.find((d) => d.id === selectedDoctor);
  const selectedDoctorLocations = selectedDoctorMeta?.locations ?? [];
  const selectedLocation =
    selectedDoctorLocations.find(
      (location) => location.branchId === selectedLocationId,
    ) ?? null;
  const appointmentTypeData = APPOINTMENT_TYPES.find(
    (t) => t.id === appointmentType,
  );
  const doctorConsultationTypes = useMemo(
    () => selectedDoctorMeta?.consultationTypes ?? [],
    [selectedDoctorMeta],
  );
  const selectedConsultationType =
    doctorConsultationTypes.find((type) => type.id === consultationTypeId) ??
    null;
  // A doctor with several consultations is priced by the one the patient
  // picks, so the doctor step waits for that choice.
  const needsConsultationChoice =
    doctorConsultationTypes.length > 1 && !selectedConsultationType;
  const availableSlots = useMemo(
    () => slots.filter((slot) => slot.isAvailable),
    [slots],
  );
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
  const hasClinics = bookingClinicOptions.length > 0;
  const hasDoctorsInSelectedClinic = filteredDoctors.length > 0;
  const clinicCurrency = clinic?.currency ?? "INR";
  const dashboardPath = preferredTenantSlug
    ? `${patientPortalRoutes.home}?tenantSlug=${encodeURIComponent(preferredTenantSlug)}`
    : patientPortalRoutes.home;
  const isLockedFollowUpReady = lockedFollowUpStatus === "ready";
  const minAccessibleStep = isLockedFollowUpReady ? 3 : 1;

  const filteredClinics = bookingClinicOptions.filter(
    (c) =>
      search === "" ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.slug.toLowerCase().includes(search.toLowerCase()) ||
      c.address.toLowerCase().includes(search.toLowerCase()) ||
      c.specialties.some((s) => s.toLowerCase().includes(search.toLowerCase())),
  );

  const disabledDays = (date: Date) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date < today) return true;
    if (!selectedLocation) return true;
    if (loadingAvailableDates) return true;
    return !availableDateKeys.has(formatLocalDateOnly(date));
  };

  const canNext = () => {
    if (step === 1) return !!selectedClinic;
    if (step === 2) return !!selectedDoctor && !needsConsultationChoice;
    if (step === 3) return !!appointmentType;
    if (step === 4) return !!selectedDate && !!selectedSlot;
    return true;
  };

  useEffect(() => {
    if (bookingSource === "prescription" && !lockedPrescriptionFollowUp) {
      setLockedFollowUpStatus("blocked");
      setLockedFollowUpMessage(
        "This follow-up prescription is missing the booking context.",
      );
      return;
    }

    if (lockedPrescriptionFollowUp) {
      setLockedFollowUpStatus("loading");
      setLockedFollowUpMessage(null);
      return;
    }

    setLockedFollowUpStatus("idle");
    setLockedFollowUpMessage(null);
  }, [bookingSource, lockedPrescriptionFollowUp]);

  useEffect(() => {
    let active = true;

    const run = async () => {
      setLoadingClinics(true);
      try {
        const tenants = await getPatientBookingTenants();
        if (!active) {
          return;
        }

        setBookingTenants(tenants);

        if (!selectedClinic) {
          const nextClinicId = resolvePreferredBookingClinicId({
            preferredTenantId: lockedPrescriptionFollowUp?.tenantId ?? null,
            preferredTenantSlug,
            clinics: buildPatientBookingClinicOptions({
              tenants,
              clinics,
            }),
          });
          if (nextClinicId) {
            setSelectedClinic(nextClinicId);
          }
        }
      } catch (error) {
        if (!active) {
          return;
        }
        setBookingTenants([]);
        toast.error(
          error instanceof Error
            ? error.message
            : "Unable to load clinics right now.",
        );
      } finally {
        if (active) {
          setLoadingClinics(false);
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [
    clinics,
    lockedPrescriptionFollowUp?.tenantId,
    preferredTenantSlug,
    selectedClinic,
  ]);

  useEffect(() => {
    if (
      !lockedPrescriptionFollowUp ||
      loadingClinics ||
      !bookingClinicOptions.length
    ) {
      return;
    }

    const clinicId = resolvePreferredBookingClinicId({
      preferredTenantId: lockedPrescriptionFollowUp.tenantId,
      preferredTenantSlug: lockedPrescriptionFollowUp.tenantSlug,
      clinics: bookingClinicOptions,
    });

    if (!clinicId) {
      setLockedFollowUpStatus("blocked");
      setLockedFollowUpMessage(
        "The original clinic is not available for patient booking right now.",
      );
      return;
    }

    if (selectedClinic !== clinicId) {
      setSelectedClinic(clinicId);
    }
  }, [
    bookingClinicOptions,
    loadingClinics,
    lockedPrescriptionFollowUp,
    selectedClinic,
  ]);

  useEffect(() => {
    if (!selectedClinic) {
      setDoctorMeta([]);
      return;
    }

    let active = true;
    const run = async () => {
      setLoadingDoctors(true);
      try {
        const list = await getPatientBookingDoctors(selectedClinic);
        if (active) {
          setDoctorMeta(list);
        }
      } catch {
        if (active) {
          setDoctorMeta([]);
        }
      } finally {
        if (active) {
          setLoadingDoctors(false);
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [selectedClinic]);

  useEffect(() => {
    if (!lockedPrescriptionFollowUp || !selectedClinic || loadingDoctors) {
      return;
    }

    const resolution = resolveLockedPrescriptionFollowUp({
      context: lockedPrescriptionFollowUp,
      clinics: bookingClinicOptions,
      doctors: doctorMeta,
    });

    if (resolution.status === "blocked") {
      setLockedFollowUpStatus("blocked");
      setLockedFollowUpMessage(resolution.message);
      return;
    }

    setLockedFollowUpStatus("ready");
    setLockedFollowUpMessage(null);

    if (selectedDoctor !== resolution.doctorId) {
      setSelectedDoctor(resolution.doctorId);
    }
    if (selectedLocationId !== resolution.branchId) {
      setSelectedLocationId(resolution.branchId);
    }
    if (lockedFollowUpInitialDate) {
      setSelectedDate(lockedFollowUpInitialDate);
    }
    setStep((current) => (current < 3 ? 3 : current));
  }, [
    bookingClinicOptions,
    doctorMeta,
    loadingDoctors,
    lockedFollowUpInitialDate,
    lockedPrescriptionFollowUp,
    selectedClinic,
    selectedDoctor,
    selectedLocationId,
  ]);

  useEffect(() => {
    const branchId = selectedLocation?.branchId;
    if (!selectedClinic || !selectedDoctor || !selectedDate || !branchId) {
      setSlots([]);
      return;
    }

    let active = true;
    const run = async () => {
      setSelectedSlot("");
      setLoadingSlots(true);
      try {
        const response = await getPatientBookingAvailability({
          tenantId: selectedClinic,
          doctorId: selectedDoctor,
          branchId,
          appointmentDate: formatLocalDateOnly(selectedDate),
          visitType: mapVisitType(appointmentType),
        });
        if (active) {
          setSlots(response.slots);
        }
      } catch {
        if (active) {
          setSlots([]);
        }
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
    selectedClinic,
    selectedDoctor,
    selectedDate,
    selectedLocation,
    appointmentType,
  ]);

  useEffect(() => {
    const branchId = selectedLocation?.branchId;
    if (!selectedClinic || !selectedDoctor || !branchId || !appointmentType) {
      setAvailableDateKeys(new Set());
      return;
    }

    let active = true;
    const run = async () => {
      setLoadingAvailableDates(true);
      const monthStart = new Date(
        visibleMonth.getFullYear(),
        visibleMonth.getMonth(),
        1,
      );
      const monthEnd = new Date(
        visibleMonth.getFullYear(),
        visibleMonth.getMonth() + 1,
        0,
      );
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dates: Date[] = [];
      for (
        let date = new Date(monthStart);
        date <= monthEnd;
        date.setDate(date.getDate() + 1)
      ) {
        if (date >= today) {
          dates.push(new Date(date));
        }
      }

      const results = await Promise.all(
        dates.map(async (date) => {
          const appointmentDate = formatLocalDateOnly(date);
          try {
            const response = await getPatientBookingAvailability({
              tenantId: selectedClinic,
              doctorId: selectedDoctor,
              branchId,
              appointmentDate,
              visitType: mapVisitType(appointmentType),
            });
            return response.slots.some((slot) => slot.isAvailable)
              ? appointmentDate
              : null;
          } catch {
            return null;
          }
        }),
      );

      if (active) {
        setAvailableDateKeys(
          new Set(results.filter((date): date is string => Boolean(date))),
        );
        setLoadingAvailableDates(false);
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [
    appointmentType,
    selectedClinic,
    selectedDoctor,
    selectedLocation,
    visibleMonth,
  ]);

  useEffect(() => {
    if (
      selectedDate &&
      !loadingAvailableDates &&
      !availableDateKeys.has(formatLocalDateOnly(selectedDate))
    ) {
      setSelectedDate(undefined);
      setSelectedSlot("");
      setSlots([]);
    }
  }, [availableDateKeys, loadingAvailableDates, selectedDate]);

  useEffect(() => {
    const lockedBranchId =
      isLockedFollowUpReady && lockedPrescriptionFollowUp
        ? lockedPrescriptionFollowUp.branchId
        : "";

    setSelectedLocationId(lockedBranchId);
    setSelectedDate(lockedFollowUpInitialDate);
    setSelectedSlot("");
    setSlots([]);
  }, [
    isLockedFollowUpReady,
    lockedFollowUpInitialDate,
    lockedPrescriptionFollowUp,
    selectedDoctor,
  ]);

  useEffect(() => {
    setSelectedDate((current) => {
      if (
        isLockedFollowUpReady &&
        lockedPrescriptionFollowUp &&
        selectedLocationId === lockedPrescriptionFollowUp.branchId
      ) {
        return current ?? lockedFollowUpInitialDate;
      }

      return undefined;
    });
    setSelectedSlot("");
    setSlots([]);
  }, [
    isLockedFollowUpReady,
    lockedFollowUpInitialDate,
    lockedPrescriptionFollowUp,
    selectedLocationId,
  ]);

  useEffect(() => {
    setConsultationTypeId((current) =>
      doctorConsultationTypes.some((type) => type.id === current)
        ? current
        : defaultConsultationTypeId(doctorConsultationTypes, {
            followUp: isLockedFollowUpReady,
          }),
    );
  }, [doctorConsultationTypes, isLockedFollowUpReady]);

  const handleConfirm = async () => {
    const branchId = selectedLocation?.branchId;
    const departmentId = selectedLocation?.departmentId;
    if (!selectedDate || !branchId || !departmentId) {
      return;
    }

    setPaymentProcessing(true);
    try {
      const doctorMessage = notes.trim();
      const booking = await runPatientBookingPaymentFlow({
        existingBooking: pendingPaymentBooking,
        createBooking: async () => {
          const appointment = await createPatientBooking({
            tenantId: selectedClinic,
            doctorId: selectedDoctor,
            departmentId,
            branchId,
            appointmentDate: formatLocalDateOnly(selectedDate),
            startTime: selectedSlot,
            visitType: mapVisitType(appointmentType),
            // The patient's note goes in the notes (the visit's Comments)
            // alone: copied into the reason too, the consultation showed it as
            // booked under Chief Complaint and as edited under Clinical Notes.
            reason: `${selectedConsultationType?.name || appointmentTypeData?.label || "Consultation"} booking`,
            notes: doctorMessage || undefined,
            consultationTypeId: selectedConsultationType?.id,
          });

          return {
            appointmentId: appointment.id,
            invoiceId: appointment.invoiceId,
          };
        },
        createPaymentOrder: (invoiceId) =>
          createPatientBookingPaymentOrder(invoiceId),
        checkInvoiceSettled: isPatientInvoiceSettled,
        checkPayment: checkPatientInvoicePayment,
        cleanupBooking: async (booking) => {
          await cancelPatientAppointment(booking.appointmentId);
        },
        launchCheckout: (order) =>
          launchRazorpayCheckout({
            order,
            clinicName: clinic?.name || "Clinic",
            description: `${selectedConsultationType?.name || appointmentTypeData?.label || "Consultation"} with ${doctor?.fullName || "doctor"}`,
            patientName: patient.name,
            patientEmail: patient.email,
            patientPhone: patient.phone,
          }),
        verifyPayment: async (invoiceId, payload) => {
          await verifyPatientBookingPayment(invoiceId, payload);
        },
      });
      setPendingPaymentBooking(booking);
      await refresh();
      setBookingDone(true);
      toast.success("Payment received and appointment booked successfully.");
    } catch (error) {
      if (error && typeof error === "object") {
        const appointmentId =
          "appointmentId" in error && typeof error.appointmentId === "string"
            ? error.appointmentId
            : null;
        const invoiceId =
          "invoiceId" in error &&
          (typeof error.invoiceId === "string" || error.invoiceId === null)
            ? error.invoiceId
            : null;

        setPendingPaymentBooking(
          appointmentId ? { appointmentId, invoiceId } : null,
        );
      } else {
        setPendingPaymentBooking(null);
      }
      if (error instanceof BookingPaymentFlowError && error.processing) {
        // Money may be on its way: say so, and do not invite a second payment.
        toast.info(error.message, { duration: 12000 });
      } else {
        toast.error(
          error instanceof Error
            ? error.message
            : "Unable to complete the payment right now.",
        );
      }
    } finally {
      setPaymentProcessing(false);
    }
  };

  const totalFee = selectedConsultationType
    ? selectedConsultationType.amount
    : (doctor?.fee ?? 0);
  const grandTotal = totalFee;
  const formatClinicAmount = (amount: number) =>
    formatCurrencyAmount(amount, clinicCurrency);

  // ── Success Screen ──
  // One compact card like the other detail views: the confirmation and the
  // way on in one row, then the visit's facts in a strip.
  if (bookingDone) {
    const bookedFacts = [
      {
        label: "Date",
        value:
          selectedDate?.toLocaleDateString("en-IN", {
            weekday: "short",
            day: "2-digit",
            month: "short",
            year: "numeric",
          }) ?? "—",
      },
      { label: "Time", value: toDisplayTime(selectedSlot) },
      {
        label: "Visit",
        value:
          [selectedConsultationType?.name, appointmentTypeData?.label]
            .filter(Boolean)
            .join(" · ") || "—",
      },
      {
        label: "Paid",
        value: formatClinicAmount(grandTotal),
        tone: "text-emerald-600 dark:text-emerald-400",
      },
    ];
    return (
      <PortalDesktopShell
        eyebrow="Booking confirmed"
        desktopOnly={false}
        showBook={false}
      >
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 bg-gradient-to-r from-emerald-50/80 to-white px-[18px] py-3.5 dark:border-zinc-800 dark:from-emerald-500/10 dark:to-zinc-900">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 16 }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500"
            >
              <CheckCircle2 className="h-5 w-5 text-white" />
            </motion.div>
            <div className="min-w-0 flex-1">
              <h1
                className="text-[0.9375rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Appointment booked
              </h1>
              <p className="mt-0.5 truncate text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                Confirmed with {doctor?.fullName}
                {doctor?.department ? ` · ${doctor.department}` : ""}
                {clinic?.name ? ` · ${clinic.name}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                className="inline-flex items-center gap-1 rounded-[20px] border border-gray-200 bg-white px-2.5 py-1 text-[0.6875rem] text-gray-600 transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                onClick={() => router.push(patientPortalRoutes.appointments)}
              >
                <CalendarDays className="h-3 w-3" /> View appointments
              </button>
              <button
                className="inline-flex items-center gap-1 rounded-[20px] border border-[var(--brand-primary)] bg-[var(--brand-primary)] px-2.5 py-1 text-[0.6875rem] text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
                onClick={() => router.push(dashboardPath)}
              >
                Go to dashboard <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-px bg-gray-100 sm:grid-cols-4 dark:bg-zinc-800">
            {bookedFacts.map((fact) => (
              <div
                key={fact.label}
                className="bg-[#fafbfc] px-[18px] py-2.5 dark:bg-zinc-900"
              >
                <p
                  className="text-[0.625rem] uppercase tracking-[1.2px] text-gray-400 dark:text-zinc-500"
                  style={{ fontWeight: 600 }}
                >
                  {fact.label}
                </p>
                <p
                  className={`mt-0.5 truncate text-[0.8125rem] ${fact.tone ?? "text-gray-900 dark:text-white"}`}
                  style={{ fontWeight: fact.tone ? 700 : 500 }}
                >
                  {fact.value}
                </p>
              </div>
            ))}
          </div>
        </motion.section>
      </PortalDesktopShell>
    );
  }

  if (lockedPrescriptionFollowUp && lockedFollowUpStatus === "blocked") {
    return (
      <PortalDesktopShell
        eyebrow="Book appointment"
        desktopOnly={false}
        showBook={false}
        contentClassName="mx-auto max-w-[680px] px-4 py-12 sm:px-7"
      >
        <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-rose-50 dark:bg-rose-900/20 flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-7 h-7 text-rose-500" />
          </div>
          <h1
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 700 }}
          >
            Follow-up Booking Unavailable
          </h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6">
            {lockedFollowUpMessage ||
              "The original prescription booking context could not be verified."}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button
              variant="outline"
              className="rounded-lg"
              onClick={() => router.push(patientPortalRoutes.prescriptions)}
            >
              Back to Prescriptions
            </Button>
            <Button
              className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg"
              onClick={() => router.push(patientPortalRoutes.appointments)}
            >
              View Appointments
            </Button>
          </div>
        </div>
      </PortalDesktopShell>
    );
  }

  if (
    lockedPrescriptionFollowUp &&
    lockedFollowUpStatus === "loading" &&
    step < minAccessibleStep
  ) {
    return (
      <PortalDesktopShell
        eyebrow="Book appointment"
        desktopOnly={false}
        showBook={false}
        contentClassName="mx-auto max-w-[680px] px-4 py-12 sm:px-7"
      >
        <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center mx-auto mb-4">
            <Loader2 className="w-7 h-7 text-[var(--brand-primary)] animate-spin" />
          </div>
          <h1
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 700 }}
          >
            Preparing Your Follow-up
          </h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400">
            Matching the original clinic, doctor, and location from your
            prescription.
          </p>
        </div>
      </PortalDesktopShell>
    );
  }

  return (
    <PortalDesktopShell
      eyebrow="Book appointment"
      desktopOnly={false}
      showBook={false}
      contentClassName="space-y-4 px-4 py-5 sm:px-6 lg:p-0"
    >
      {/* Step Indicator — the wizard's own header, since the shell's identity
          band already says who the booking is for. */}
      <div className="rounded-[14px] border border-gray-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-3">
          {step > minAccessibleStep && !bookingDone && (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 text-xs"
              onClick={() => setStep(Math.max(minAccessibleStep, step - 1))}
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back
            </Button>
          )}
          <div className="flex flex-1 items-center justify-between">
            {STEPS.map((s, i) => {
              const isCompleted = step > s.id;
              const isCurrent = step === s.id;
              return (
                <div key={s.id} className="flex items-center flex-1">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs shrink-0 transition-colors ${
                        isCompleted
                          ? "bg-emerald-500 text-white"
                          : isCurrent
                            ? "bg-[var(--brand-primary)] text-white ring-2 ring-[var(--brand-primary)]/30"
                            : "bg-gray-100 dark:bg-zinc-800 text-gray-400"
                      }`}
                      style={{ fontWeight: 600 }}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <s.icon className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <span
                      className={`text-[0.6875rem] hidden sm:block ${
                        isCurrent
                          ? "text-[var(--brand-primary)]"
                          : isCompleted
                            ? "text-emerald-600"
                            : "text-gray-400"
                      }`}
                      style={{
                        fontWeight: isCurrent || isCompleted ? 600 : 400,
                      }}
                    >
                      {s.label}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <div
                      className={`flex-1 h-px mx-2 ${isCompleted ? "bg-emerald-300 dark:bg-emerald-600" : "bg-gray-200 dark:bg-zinc-700"}`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Step Content */}
      <AnimatePresence mode="wait">
        {/* ── STEP 1: Select Clinic ── */}
        {step === 1 && (
          <motion.div
            key="s1"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <PortalSearch
              value={search}
              onChange={setSearch}
              placeholder="Search by clinic name, location, or specialty…"
              className="w-full sm:w-96"
            />

            {loadingClinics && (
              <div className="text-xs text-gray-500">Loading clinics...</div>
            )}

            {!hasClinics && (
              <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-10 text-center">
                <Building2 className="w-10 h-10 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  No bookable clinics available right now
                </p>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                  Active clinics that support patient booking will appear here.
                </p>
              </div>
            )}

            {hasClinics && filteredClinics.length === 0 && (
              <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-10 text-center">
                <Search className="w-10 h-10 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  No clinics match your search
                </p>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredClinics.map((c, i) => {
                const isSelected = selectedClinic === c.id;
                return (
                  <motion.div
                    key={c.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className={`group bg-white dark:bg-zinc-900 rounded-[14px] border p-4 cursor-pointer transition-all hover:shadow-md ${
                      isSelected
                        ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20 shadow-md"
                        : "border-gray-200 dark:border-zinc-800 hover:border-gray-300"
                    }`}
                    onClick={() => {
                      setSelectedClinic(c.id);
                      setSelectedDoctor("");
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-xl bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                        <span
                          className="text-sm text-[var(--brand-primary)]"
                          style={{ fontWeight: 700 }}
                        >
                          {c.logo}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h3
                            className="text-sm text-gray-900 dark:text-white truncate"
                            style={{ fontWeight: 600 }}
                          >
                            {c.name}
                          </h3>
                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                          )}
                        </div>
                        <p className="text-[0.6875rem] text-gray-500 mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 shrink-0" />{" "}
                          <span className="truncate">{c.address}</span>
                        </p>
                        {(c.rating !== null || c.doctors !== null) && (
                          <div className="flex items-center gap-3 mt-2">
                            {c.rating !== null && (
                              <span className="flex items-center gap-1 text-[0.6875rem]">
                                <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                                <span
                                  className="text-gray-800 dark:text-zinc-200"
                                  style={{ fontWeight: 600 }}
                                >
                                  {c.rating}
                                </span>
                              </span>
                            )}
                            {c.doctors !== null && (
                              <span className="text-[0.6875rem] text-gray-400">
                                {c.doctors} doctors
                              </span>
                            )}
                          </div>
                        )}
                        {c.specialties.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {c.specialties.slice(0, 3).map((s) => (
                              <span
                                key={s}
                                className="text-[0.625rem] px-1.5 py-0.5 bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400 rounded"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg"
                disabled={!canNext()}
                onClick={() => setStep(2)}
              >
                Select Doctor <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </motion.div>
        )}

        {/* ── STEP 2: Select Doctor ── */}
        {step === 2 && (
          <motion.div
            key="s2"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
              <Building2 className="w-3.5 h-3.5" />
              <span style={{ fontWeight: 500 }}>{clinic?.name}</span>
              <span className="text-gray-300">&middot;</span>
              <span>{filteredDoctors.length} doctors available</span>
            </div>
            {loadingDoctors && (
              <div className="text-xs text-gray-500">Loading doctors...</div>
            )}

            {!hasDoctorsInSelectedClinic && (
              <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-10 text-center">
                <Stethoscope className="w-10 h-10 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  No doctors are available for this clinic yet
                </p>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                  Try another clinic or check back after the clinic schedules
                  are synced.
                </p>
              </div>
            )}

            <div className="grid gap-3 lg:grid-cols-2">
              {filteredDoctors.map((d, i) => {
                const isSelected = selectedDoctor === d.id;
                const feeRange = doctorFeeRange(d);
                return (
                  <motion.div
                    key={d.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className={`bg-white dark:bg-zinc-900 rounded-[14px] border p-4 cursor-pointer transition-all hover:shadow-md ${
                      isSelected
                        ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20 shadow-md"
                        : "border-gray-200 dark:border-zinc-800 hover:border-gray-300"
                    }`}
                    onClick={() => setSelectedDoctor(d.id)}
                  >
                    <div className="flex items-center gap-4">
                      <Avatar className="w-12 h-12">
                        <AvatarFallback
                          className="text-white text-xs"
                          style={{
                            backgroundColor: "var(--brand-primary)",
                            fontWeight: 600,
                          }}
                        >
                          {toDoctorInitials(d.fullName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <p
                            className="text-sm text-gray-900 dark:text-white"
                            style={{ fontWeight: 600 }}
                          >
                            {d.fullName}
                          </p>
                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-gray-500">
                          {d.department}
                          {d.experience > 0 ? ` · ${d.experience} yrs exp` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 mt-1.5">
                          {d.experience > 0 && (
                            <span className="flex items-center gap-1 text-[0.6875rem]">
                              <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                              <span
                                className="text-gray-800 dark:text-zinc-200"
                                style={{ fontWeight: 500 }}
                              >
                                {d.experience} yrs
                              </span>
                            </span>
                          )}
                          {d.languages.length > 0 && (
                            <span className="text-[0.6875rem] text-gray-400">
                              {d.languages.join(", ")}
                            </span>
                          )}
                          {d.videoConsult && (
                            <Badge
                              variant="outline"
                              className="text-[0.625rem] border-purple-200 text-purple-600 bg-purple-50 dark:bg-purple-900/20 dark:border-purple-800"
                            >
                              <Video className="w-3 h-3 mr-0.5" /> Video
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className="text-lg text-gray-900 dark:text-white"
                          style={{ fontWeight: 700 }}
                        >
                          {feeRange.min === feeRange.max
                            ? formatClinicAmount(feeRange.min)
                            : `${formatClinicAmount(feeRange.min)} – ${formatClinicAmount(feeRange.max)}`}
                        </p>
                        <p className="text-[0.625rem] text-gray-400">
                          per visit
                        </p>
                      </div>
                    </div>
                    {isSelected && d.consultationTypes.length > 1 && (
                      <div
                        className="mt-4 border-t border-gray-100 dark:border-zinc-800 pt-3"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <p
                          className="text-xs text-gray-700 dark:text-zinc-300 mb-2"
                          style={{ fontWeight: 600 }}
                        >
                          Which consultation do you need?
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {d.consultationTypes.map((type) => {
                            const isChosen = consultationTypeId === type.id;
                            return (
                              <button
                                key={type.id}
                                type="button"
                                aria-pressed={isChosen}
                                onClick={() => setConsultationTypeId(type.id)}
                                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-all ${
                                  isChosen
                                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-1 ring-[var(--brand-primary)]/30"
                                    : "border-gray-200 dark:border-zinc-700 hover:border-gray-300"
                                }`}
                              >
                                <span className="min-w-0">
                                  <span
                                    className="block truncate text-xs text-gray-900 dark:text-white"
                                    style={{ fontWeight: 600 }}
                                  >
                                    {type.name}
                                  </span>
                                  {type.durationMinutes > 0 && (
                                    <span className="text-[0.6875rem] text-gray-500">
                                      {type.durationMinutes} min
                                    </span>
                                  )}
                                </span>
                                <span
                                  className="shrink-0 text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 700 }}
                                >
                                  {formatClinicAmount(type.amount)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>

            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                className="rounded-lg"
                onClick={() => setStep(1)}
              >
                <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
              </Button>
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg"
                disabled={!canNext()}
                onClick={() => setStep(3)}
              >
                Choose Type <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </motion.div>
        )}

        {/* ── STEP 3: Appointment Type ── */}
        {step === 3 && (
          <motion.div
            key="s3"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              Booking with{" "}
              <span
                className="text-gray-800 dark:text-zinc-200"
                style={{ fontWeight: 600 }}
              >
                {doctor?.fullName}
              </span>{" "}
              at {clinic?.name}
            </div>

            {isLockedFollowUpReady && (
              <div className="bg-[var(--brand-primary)]/[0.04] border border-[var(--brand-primary)]/15 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Lock className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span
                    className="text-xs text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Follow-up Locked From Prescription
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Clinic, doctor, and location are locked to the original
                  prescription to avoid booking the wrong hospital or doctor.
                </p>
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-3">
              {APPOINTMENT_TYPES.map((type) => {
                const isSelected = appointmentType === type.id;
                const isDisabled =
                  type.id === "video" && doctor && !doctor.videoConsult;
                return (
                  <button
                    key={type.id}
                    disabled={!!isDisabled}
                    className={`relative p-5 rounded-xl border text-left transition-all ${
                      isDisabled
                        ? "opacity-40 cursor-not-allowed border-gray-200 dark:border-zinc-800"
                        : isSelected
                          ? type.activeClass
                          : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 hover:shadow-md bg-white dark:bg-zinc-900"
                    }`}
                    onClick={() => !isDisabled && setAppointmentType(type.id)}
                  >
                    {isSelected && (
                      <CheckCircle2
                        className={`absolute top-3 right-3 w-5 h-5 ${type.color}`}
                      />
                    )}
                    <div
                      className={`w-10 h-10 rounded-lg ${type.bg} flex items-center justify-center mb-3`}
                    >
                      <type.icon className={`w-5 h-5 ${type.color}`} />
                    </div>
                    <p
                      className="text-sm text-gray-900 dark:text-white mb-0.5"
                      style={{ fontWeight: 600 }}
                    >
                      {type.label}
                    </p>
                    <p className="text-xs text-gray-500">{type.desc}</p>
                    {isDisabled && (
                      <p className="text-[0.625rem] text-red-400 mt-1">
                        Not available for this doctor
                      </p>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between">
              <div>
                {!isLockedFollowUpReady && (
                  <Button
                    variant="outline"
                    className="rounded-lg"
                    onClick={() => setStep(2)}
                  >
                    <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
                  </Button>
                )}
              </div>
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg"
                disabled={!canNext()}
                onClick={() => setStep(4)}
              >
                Pick Time <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </motion.div>
        )}

        {/* ── STEP 4: Date & Time ── */}
        {step === 4 && (
          <motion.div
            key="s4"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-4">
              <div className="flex items-center gap-2 mb-3">
                <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
                <span
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {isLockedFollowUpReady
                    ? "Follow-up Location"
                    : "Select Location"}
                </span>
                {isLockedFollowUpReady && (
                  <Badge
                    variant="outline"
                    className="text-[0.625rem] border-[var(--brand-primary)]/20 text-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ml-auto"
                  >
                    Locked
                  </Badge>
                )}
              </div>
              {isLockedFollowUpReady && selectedLocation ? (
                <div className="rounded-xl border border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/5 p-4">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {selectedLocation.branchName}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {selectedLocation.departmentName}
                  </p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {selectedDoctorLocations.map((location) => {
                    const isSelected = selectedLocationId === location.branchId;
                    return (
                      <button
                        key={location.branchId}
                        type="button"
                        className={`rounded-xl border p-4 text-left transition-all ${
                          isSelected
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/20"
                            : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 bg-white dark:bg-zinc-900"
                        }`}
                        onClick={() => setSelectedLocationId(location.branchId)}
                      >
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {location.branchName}
                        </p>
                        <p className="text-xs text-gray-500 mt-1">
                          {location.departmentName}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="grid md:grid-cols-[auto_1fr] gap-5">
              {/* Calendar */}
              <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-3 self-start">
                <Calendar
                  mode="single"
                  month={visibleMonth}
                  onMonthChange={setVisibleMonth}
                  selected={selectedDate}
                  onSelect={(d) => {
                    setSelectedDate(d);
                    setSelectedSlot("");
                  }}
                  disabled={selectedLocation ? disabledDays : () => true}
                  className="rounded-xl"
                  classNames={PORTAL_CALENDAR_CLASSNAMES}
                />
                {selectedLocation && loadingAvailableDates && (
                  <p className="px-3 pb-2 text-[0.6875rem] text-gray-400">
                    Checking available dates...
                  </p>
                )}
              </div>

              {/* Slots */}
              <div>
                {!selectedLocation ? (
                  <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-10 flex flex-col items-center justify-center text-center">
                    <MapPin className="w-10 h-10 text-gray-200 dark:text-zinc-700 mb-3" />
                    <p className="text-sm text-gray-500">
                      Select a location to view the calendar and slots
                    </p>
                  </div>
                ) : !selectedDate ? (
                  <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-10 flex flex-col items-center justify-center text-center">
                    <CalendarIcon className="w-10 h-10 text-gray-200 dark:text-zinc-700 mb-3" />
                    <p className="text-sm text-gray-500">
                      {availableDateKeys.size > 0
                        ? "Select an available date to view slots"
                        : "No available dates for this month"}
                    </p>
                  </div>
                ) : (
                  <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h3
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {selectedDate.toLocaleDateString("en-IN", {
                          weekday: "long",
                          day: "2-digit",
                          month: "short",
                        })}
                      </h3>
                      <span className="text-[0.6875rem] text-gray-400">
                        {availableSlots.length} slots
                      </span>
                    </div>
                    {loadingSlots && (
                      <div className="text-xs text-gray-500 mb-3">
                        Loading available slots...
                      </div>
                    )}

                    <div className="mb-3">
                      <p
                        className="text-[0.625rem] text-gray-400 uppercase tracking-wider mb-2"
                        style={{ fontWeight: 600 }}
                      >
                        Morning
                      </p>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {morningSlots.map((slot) => (
                          <button
                            key={`${slot.scheduleSessionId}-${slot.startTime}`}
                            disabled={!slot.isAvailable}
                            className={portalSlotClass(
                              slot,
                              selectedSlot === slot.startTime,
                            )}
                            style={{
                              fontWeight:
                                selectedSlot === slot.startTime ? 600 : 500,
                            }}
                            onClick={() => setSelectedSlot(slot.startTime)}
                          >
                            {toDisplayTime(slot.startTime)}
                            <PortalSlotNote slot={slot} />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p
                        className="text-[0.625rem] text-gray-400 uppercase tracking-wider mb-2"
                        style={{ fontWeight: 600 }}
                      >
                        Afternoon
                      </p>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {afternoonSlots.map((slot) => (
                          <button
                            key={`${slot.scheduleSessionId}-${slot.startTime}`}
                            disabled={!slot.isAvailable}
                            className={portalSlotClass(
                              slot,
                              selectedSlot === slot.startTime,
                            )}
                            style={{
                              fontWeight:
                                selectedSlot === slot.startTime ? 600 : 500,
                            }}
                            onClick={() => setSelectedSlot(slot.startTime)}
                          >
                            {toDisplayTime(slot.startTime)}
                            <PortalSlotNote slot={slot} />
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Optional Notes */}
                    <div className="mt-4 pt-3 border-t border-gray-100 dark:border-zinc-800">
                      <label className="text-[0.6875rem] font-medium text-gray-400 mb-1.5 block">
                        Notes for Doctor (optional)
                      </label>
                      <textarea
                        className="w-full h-16 rounded-lg bg-gray-50 dark:bg-zinc-800/50 border border-gray-200 dark:border-zinc-700 text-xs text-gray-700 dark:text-zinc-300 p-2.5 resize-none placeholder:text-gray-400"
                        placeholder="Describe your symptoms or reason for visit..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between mt-4">
                  <Button
                    variant="outline"
                    className="rounded-lg"
                    onClick={() => setStep(3)}
                  >
                    <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
                  </Button>
                  <Button
                    className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg"
                    disabled={!selectedLocation || !canNext()}
                    onClick={() => setStep(5)}
                  >
                    Review Booking <ArrowRight className="w-4 h-4 ml-1.5" />
                  </Button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* ── STEP 5: Review & Confirm ── */}
        {step === 5 && (
          <motion.div
            key="s5"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <div className="grid md:grid-cols-[1fr_340px] gap-5">
              {/* Left: Booking Details */}
              <div className="space-y-4">
                {/* Patient Info (auto-filled) */}
                <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <User className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span
                      className="text-xs text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Patient Details
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[0.625rem] border-emerald-200 text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 ml-auto"
                    >
                      Auto-filled
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <p className="text-gray-400 mb-0.5">Full Name</p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.name}
                      </p>
                    </div>
                    <div>
                      <p className="text-gray-400 mb-0.5">Phone</p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.phone}
                      </p>
                    </div>
                    <div>
                      <p className="text-gray-400 mb-0.5">Email</p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.email}
                      </p>
                    </div>
                    <div>
                      <p className="text-gray-400 mb-0.5">Age / Gender</p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.age} yrs / {patient.gender}
                      </p>
                    </div>
                    <div>
                      <p className="text-gray-400 mb-0.5">Blood Group</p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.bloodGroup}
                      </p>
                    </div>
                    <div>
                      <p className="text-gray-400 mb-0.5">Allergies</p>
                      <div className="flex gap-1">
                        {patient.allergies.map((a) => (
                          <span
                            key={a}
                            className="text-[0.625rem] px-1.5 py-0.5 bg-red-50 dark:bg-red-900/20 text-red-500 rounded"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Appointment Details */}
                <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <CalendarIcon className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span
                      className="text-xs text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Appointment Details
                    </span>
                  </div>
                  <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-[var(--brand-primary)]/[0.04] border border-[var(--brand-primary)]/10">
                    <Avatar className="w-11 h-11">
                      <AvatarFallback
                        className="text-white text-xs"
                        style={{
                          backgroundColor: "var(--brand-primary)",
                          fontWeight: 600,
                        }}
                      >
                        {toDoctorInitials(doctor?.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {doctor?.fullName}
                      </p>
                      <p className="text-xs text-gray-500">
                        {doctor?.department} &middot; {clinic?.name}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-lg p-3">
                      <p className="text-gray-400 mb-0.5 flex items-center gap-1">
                        <CalendarIcon className="w-3 h-3" /> Date
                      </p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {selectedDate?.toLocaleDateString("en-IN", {
                          weekday: "short",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-lg p-3">
                      <p className="text-gray-400 mb-0.5 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Time
                      </p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {toDisplayTime(selectedSlot)}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-lg p-3 col-span-2">
                      <p className="text-gray-400 mb-0.5 flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> Location
                      </p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {selectedLocation?.branchName ?? "Select a location"}
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        {selectedLocation?.departmentName ??
                          toDoctorDepartmentLabel(doctor)}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-lg p-3 col-span-2">
                      <p className="text-gray-400 mb-0.5 flex items-center gap-1">
                        {appointmentTypeData && (
                          <appointmentTypeData.icon className="w-3 h-3" />
                        )}{" "}
                        Type
                      </p>
                      <p
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {appointmentTypeData?.label}
                      </p>
                    </div>
                    {notes && (
                      <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-lg p-3 col-span-2">
                        <p className="text-gray-400 mb-0.5">Notes</p>
                        <p className="text-gray-700 dark:text-zinc-300">
                          {notes}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Payment Summary */}
              <div className="space-y-4">
                <div className="bg-white dark:bg-zinc-900 rounded-[14px] border border-gray-200 dark:border-zinc-800 p-4 sticky top-36">
                  <div className="flex items-center gap-2 mb-4">
                    <CreditCard className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span
                      className="text-xs text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Payment Summary
                    </span>
                  </div>

                  <div className="space-y-2 mb-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-500">
                        {selectedConsultationType
                          ? selectedConsultationType.name
                          : "Consultation Fee"}
                      </span>
                      <span
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {formatClinicAmount(totalFee)}
                      </span>
                    </div>
                    <div className="border-t border-gray-100 dark:border-zinc-800 pt-2 flex items-center justify-between">
                      <span
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 700 }}
                      >
                        Total
                      </span>
                      <span
                        className="text-lg text-[var(--brand-primary)]"
                        style={{ fontWeight: 700 }}
                      >
                        {formatClinicAmount(grandTotal)}
                      </span>
                    </div>
                  </div>

                  {/* Insurance note */}
                  {patient.insuranceProvider && (
                    <div className="bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-800/30 rounded-lg p-3 mb-4 flex items-start gap-2">
                      <Shield className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                      <div>
                        <p
                          className="text-[0.6875rem] text-emerald-700 dark:text-emerald-400"
                          style={{ fontWeight: 500 }}
                        >
                          Insurance: {patient.insuranceProvider}
                        </p>
                        <p className="text-[0.625rem] text-emerald-600/70 dark:text-emerald-500/60">
                          Policy #{patient.policyNumber} &middot; Claim
                          eligibility will be verified
                        </p>
                      </div>
                    </div>
                  )}

                  <Button
                    variant="outline"
                    className="w-full rounded-lg mb-3"
                    onClick={() => setStep(4)}
                    disabled={paymentProcessing}
                  >
                    <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
                  </Button>

                  <Button
                    className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white h-11 text-sm rounded-lg shadow-lg shadow-[var(--brand-primary)]/20"
                    disabled={
                      paymentProcessing ||
                      !selectedLocation?.branchId ||
                      !selectedLocation?.departmentId
                    }
                    onClick={handleConfirm}
                  >
                    {paymentProcessing ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Processing
                        Payment...
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <CreditCard className="w-4 h-4" /> Pay{" "}
                        {formatClinicAmount(grandTotal)} & Confirm
                      </span>
                    )}
                  </Button>

                  <div className="flex items-center justify-center gap-2 mt-3 text-[0.625rem] text-gray-400">
                    <Shield className="w-3 h-3" /> Secured by Razorpay
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </PortalDesktopShell>
  );
}
