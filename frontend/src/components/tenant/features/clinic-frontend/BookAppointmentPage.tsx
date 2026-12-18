"use client";

// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Clock,
  CheckCircle2,
  Mail,
  Stethoscope,
  CreditCard,
  Shield,
  Loader2,
  Phone,
  MapPin,
  Video,
  User,
  FileText,
  Check,
  Download,
  ListChecks,
  PackageCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Calendar } from "@/components/ui/calendar";
import { toast } from "sonner";
import { useClinicPublic } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import { formatCurrencyAmount } from "@/lib/currency-format";
import {
  formatPhoneForInput,
  getPhoneCurrency,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import {
  ensureDoctorDisplayName,
  getPublicDoctorProfile,
  type PublicDoctorDetail,
  type PublicDoctorListItem,
} from "@/services/clinic-public.service";
import {
  cancelPatientAppointment,
  createPatientBooking,
  createPatientBookingPaymentOrder,
  checkPatientInvoicePayment,
  isPatientInvoiceSettled,
  createPatientProcedureBooking,
  getPatientBookingAvailability,
  getPatientBookingDoctors,
  getPatientBookingProcedureCatalog,
  getPatientBookingProcedurePackages,
  getPatientInvoicePdfUrl,
  updatePatientPortalProfile,
  verifyPatientBookingPayment,
  type PatientBookingDoctorMeta,
  type PatientProcedureBookingOption,
} from "@/services/patient-portal.service";
import {
  registerPatientWithOtp,
  verifyPatientRegistrationOtp,
} from "@/services/patient-auth.service";
import {
  BookingPaymentFlowError,
  launchRazorpayCheckout,
  runPatientBookingPaymentFlow,
} from "@/components/tenant/features/clinic-frontend/booking-payment.helpers";
import { buildBookingSlotSections } from "@/components/tenant/features/clinic-frontend/booking-slots.helpers";
import { displayRef } from "@/lib/display-ref";
const dayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const PUBLIC_BOOKING_DRAFT_KEY = "klinivate.publicBookingDraft.v1";

type BookingHashStage =
  | "booking"
  | "schedule"
  | "details"
  | "review"
  | "success";

function bookingStageFromHash(hash: string): BookingHashStage | null {
  switch (hash.toLowerCase()) {
    case "#auth":
    case "#details":
      return "details";
    case "#booking":
      return "booking";
    case "#schedule":
      return "schedule";
    case "#review":
      return "review";
    case "#success":
      return "success";
    default:
      return null;
  }
}

/*
 * Screen -> URL stage. Identity is screen 3 and the first stage, ahead of the
 * 4-6 appointment screens, so this is not a descending chain of `>=`: screen 3
 * is named on its own.
 */
function hashForBookingStep(step: number): string {
  if (step >= 9) return "#success";
  if (step >= 8) return "#review";
  if (step === 3) return "#details";
  if (step === 7) return "#schedule";
  return "#booking";
}

function coerceBookingStep(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 8 ? parsed : null;
}

function draftString(draft: Record<string, unknown>, key: string): string {
  const value = draft[key];
  return typeof value === "string" ? value : "";
}

/*
 * How far a restored draft may jump back in.
 *
 * Read in the order the visitor walks: who they are first (with a verified
 * email), then what they picked about the appointment, then the slot. The
 * earliest unfinished screen is as far as the draft can return to.
 */
function maxRestorableStepFromDraft(draft: Record<string, unknown>): number {
  if (
    !draftString(draft, "patientName") ||
    !draftString(draft, "patientPhone") ||
    !draftString(draft, "patientGender") ||
    !draftString(draft, "email") ||
    !draftString(draft, "patientChallengeId")
  ) {
    return 3;
  }
  const appointmentType = draftString(draft, "appointmentType");
  const selectedProcedureOptionId = draftString(
    draft,
    "selectedProcedureOptionId",
  );
  if (!appointmentType) return 5;
  if (isProcedureBookingType(appointmentType) && !selectedProcedureOptionId) {
    return 5;
  }
  if (!draftString(draft, "selectedDoctor")) return 6;
  if (
    !draftString(draft, "selectedDate") ||
    !draftString(draft, "selectedSlot")
  ) {
    return 7;
  }
  return 8;
}

function requestedStepFromHash(
  hash: string,
  draftStep: number | null,
): number | null {
  const stage = bookingStageFromHash(hash);
  if (!stage) return null;
  if (stage === "details") return 3;
  if (stage === "booking") {
    /*
     * The FIRST screen of the appointment group, not the second.
     *
     * This defaulted to 5 back when the flow always walked 3 -> 4 -> 5 and the
     * location screen could only be reached on the way past. Entering on
     * `#booking` is now how the page opens, so defaulting past 4 skipped the
     * branch choice outright at a clinic with more than one. A single-branch
     * clinic still moves straight on: the effect that watches
     * `shouldShowLocationStep` advances it once the doctor list has loaded.
     */
    return draftStep && draftStep >= 4 && draftStep <= 6 ? draftStep : 4;
  }
  if (stage === "schedule") return 7;
  if (stage === "review") return 8;
  return 9;
}

function isUnauthorizedError(error: unknown): boolean {
  return error instanceof Error && /unauthorized|401/i.test(error.message);
}

function toDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatAppointmentTime(value: string): string {
  if (!value) {
    return "";
  }

  const [hoursRaw, minutes = "00"] = value.split(":");
  const hours = Number.parseInt(hoursRaw, 10);
  if (!Number.isFinite(hours)) {
    return value;
  }

  const period = hours >= 12 ? "PM" : "AM";
  const hours12 = hours > 12 ? hours - 12 : hours === 0 ? 12 : hours;
  return `${hours12}:${minutes} ${period}`;
}

/**
 * The inverse of `calculateAgeFromDateOfBirth`, for the age field.
 *
 * The patient record stores a date of birth; this form asks for an age, which
 * is what a booking form can reasonably ask for. Without this the age was
 * collected, validated, required — and then dropped on the floor, because the
 * profile update only ever sent name, phone and gender.
 *
 * The day and month are not known and are not guessed at: the date is pinned to
 * today's, so it reads back as exactly the age that was entered and no more
 * precision is implied than the patient gave.
 */
function dateOfBirthFromAge(value: string): string | undefined {
  const age = Number.parseInt(value, 10);
  if (!Number.isInteger(age) || age < 0 || age > 130) {
    return undefined;
  }

  const now = new Date();
  const birthYear = now.getFullYear() - age;
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${birthYear}-${month}-${day}`;
}

function calculateAgeFromDateOfBirth(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const now = new Date();
  let age = now.getFullYear() - date.getFullYear();
  const monthDiff = now.getMonth() - date.getMonth();
  const dayDiff = now.getDate() - date.getDate();

  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    age -= 1;
  }

  return age > 0 ? String(age) : "";
}

function doctorAvatar(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function createBookingReference(): string {
  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `booking-${Date.now()}`;
  return `BK-${randomId.slice(-12).toUpperCase()}`;
}

function isProcedureBookingType(appointmentType: string): boolean {
  return (
    appointmentType === "catalog-procedure" ||
    appointmentType === "procedure-package"
  );
}

function visitTypeFromAppointmentType(
  appointmentType: string,
  selectedProcedureOption?: PatientProcedureBookingOption | null,
): string | undefined {
  if (isProcedureBookingType(appointmentType)) {
    return selectedProcedureOption?.visitType;
  }

  if (appointmentType === "in-person") {
    return "OPD";
  }

  if (appointmentType === "phone" || appointmentType === "video") {
    return "Teleconsultation";
  }

  return undefined;
}

function scheduleVisitTypeFromAppointmentType(
  appointmentType: string,
  selectedProcedureOption?: PatientProcedureBookingOption | null,
): string | undefined {
  if (isProcedureBookingType(appointmentType)) {
    return selectedProcedureOption ? "OPD" : undefined;
  }

  return visitTypeFromAppointmentType(appointmentType, selectedProcedureOption);
}

function toBookingDisplayDoctor(
  doctor: PatientBookingDoctorMeta,
  publicDoctor?: PublicDoctorListItem,
): PublicDoctorListItem {
  const name = publicDoctor?.name || doctor.fullName;

  return {
    id: doctor.id,
    name,
    avatar: publicDoctor?.avatar || doctorAvatar(name),
    specialization:
      publicDoctor?.specialization ||
      doctor.specialization ||
      doctor.departmentName,
    department: publicDoctor?.department || doctor.departmentName,
    designation: publicDoctor?.designation || "Consultant",
    qualification: publicDoctor?.qualification || "Medical Specialist",
    experience: publicDoctor?.experience || "Experienced",
    /*
     * The booking list's fee, not the public profile's.
     *
     * `resolveConsultationFee` invoices `profile.consultationFee ?? 0`, and the
     * booking doctors endpoint maps that exact column into `fee`
     * (`AppointmentsMapper.toDoctorMeta`). The public profile is a different
     * endpoint that this page also happens to hold, and preferring it meant the
     * quote and the invoice could be read off two different rows.
     */
    consultationFee: Number.isFinite(doctor.fee)
      ? doctor.fee
      : (publicDoctor?.consultationFee ?? 0),
    branch: publicDoctor?.branch || doctor.branchName,
    workingDays: publicDoctor?.workingDays || "By appointment",
    workingHours: publicDoctor?.workingHours || "Available during clinic hours",
  };
}

const APPOINTMENT_TYPES = [
  {
    id: "in-person",
    label: "Visit",
    description: "Visit the clinic for a face-to-face consultation",
    icon: MapPin,
    color: "text-[var(--brand-primary)]",
    bg: "bg-[var(--brand-primary)]/10",
    borderActive: "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/20",
  },
  {
    id: "phone",
    label: "Phone",
    description: "Consult with the doctor over a phone call",
    icon: Phone,
    color: "text-emerald-500",
    bg: "bg-emerald-500/10",
    borderActive:
      "border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/20",
  },
  {
    id: "video",
    label: "Video",
    description: "Virtual consultation via secure video call",
    icon: Video,
    color: "text-purple-500",
    bg: "bg-purple-500/10",
    borderActive: "border-purple-500 bg-purple-500/5 ring-2 ring-purple-500/20",
  },
  {
    id: "catalog-procedure",
    label: "Procedure",
    description: "Book a clinic procedure directly",
    icon: Stethoscope,
    color: "text-amber-600",
    bg: "bg-amber-500/10",
    borderActive: "border-amber-500 bg-amber-500/5 ring-2 ring-amber-500/20",
  },
  {
    id: "procedure-package",
    label: "Procedure Package",
    description: "Book a bundled procedure package",
    icon: Stethoscope,
    color: "text-amber-600",
    bg: "bg-amber-500/10",
    borderActive: "border-amber-500 bg-amber-500/5 ring-2 ring-amber-500/20",
  },
];

const CONSULTATION_APPOINTMENT_TYPES = APPOINTMENT_TYPES.filter(
  (type) =>
    type.id === "in-person" || type.id === "phone" || type.id === "video",
);

/*
 * Four steps the visitor sees, over the screens that already existed.
 *
 * The screen ids are unchanged on purpose — only the ORDER they are walked in
 * moved, so every block below still renders what it always did. The clinic
 * registers the patient first: screen 3 (name, phone, age, gender, and the
 * email verified by code, which creates the patient's account) opens the
 * booking, then the appointment, the slot, and the review that books it.
 */
const STEPS = [
  { id: 1, label: "Your details", icon: Shield, stepIds: [3] },
  { id: 2, label: "Appointment", icon: FileText, stepIds: [4, 5, 6] },
  { id: 3, label: "Date & time", icon: CalendarIcon, stepIds: [7] },
  { id: 4, label: "Review & confirm", icon: CreditCard, stepIds: [8] },
];

/** The screens in the order they are walked, before conditionals. */
const BOOKING_STEP_ORDER = [3, 4, 5, 6, 7, 8] as const;

/** The screen a new booking opens on: the patient's details. */
const FIRST_BOOKING_STEP: number = BOOKING_STEP_ORDER[0];

type BookingSlot = {
  time: string;
  startTime: string;
  endTime: string;
  type: string;
};

export function BookAppointmentPage({
  publicDoctors,
}: {
  publicDoctors: PublicDoctorListItem[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedDoctor = searchParams.get("doctor") || "";
  const shouldRestartBooking = searchParams.get("restart") === "1";
  const clinicSettings = useClinicPublic();
  const phoneCurrency = getPhoneCurrency(clinicSettings.currency);

  const [step, setStep] = useState(FIRST_BOOKING_STEP);
  // Step 1
  const [email, setEmail] = useState("");
  // Step 2
  const [patientChallengeId, setPatientChallengeId] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [otpSent, setOtpSent] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  // Step 3
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [patientGender, setPatientGender] = useState("");
  // Step 4
  const [appointmentType, setAppointmentType] = useState("");
  const [procedureCatalogOptions, setProcedureCatalogOptions] = useState<
    PatientProcedureBookingOption[]
  >([]);
  const [procedurePackageOptions, setProcedurePackageOptions] = useState<
    PatientProcedureBookingOption[]
  >([]);
  const [procedureFilter, setProcedureFilter] = useState<
    "all" | "catalog" | "package"
  >("all");
  const [selectedProcedureOptionId, setSelectedProcedureOptionId] =
    useState("");
  const [loadingProcedureOptions, setLoadingProcedureOptions] = useState(false);
  // Step 5
  const [effectivePreselectedDoctor, setEffectivePreselectedDoctor] =
    useState(preselectedDoctor);
  const [selectedDoctor, setSelectedDoctor] = useState(preselectedDoctor);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [bookingDoctors, setBookingDoctors] = useState<
    PatientBookingDoctorMeta[]
  >([]);
  const [bookableDoctorsLoaded, setBookableDoctorsLoaded] = useState(false);
  // Step 6
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [notes, setNotes] = useState("");
  const [availableSlots, setAvailableSlots] = useState<BookingSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [doctorDetails, setDoctorDetails] = useState<
    Record<string, PublicDoctorDetail>
  >({});
  // Step 7
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [, setPaymentDone] = useState(false);
  const [, setPaymentMethod] = useState("upi");
  const [bookingId, setBookingId] = useState(() => createBookingReference());
  const [pendingPaymentBooking, setPendingPaymentBooking] = useState<{
    appointmentId: string;
    invoiceId: string | null;
  } | null>(null);
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const restoredBookingDataRef = useRef(false);

  const bookingDisplayDoctors = useMemo(
    () =>
      bookingDoctors.map((bookingDoctor) =>
        toBookingDisplayDoctor(
          bookingDoctor,
          publicDoctors.find((doctor) => doctor.id === bookingDoctor.id),
        ),
      ),
    [bookingDoctors, publicDoctors],
  );
  const selectedBookingDoctor = bookingDoctors.find(
    (doctor) => doctor.id === selectedDoctor,
  );
  const allBookingLocations = useMemo(() => {
    const locations = new Map<
      string,
      PatientBookingDoctorMeta["locations"][number]
    >();
    bookingDoctors.forEach((bookingDoctor) => {
      bookingDoctor.locations.forEach((location) => {
        if (!locations.has(location.branchId)) {
          locations.set(location.branchId, location);
        }
      });
    });
    return Array.from(locations.values());
  }, [bookingDoctors]);
  const selectedBookingLocations = selectedBookingDoctor?.locations ?? [];
  const selectedBookingLocation =
    selectedBookingLocations.find(
      (location) => location.branchId === selectedLocationId,
    ) ??
    allBookingLocations.find(
      (location) => location.branchId === selectedLocationId,
    ) ??
    null;
  const shouldShowLocationStep =
    !bookableDoctorsLoaded || allBookingLocations.length > 1;
  const hasSelectedBookingLocation = allBookingLocations.some(
    (location) => location.branchId === selectedLocationId,
  );
  const locationFilteredBookingDoctors = hasSelectedBookingLocation
    ? bookingDoctors.filter((bookingDoctor) =>
        bookingDoctor.locations.some(
          (location) => location.branchId === selectedLocationId,
        ),
      )
    : bookingDoctors;
  const locationFilteredDoctorIds = new Set(
    locationFilteredBookingDoctors.map((bookingDoctor) => bookingDoctor.id),
  );
  const visibleBookingDisplayDoctors = bookingDisplayDoctors.filter((doctor) =>
    locationFilteredDoctorIds.has(doctor.id),
  );
  const allProcedureOptions = [
    ...procedureCatalogOptions,
    ...procedurePackageOptions,
  ];
  const filteredProcedureOptions = allProcedureOptions.filter((option) =>
    procedureFilter === "all" ? true : option.bookingType === procedureFilter,
  );
  const selectedProcedureOption =
    allProcedureOptions.find(
      (option) => option.id === selectedProcedureOptionId,
    ) ?? null;
  const slotSections = useMemo(
    () => buildBookingSlotSections(availableSlots),
    [availableSlots],
  );
  const doctorBase =
    bookingDisplayDoctors.find((doctor) => doctor.id === selectedDoctor) ||
    publicDoctors.find((doctor) => doctor.id === selectedDoctor) ||
    null;
  const doctor = doctorBase
    ? {
        ...doctorBase,
        ...(doctorDetails[selectedDoctor] || {}),
      }
    : null;

  useEffect(() => {
    if (resendTimer > 0) {
      const t = setTimeout(() => setResendTimer(resendTimer - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendTimer]);

  const availableDays = useMemo(() => {
    const visitType = scheduleVisitTypeFromAppointmentType(
      appointmentType,
      selectedProcedureOption,
    );
    if (!doctor?.scheduleSessions?.length) {
      return new Set<string>();
    }

    return new Set<string>(
      doctor.scheduleSessions
        .filter((session) => !visitType || session.type === visitType)
        .map((session) => session.day),
    );
  }, [appointmentType, doctor?.scheduleSessions, selectedProcedureOption]);

  const disabledDays = (date: Date) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date < today) return true;
    const dayName = dayNames[date.getDay()];
    return !availableDays.has(dayName);
  };

  const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

  const ensureDoctorDetail = useCallback(
    async (doctorId: string) => {
      if (!doctorId) {
        return null;
      }

      if (doctorDetails[doctorId]) {
        return doctorDetails[doctorId];
      }

      try {
        const detail = await getPublicDoctorProfile(doctorId);
        setDoctorDetails((current) => ({
          ...current,
          [doctorId]: detail,
        }));
        return detail;
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Unable to load doctor details right now.",
        );
        return null;
      }
    },
    [doctorDetails],
  );

  const resetInvalidPatientBookingSession = useCallback(() => {
    sessionStorage.removeItem(PUBLIC_BOOKING_DRAFT_KEY);
    setStep(FIRST_BOOKING_STEP);
    setPatientChallengeId("");
    setOtp(["", "", "", "", "", ""]);
    setOtpSent(false);
    setEmailVerified(false);
    setAppointmentType("");
    setSelectedProcedureOptionId("");
    setSelectedDoctor("");
    setSelectedLocationId("");
    setSelectedDate(undefined);
    setSelectedSlot("");
    setAvailableSlots([]);
    setBookingDoctors([]);
    setProcedureCatalogOptions([]);
    setProcedurePackageOptions([]);
    restoredBookingDataRef.current = false;
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}#details`,
    );
    toast.error("Please verify your email again to continue booking.");
  }, []);

  const fetchBookableDoctors = useCallback(async () => {
    if (!clinicSettings.tenantId) {
      throw new Error("Clinic booking is not available right now.");
    }

    setBookableDoctorsLoaded(false);
    try {
      /*
       * Browsed publicly, always.
       *
       * This page now asks for identity LAST, so it has to render doctors,
       * services and slots for a visitor who has not signed in. The public
       * twins resolve the clinic from the request host and answer the same
       * shape, and they work for a signed-in patient too — so there is one
       * path here rather than a branch that would only ever be exercised on
       * one side. Booking itself stays authenticated.
       */
      const doctors = await getPatientBookingDoctors(clinicSettings.tenantId, {
        publicBrowse: true,
      });
      setBookingDoctors(doctors);
      return doctors;
    } catch (error) {
      if (isUnauthorizedError(error)) {
        resetInvalidPatientBookingSession();
      }
      throw error;
    } finally {
      setBookableDoctorsLoaded(true);
    }
  }, [clinicSettings.tenantId, resetInvalidPatientBookingSession]);

  const fetchProcedureOptions = useCallback(async () => {
    if (!clinicSettings.tenantId) {
      return;
    }

    setLoadingProcedureOptions(true);
    try {
      const [catalog, packages] = await Promise.all([
        getPatientBookingProcedureCatalog(clinicSettings.tenantId, {
          publicBrowse: true,
        }),
        getPatientBookingProcedurePackages(clinicSettings.tenantId, {
          publicBrowse: true,
        }),
      ]);
      setProcedureCatalogOptions(catalog);
      setProcedurePackageOptions(packages);
    } catch (error) {
      setProcedureCatalogOptions([]);
      setProcedurePackageOptions([]);
      if (isUnauthorizedError(error)) {
        resetInvalidPatientBookingSession();
        return;
      }
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to load procedure options right now.",
      );
    } finally {
      setLoadingProcedureOptions(false);
    }
  }, [clinicSettings.tenantId, resetInvalidPatientBookingSession]);

  useEffect(() => {
    if (draftRestored || typeof window === "undefined") {
      return;
    }

    try {
      if (shouldRestartBooking) {
        sessionStorage.removeItem(PUBLIC_BOOKING_DRAFT_KEY);
        const nextParams = new URLSearchParams(window.location.search);
        nextParams.delete("restart");
        const nextQuery = nextParams.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}#auth`,
        );
      }
      const rawDraft = sessionStorage.getItem(PUBLIC_BOOKING_DRAFT_KEY);
      const draft = (rawDraft ? JSON.parse(rawDraft) : {}) as Record<
        string,
        unknown
      >;
      const draftStep = coerceBookingStep(draft.step);
      const hasLegacyStepHash = /^#step-\d+$/i.test(window.location.hash);
      const requestedStep = hasLegacyStepHash
        ? FIRST_BOOKING_STEP
        : (requestedStepFromHash(window.location.hash, draftStep) ??
          draftStep ??
          FIRST_BOOKING_STEP);
      const maxRestorableStep = maxRestorableStepFromDraft(draft);
      const restoredStep = Math.min(requestedStep, maxRestorableStep);

      if (restoredStep >= 1 && restoredStep <= 8) {
        setStep(restoredStep);
        const restoredHash = hashForBookingStep(restoredStep);
        if (window.location.hash !== restoredHash) {
          window.history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}${restoredHash}`,
          );
        }
      }
      setEmail(typeof draft.email === "string" ? draft.email : "");
      setPatientChallengeId(
        typeof draft.patientChallengeId === "string"
          ? draft.patientChallengeId
          : "",
      );
      setPatientName(
        typeof draft.patientName === "string" ? draft.patientName : "",
      );
      setPatientPhone(
        typeof draft.patientPhone === "string" ? draft.patientPhone : "",
      );
      setPatientAge(
        typeof draft.patientAge === "string" ? draft.patientAge : "",
      );
      setPatientGender(
        typeof draft.patientGender === "string" ? draft.patientGender : "",
      );
      setAppointmentType(
        typeof draft.appointmentType === "string" ? draft.appointmentType : "",
      );
      setSelectedProcedureOptionId(
        typeof draft.selectedProcedureOptionId === "string"
          ? draft.selectedProcedureOptionId
          : "",
      );
      setProcedureFilter(
        draft.procedureFilter === "catalog" ||
          draft.procedureFilter === "package"
          ? draft.procedureFilter
          : "all",
      );
      setSelectedDoctor(
        typeof draft.selectedDoctor === "string"
          ? draft.selectedDoctor
          : effectivePreselectedDoctor,
      );
      setSelectedLocationId(
        typeof draft.selectedLocationId === "string"
          ? draft.selectedLocationId
          : "",
      );
      setSelectedDate(
        typeof draft.selectedDate === "string"
          ? new Date(`${draft.selectedDate}T00:00:00`)
          : undefined,
      );
      setSelectedSlot(
        typeof draft.selectedSlot === "string" ? draft.selectedSlot : "",
      );
      setNotes(typeof draft.notes === "string" ? draft.notes : "");
    } catch {
      sessionStorage.removeItem(PUBLIC_BOOKING_DRAFT_KEY);
    } finally {
      setDraftRestored(true);
    }
  }, [draftRestored, effectivePreselectedDoctor, shouldRestartBooking]);

  useEffect(() => {
    if (!draftRestored || restoredBookingDataRef.current || step < 4) {
      return;
    }

    restoredBookingDataRef.current = true;
    void fetchProcedureOptions();
    void fetchBookableDoctors()
      .then((doctors) => {
        /*
         * A doctor preselected from a profile page may not be bookable any
         * more. This check used to live just after the OTP, which was the
         * first moment the list existed; the list now loads with the page, so
         * the check belongs here and the visitor is told before they have
         * chosen anything around it.
         */
        if (
          effectivePreselectedDoctor &&
          !doctors.some((doctor) => doctor.id === effectivePreselectedDoctor)
        ) {
          setSelectedDoctor("");
          setEffectivePreselectedDoctor("");
          toast.error(
            "The selected doctor is no longer available for booking. Please choose another doctor.",
          );
        }
      })
      .catch((error) => {
        if (isUnauthorizedError(error)) {
          return;
        }
        restoredBookingDataRef.current = false;
      });
  }, [
    draftRestored,
    effectivePreselectedDoctor,
    fetchBookableDoctors,
    fetchProcedureOptions,
    step,
  ]);

  useEffect(() => {
    if (!draftRestored || typeof window === "undefined") {
      return;
    }

    const hash = hashForBookingStep(step);
    const nextUrl = `${window.location.pathname}${window.location.search}${hash}`;
    window.history.replaceState(null, "", nextUrl);

    // A finished booking leaves no draft: saving one here would bring its
    // note, doctor and slot back into the next booking.
    if (step >= 9) {
      sessionStorage.removeItem(PUBLIC_BOOKING_DRAFT_KEY);
      return;
    }

    sessionStorage.setItem(
      PUBLIC_BOOKING_DRAFT_KEY,
      JSON.stringify({
        step,
        email,
        patientChallengeId,
        patientName,
        patientPhone,
        patientAge,
        patientGender,
        appointmentType,
        selectedProcedureOptionId,
        procedureFilter,
        selectedDoctor,
        selectedLocationId,
        selectedDate: selectedDate ? toDateOnly(selectedDate) : "",
        selectedSlot,
        notes,
      }),
    );
  }, [
    appointmentType,
    draftRestored,
    email,
    notes,
    patientAge,
    patientChallengeId,
    patientGender,
    patientName,
    patientPhone,
    procedureFilter,
    selectedDate,
    selectedDoctor,
    selectedLocationId,
    selectedProcedureOptionId,
    selectedSlot,
    step,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const handleHashChange = () => {
      const draft = {
        email,
        patientChallengeId,
        patientName,
        patientPhone,
        patientGender,
        appointmentType,
        selectedProcedureOptionId,
        selectedDoctor,
        selectedDate: selectedDate ? toDateOnly(selectedDate) : "",
        selectedSlot,
      };
      const requestedStep = /^#step-\d+$/i.test(window.location.hash)
        ? FIRST_BOOKING_STEP
        : requestedStepFromHash(window.location.hash, step);
      if (requestedStep) {
        const nextStep = Math.min(
          requestedStep,
          maxRestorableStepFromDraft(draft),
        );
        setStep(nextStep);
        const nextHash = hashForBookingStep(nextStep);
        if (window.location.hash !== nextHash) {
          window.history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}${nextHash}`,
          );
        }
      }
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [
    appointmentType,
    email,
    patientChallengeId,
    patientGender,
    patientName,
    patientPhone,
    selectedDate,
    selectedDoctor,
    selectedProcedureOptionId,
    selectedSlot,
    step,
  ]);

  useEffect(() => {
    if (!selectedDoctor) {
      setSelectedDate(undefined);
      setSelectedSlot("");
      setAvailableSlots([]);
      return;
    }

    void ensureDoctorDetail(selectedDoctor);
  }, [ensureDoctorDetail, selectedDoctor]);

  useEffect(() => {
    if (
      !selectedDate ||
      !selectedDoctor ||
      !selectedBookingLocation?.branchId
    ) {
      setAvailableSlots([]);
      return;
    }

    const visitType = scheduleVisitTypeFromAppointmentType(
      appointmentType,
      selectedProcedureOption,
    );
    if (!visitType || !clinicSettings.tenantId) {
      setAvailableSlots([]);
      return;
    }

    setLoadingSlots(true);
    void getPatientBookingAvailability({
      tenantId: clinicSettings.tenantId,
      doctorId: selectedDoctor,
      branchId: selectedBookingLocation.branchId,
      appointmentDate: toDateOnly(selectedDate),
      visitType,
      publicBrowse: true,
    })
      .then((availability) => {
        const mappedSlots = availability.slots
          .filter((slot) => slot.isAvailable)
          .map((slot) => ({
            time: formatAppointmentTime(slot.startTime),
            startTime: slot.startTime,
            endTime: slot.endTime,
            type: slot.visitType,
          }));
        setAvailableSlots(mappedSlots);
      })
      .catch((error) => {
        setAvailableSlots([]);
        toast.error(
          error instanceof Error
            ? error.message
            : "Unable to load appointment slots right now.",
        );
      })
      .finally(() => {
        setLoadingSlots(false);
      });
  }, [
    appointmentType,
    clinicSettings.tenantId,
    selectedBookingLocation?.branchId,
    selectedDate,
    selectedDoctor,
    selectedProcedureOption,
  ]);

  useEffect(() => {
    setSelectedDate(undefined);
    setSelectedSlot("");
    setAvailableSlots([]);
  }, [selectedDoctor]);

  useEffect(() => {
    if (
      selectedLocationId &&
      selectedDoctor &&
      selectedBookingDoctor &&
      !selectedBookingDoctor.locations.some(
        (location) => location.branchId === selectedLocationId,
      )
    ) {
      setSelectedDoctor("");
    }
  }, [selectedBookingDoctor, selectedDoctor, selectedLocationId]);

  useEffect(() => {
    if (!selectedLocationId && allBookingLocations.length === 1) {
      setSelectedLocationId(allBookingLocations[0].branchId);
    }
  }, [allBookingLocations, selectedLocationId]);

  /*
   * Drop the chosen branch only when there is a list to judge it against.
   *
   * `bookableDoctorsLoaded` is set in a `finally`, so a FAILED fetch also
   * counts as loaded — with an empty list behind it. Every branch then looks
   * invalid, this cleared the selection, and the two effects keyed on
   * `selectedLocationId` and `selectedDoctor` cleared the date, the slot and
   * the doctor behind it. One network blip erased everything the patient had
   * chosen and left them on a blank review step with no idea why.
   */
  useEffect(() => {
    if (
      bookableDoctorsLoaded &&
      bookingDoctors.length > 0 &&
      selectedLocationId &&
      !hasSelectedBookingLocation
    ) {
      setSelectedLocationId("");
    }
  }, [
    bookableDoctorsLoaded,
    bookingDoctors.length,
    hasSelectedBookingLocation,
    selectedLocationId,
  ]);

  useEffect(() => {
    if (bookableDoctorsLoaded && !shouldShowLocationStep && step === 4) {
      setStep(5);
    }
  }, [bookableDoctorsLoaded, shouldShowLocationStep, step]);

  useEffect(() => {
    setSelectedDate(undefined);
    setSelectedSlot("");
    setAvailableSlots([]);
  }, [selectedLocationId]);

  useEffect(() => {
    if (
      selectedSlot &&
      !availableSlots.some((slot) => slot.startTime === selectedSlot)
    ) {
      setSelectedSlot("");
    }
  }, [availableSlots, selectedSlot]);

  const handleSendOtp = async () => {
    setSendingOtp(true);
    try {
      const response = await registerPatientWithOtp({ email: email.trim() });
      if (!response.patientId) {
        throw new Error(
          response.message || "Unable to start OTP verification.",
        );
      }

      setPatientChallengeId(response.patientId);
      setOtpSent(true);
      setOtp(["", "", "", "", "", ""]);
      setResendTimer(30);
      // No screen change: the code boxes open under the email field.
      toast.success(response.message || "OTP sent to your email.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to send OTP right now.",
      );
    } finally {
      setSendingOtp(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    if (value.length > 1) value = value.slice(-1);
    if (!/^\d*$/.test(value)) return;
    const newOtp = [...otp];
    newOtp[index] = value;
    setOtp(newOtp);
    if (value && index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = async () => {
    if (!patientChallengeId) {
      toast.error("Please request a fresh OTP to continue.");
      return;
    }

    setVerifying(true);
    try {
      const response = await verifyPatientRegistrationOtp({
        patientId: patientChallengeId,
        code: otp.join(""),
      });

      setEmailVerified(true);
      if (response.patient?.fullName) {
        setPatientName(response.patient.fullName);
      }
      if (response.patient?.phone) {
        setPatientPhone(
          formatPhoneForInput(response.patient.phone, phoneCurrency),
        );
      }
      if (response.patient?.gender) {
        setPatientGender(response.patient.gender);
      }
      if (response.patient?.dateOfBirth) {
        setPatientAge(
          calculateAgeFromDateOfBirth(response.patient.dateOfBirth),
        );
      }

      // Doctors and services are already on screen — they loaded publicly when
      // the page opened, long before this. Verifying only confirms who is
      // booking, so it stays on this screen.
      toast.success("Email verified.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to verify the OTP right now.",
      );
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    setSelectedDate(undefined);
    setSelectedSlot("");
    setAvailableSlots([]);
  }, [appointmentType]);

  const handlePayment = async () => {
    if (
      !clinicSettings.tenantId ||
      !selectedBookingLocation?.departmentId ||
      !selectedBookingLocation.branchId ||
      !selectedDate ||
      !selectedSlot
    ) {
      toast.error("Please complete the booking details before confirming.");
      return;
    }

    const bookingDepartmentId = selectedBookingLocation.departmentId;
    const bookingBranchId = selectedBookingLocation.branchId;
    const isProcedureBooking = isProcedureBookingType(appointmentType);
    if (isProcedureBooking && !selectedProcedureOption) {
      toast.error("Please select a procedure before confirming.");
      return;
    }

    setPaymentProcessing(true);
    try {
      const doctorMessage = notes.trim();
      const booking = await runPatientBookingPaymentFlow({
        existingBooking: pendingPaymentBooking,
        createBooking: async () => {
          if (isProcedureBooking && selectedProcedureOption) {
            const procedureBooking = await createPatientProcedureBooking({
              tenantId: clinicSettings.tenantId,
              doctorId: selectedDoctor,
              branchId: bookingBranchId,
              appointmentDate: toDateOnly(selectedDate),
              startTime: selectedSlot,
              bookingType: selectedProcedureOption.bookingType,
              procedureId:
                selectedProcedureOption.bookingType === "catalog"
                  ? selectedProcedureOption.id
                  : undefined,
              packageId:
                selectedProcedureOption.bookingType === "package"
                  ? selectedProcedureOption.id
                  : undefined,
              notes: doctorMessage || undefined,
            });

            return {
              appointmentId: procedureBooking.appointmentId,
              invoiceId: procedureBooking.invoiceId,
            };
          }

          const appointment = await createPatientBooking(
            {
              tenantId: clinicSettings.tenantId,
              doctorId: selectedDoctor,
              departmentId: bookingDepartmentId,
              branchId: bookingBranchId,
              appointmentDate: toDateOnly(selectedDate),
              startTime: selectedSlot,
              visitType: visitTypeFromAppointmentType(appointmentType),
              // The note goes in the notes (the visit's Comments) alone; see
              // PatientBookPage.
              reason: `${selectedTypeObj?.label || "Consultation"} booking`,
              notes: doctorMessage || undefined,
            },
            {
              idempotencyKey: bookingId,
            },
          );

          return {
            appointmentId: appointment.id,
            invoiceId: appointment.invoiceId,
          };
        },
        createPaymentOrder: async (invoiceId) =>
          createPatientBookingPaymentOrder(invoiceId),
        checkInvoiceSettled: isPatientInvoiceSettled,
        checkPayment: checkPatientInvoicePayment,
        cleanupBooking: async (booking) => {
          await cancelPatientAppointment(booking.appointmentId);
        },
        launchCheckout: async (order) =>
          launchRazorpayCheckout({
            order,
            clinicName: clinicSettings.clinicName || "Clinic",
            description: `${selectedTypeObj?.label || "Consultation"} with ${doctor ? ensureDoctorDisplayName(doctor.name) : "doctor"}`,
            patientName,
            patientEmail: email,
            patientPhone: normalizePhoneForApi(patientPhone, phoneCurrency),
          }),
        verifyPayment: async (invoiceId, payload) => {
          await verifyPatientBookingPayment(invoiceId, payload);
        },
      });

      setPendingPaymentBooking(booking);
      setPaymentDone(true);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(PUBLIC_BOOKING_DRAFT_KEY);
      }
      setStep(9);
      toast.success("Patient registered and appointment booked successfully.");
    } catch (error) {
      if (error instanceof BookingPaymentFlowError) {
        setPendingPaymentBooking(
          error.appointmentId
            ? {
                appointmentId: error.appointmentId,
                invoiceId: error.invoiceId,
              }
            : null,
        );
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

  const otpFilled = otp.every((d) => d !== "");
  const shouldSkipDoctorStep =
    Boolean(effectivePreselectedDoctor) &&
    selectedDoctor === effectivePreselectedDoctor &&
    Boolean(selectedBookingDoctor) &&
    Boolean(selectedBookingLocation);

  /*
   * The screens this booking actually visits, in order.
   *
   * Location drops out for a single-branch clinic and the doctor screen drops
   * out when one was preselected from a profile page — both were already true,
   * they were just spelled out as branches inside every transition. Deriving
   * the path once means Next, Back and the "which step am I on" indicator can
   * never disagree about it.
   */
  const bookingPath = useMemo(
    () =>
      BOOKING_STEP_ORDER.filter((id) => {
        if (id === 4) return shouldShowLocationStep;
        if (id === 6) return !shouldSkipDoctorStep;
        return true;
      }),
    [shouldShowLocationStep, shouldSkipDoctorStep],
  );

  const goToAdjacentStep = (direction: 1 | -1) => {
    const index = bookingPath.indexOf(step as (typeof BOOKING_STEP_ORDER)[number]);
    const next = bookingPath[index + direction];
    if (next !== undefined) {
      setStep(next);
    }
  };

  const handleNext = async () => {
    if (step === 4) {
      if (!selectedBookingLocation) {
        toast.error("Please select a location to continue.");
        return;
      }
      return goToAdjacentStep(1);
    }

    if (step === 5) {
      if (isProcedureBookingType(appointmentType) && !selectedProcedureOption) {
        toast.error("Please select a procedure option to continue.");
        return;
      }
      if (shouldSkipDoctorStep && selectedDoctor) {
        const detail = await ensureDoctorDetail(selectedDoctor);
        if (!detail) {
          return;
        }
      }
      return goToAdjacentStep(1);
    }

    if (step === 6) {
      if (!selectedDoctor || !selectedBookingDoctor) {
        toast.error("Please select a doctor to continue.");
        return;
      }
      const detail = await ensureDoctorDetail(selectedDoctor);
      if (!detail) {
        return;
      }
      return goToAdjacentStep(1);
    }

    if (step === 7) {
      if (!selectedSlot) {
        toast.error("Please pick a time slot to continue.");
        return;
      }
      return goToAdjacentStep(1);
    }

    /*
     * Patient registration, the first screen.
     *
     * Verifying the email creates (or signs into) the patient's account, and
     * the profile saved here completes the registration — it has to be, since
     * `updatePatientPortalProfile` is an authenticated call — before the
     * appointment is chosen.
     */
    if (step === 3) {
      if (!emailVerified) {
        toast.error("Please verify your email to continue.");
        return;
      }
      if (!isPhoneValidForCurrency(patientPhone, phoneCurrency)) {
        toast.error("Enter a valid phone number.");
        return;
      }

      try {
        const dateOfBirth = dateOfBirthFromAge(patientAge);
        await updatePatientPortalProfile({
          fullName: patientName,
          phone: normalizePhoneForApi(patientPhone, phoneCurrency),
          gender: patientGender,
          ...(dateOfBirth ? { dateOfBirth } : {}),
        });
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Unable to save patient details right now.",
        );
        return;
      }
      return goToAdjacentStep(1);
    }

    if (step === 8) return handlePayment();
  };

  const handleBack = () => {
    if (step === 8 && pendingPaymentBooking?.appointmentId) {
      toast.error(
        "This appointment is already created. Complete payment or start a new booking.",
      );
      return;
    }

    goToAdjacentStep(-1);
  };

  // Procedure bookings are billed as procedure fee + the doctor's consultation
  // fee (a separate line); a plain consultation is just the consultation fee.
  const procedureFee = selectedProcedureOption?.price ?? 0;
  /*
   * No invented fee.
   *
   * This defaulted to 500 for a consultation, which the backend never charges:
   * a doctor with no consultation fee is invoiced 0. The quote is now whatever
   * the clinic actually configured, including nothing.
   */
  const doctorConsultationFee = doctor?.consultationFee ?? 0;
  const consultFee = selectedProcedureOption
    ? procedureFee + doctorConsultationFee
    : doctorConsultationFee;
  const formatClinicAmount = (amount: number) =>
    formatCurrencyAmount(amount, clinicSettings.currency);
  const selectedTypeObj = APPOINTMENT_TYPES.find(
    (t) => t.id === appointmentType,
  );
  const requiresProcedureSelection = isProcedureBookingType(appointmentType);
  const selectedSlotLabel =
    availableSlots.find((slot) => slot.startTime === selectedSlot)?.time ||
    formatAppointmentTime(selectedSlot);
  const currentStepMeta = step <= 8 ? step : 8;
  const visibleBookingSteps = STEPS;
  const activeStepIndex = Math.max(
    visibleBookingSteps.findIndex((bookingStep) =>
      bookingStep.stepIds.includes(currentStepMeta),
    ),
    0,
  );
  const progressDenominator = Math.max(visibleBookingSteps.length - 1, 1);
  const progress =
    step <= 8 ? (activeStepIndex / progressDenominator) * 100 : 100;

  /*
   * One line per rail entry, naming what was actually chosen rather than
   * repeating the step's own title back at the visitor.
   */
  const railHints: Record<number, string> = {
    1: emailVerified ? patientName || email : "",
    2: [
      selectedTypeObj?.label,
      selectedProcedureOption?.name,
      selectedBookingLocation?.branchName,
    ]
      .filter(Boolean)
      .join(" \u00b7 "),
    3:
      selectedDate && selectedSlot
        ? `${selectedDate.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} \u00b7 ${selectedSlotLabel}`
        : "",
    4: "",
  };

  const summaryRows = [
    doctor
      ? {
          label: "Doctor",
          value: ensureDoctorDisplayName(doctor.name),
          icon: User,
        }
      : null,
    selectedTypeObj
      ? {
          label: "Appointment",
          value: selectedProcedureOption
            ? `${selectedTypeObj.label} \u00b7 ${selectedProcedureOption.name}`
            : selectedTypeObj.label,
          icon: FileText,
        }
      : null,
    selectedBookingLocation
      ? {
          label: "Location",
          value: selectedBookingLocation.branchName,
          icon: MapPin,
        }
      : null,
    selectedDate && selectedSlot
      ? {
          label: "Date & time",
          value: `${selectedDate.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })} \u00b7 ${selectedSlotLabel}`,
          icon: Clock,
        }
      : null,
  ].filter(Boolean) as Array<{
    label: string;
    value: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;

  /*
   * What review is waiting on, and where to send the patient for it.
   * Ordered the way the flow asks for them, so the earliest gap wins.
   */
  const missingBookingPiece = !selectedBookingLocation
    ? "clinic"
    : !appointmentType
      ? "appointment type"
      : !doctor
        ? "doctor"
        : !selectedDate || !selectedSlot
          ? "time slot"
          : "booking";
  const missingBookingStep = !selectedBookingLocation
    ? 4
    : !appointmentType
      ? 5
      : !doctor
        ? 6
        : 7;

  const resetAll = () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(PUBLIC_BOOKING_DRAFT_KEY);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#details`,
      );
    }
    setStep(FIRST_BOOKING_STEP);
    setEmail("");
    setPatientChallengeId("");
    setOtp(["", "", "", "", "", ""]);
    setOtpSent(false);
    setEmailVerified(false);
    setPatientName("");
    setPatientPhone("");
    setPatientAge("");
    setPatientGender("");
    setAppointmentType("");
    setProcedureFilter("all");
    setSelectedProcedureOptionId("");
    setSelectedDoctor(effectivePreselectedDoctor);
    setSelectedLocationId("");
    setSelectedDate(undefined);
    setSelectedSlot("");
    setAvailableSlots([]);
    setNotes("");
    setPaymentDone(false);
    setPaymentMethod("upi");
    setBookingId(createBookingReference());
    setPendingPaymentBooking(null);
  };

  const handleDownloadInvoice = () => {
    if (!pendingPaymentBooking?.invoiceId) {
      toast.error("Invoice is not ready for download yet.");
      return;
    }

    window.open(
      getPatientInvoicePdfUrl(pendingPaymentBooking.invoiceId, "attachment"),
      "_blank",
    );
  };

  // ── STEP 8: SUCCESS ──
  if (step === 9) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
        <div className="max-w-md w-full text-center">
          {/* Success Animation */}
          <div className="relative w-24 h-24 mx-auto mb-8">
            <div className="absolute inset-0 rounded-full bg-green-500/20 animate-ping" />
            <div className="relative w-24 h-24 rounded-full bg-gradient-to-br from-green-400 to-emerald-600 flex items-center justify-center shadow-lg shadow-green-500/25">
              <Check className="w-12 h-12 text-white" />
            </div>
          </div>

          <h1
            className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 700 }}
          >
            Appointment Booked!
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mb-1">
            <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {patientName}
            </span>{" "}
            is registered as a patient
            {clinicSettings.clinicName ? ` at ${clinicSettings.clinicName}` : ""}{" "}
            and the appointment is booked.
          </p>
          <p className="text-gray-500 dark:text-zinc-400 mb-8">
            Confirmation details sent to{" "}
            <span className="text-[var(--brand-primary)]" style={{ fontWeight: 500 }}>
              {email}
            </span>
          </p>

          {/* Booking Card */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 overflow-hidden text-left shadow-sm mb-8">
            {/* Booking ID Header */}
            <div className="bg-gradient-to-r from-[var(--brand-primary)] to-[#1d7a9c] px-5 py-4 flex items-center justify-between">
              <div>
                <p className="text-[0.625rem] uppercase tracking-wider text-white/70">
                  Booking ID
                </p>
                <p
                  className="text-white text-sm mt-0.5"
                  style={{ fontWeight: 700, fontFamily: "monospace" }}
                >
                  {displayRef(bookingId) ?? "—"}
                </p>
              </div>
              <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center">
                <CalendarIcon className="w-5 h-5 text-white" />
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Patient + Type */}
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1">
                    Patient
                  </p>
                  <p
                    className="text-base text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {patientName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {patientAge} yrs, {patientGender}
                  </p>
                </div>
                {selectedTypeObj && (
                  <div
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full ${selectedTypeObj.bg}`}
                  >
                    <selectedTypeObj.icon
                      className={`w-3 h-3 ${selectedTypeObj.color}`}
                    />
                    <span
                      className={`text-[0.6875rem] ${selectedTypeObj.color}`}
                      style={{ fontWeight: 500 }}
                    >
                      {selectedTypeObj.label}
                    </span>
                  </div>
                )}
              </div>

              <div className="h-px bg-gray-100 dark:bg-zinc-800" />

              {/* Doctor */}
              <div className="flex items-center gap-3">
                <Avatar className="w-11 h-11">
                  <AvatarFallback
                    className="text-white text-sm"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    {doctor?.avatar}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {doctor ? ensureDoctorDisplayName(doctor.name) : ""}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {doctor?.specialization} &middot; {doctor?.department}
                  </p>
                </div>
              </div>

              <div className="h-px bg-gray-100 dark:bg-zinc-800" />

              {/* Date/Time + Amount */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1">
                    Date & Time
                  </p>
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 500 }}
                  >
                    {selectedDate?.toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                  <p
                    className="text-xs text-[var(--brand-primary)]"
                    style={{ fontWeight: 600 }}
                  >
                    {selectedSlotLabel}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1">
                    Amount Paid
                  </p>
                  <p
                    className="text-lg text-green-600"
                    style={{ fontWeight: 700 }}
                  >
                    {formatClinicAmount(consultFee)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-3 justify-center flex-wrap">
            <Button
              variant="outline"
              className="h-11 px-6"
              onClick={handleDownloadInvoice}
              disabled={!pendingPaymentBooking?.invoiceId}
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Invoice
            </Button>
            <Button
              variant="outline"
              className="h-11 px-6"
              onClick={() => router.push("/")}
            >
              Back to Home
            </Button>
            <Button
              className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90 h-11 px-6"
              onClick={resetAll}
            >
              Book Another
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── MAIN BOOKING FLOW ──
  return (
    <div className="min-h-[80vh]">
      {/*
        No marketing band on this page.

        It cost ~200px above the fold and said nothing a visitor mid-booking
        needs; the site header above it already carries the clinic. The four
        steps live in a rail down the left instead of a strip across the top,
        so each one has room for what was actually chosen and going back is one
        click rather than a guess.
      */}
      <div className="border-b border-gray-100 dark:border-zinc-800/50 bg-white dark:bg-zinc-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between gap-4">
          <button
            onClick={() => router.push("/")}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back to home
          </button>
          <p className="text-xs text-gray-400 dark:text-zinc-500">
            Step {activeStepIndex + 1} of {visibleBookingSteps.length}
          </p>
        </div>
        <div className="h-0.5 bg-gray-100 dark:bg-zinc-800">
          <div
            className="h-full bg-[var(--brand-primary)] transition-all duration-500 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* ── Content Area ── */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-10 grid gap-8 lg:grid-cols-[212px_minmax(0,1fr)_308px]">
        {/* Step rail */}
        <nav className="hidden lg:flex flex-col gap-1 self-start" aria-label="Booking steps">
          {visibleBookingSteps.map((bookingStep, index) => {
            const isActive = index === activeStepIndex;
            const isComplete = index < activeStepIndex;
            return (
              <div
                key={bookingStep.id}
                className={`flex gap-3 items-start px-3 py-2.5 rounded-xl transition-colors ${
                  isActive ? "bg-[var(--brand-primary)]/8" : ""
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full shrink-0 mt-0.5 flex items-center justify-center ${
                    isComplete
                      ? "bg-[var(--brand-primary)]"
                      : isActive
                        ? "bg-white dark:bg-zinc-900 border-2 border-[var(--brand-primary)]"
                        : "bg-white dark:bg-zinc-900 border-2 border-gray-200 dark:border-zinc-700"
                  }`}
                >
                  {isComplete ? (
                    <Check className="w-3 h-3 text-white" />
                  ) : isActive ? (
                    <div className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)]" />
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-sm leading-tight ${
                      isActive
                        ? "text-[var(--brand-primary)]"
                        : isComplete
                          ? "text-gray-900 dark:text-white"
                          : "text-gray-400 dark:text-zinc-500"
                    }`}
                    style={{ fontWeight: isActive ? 600 : 500 }}
                  >
                    {bookingStep.label}
                  </p>
                  {railHints[bookingStep.id] && (
                    <p className="text-xs text-gray-500 dark:text-zinc-500 truncate mt-0.5">
                      {railHints[bookingStep.id]}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          <p className="text-xs text-gray-400 dark:text-zinc-500 leading-relaxed mt-3 px-3">
            We register you as a patient first, then book your appointment.
          </p>
        </nav>

        <div className="min-w-0">
        {/* ── STEP 1: EMAIL ── */}
        {step === 1 && (
          <div className="max-w-md mx-auto">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm overflow-hidden">
              <div className="p-6 md:p-8">
                <div className="text-center mb-6">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--brand-primary)]/20 to-[var(--brand-primary)]/5 flex items-center justify-center mx-auto mb-4">
                    <Mail className="w-8 h-8 text-[var(--brand-primary)]" />
                  </div>
                  <h2
                    className="text-xl text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 700 }}
                  >
                    Enter Your Email
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    We&apos;ll send a verification code to confirm your identity
                  </p>
                </div>

                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400">
                    Email Address <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Your email address"
                    className="mt-1.5 h-12 text-center"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && isValidEmail(email))
                        handleSendOtp();
                    }}
                  />
                </div>

                <Button
                  className="w-full mt-5 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white h-12"
                  disabled={!isValidEmail(email) || sendingOtp}
                  onClick={handleSendOtp}
                >
                  {sendingOtp ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Sending
                      OTP...
                    </>
                  ) : (
                    <>
                      Send Verification Code{" "}
                      <ArrowRight className="w-4 h-4 ml-2" />
                    </>
                  )}
                </Button>
              </div>

              <div className="px-6 pb-6 md:px-8 md:pb-8">
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-gray-50 dark:bg-zinc-800/50">
                  <Shield className="w-4 h-4 text-gray-400 mt-0.5 shrink-0" />
                  <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 leading-relaxed">
                    Your email is used only for appointment confirmation and
                    will not be shared with third parties.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 2: OTP ── */}
        {step === 2 && (
          <div className="max-w-md mx-auto">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm overflow-hidden">
              <div className="p-6 md:p-8">
                <div className="text-center mb-6">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--brand-primary)]/20 to-[var(--brand-primary)]/5 flex items-center justify-center mx-auto mb-4">
                    <Shield className="w-8 h-8 text-[var(--brand-primary)]" />
                  </div>
                  <h2
                    className="text-xl text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 700 }}
                  >
                    Verify Your Email
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    Enter the 6-digit code sent to
                  </p>
                  <p
                    className="text-sm text-[var(--brand-primary)] mt-0.5"
                    style={{ fontWeight: 600 }}
                  >
                    {email}
                  </p>
                </div>

                <div className="flex justify-center gap-2.5 mb-6">
                  {otp.map((digit, i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        otpRefs.current[i] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleOtpChange(i, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(i, e)}
                      onPaste={(e) => {
                        e.preventDefault();
                        const pasted = e.clipboardData
                          .getData("text")
                          .replace(/\D/g, "")
                          .slice(0, 6);
                        if (pasted) {
                          const newOtp = [...otp];
                          pasted.split("").forEach((ch, idx) => {
                            if (idx < 6) newOtp[idx] = ch;
                          });
                          setOtp(newOtp);
                          const focusIdx = Math.min(pasted.length, 5);
                          otpRefs.current[focusIdx]?.focus();
                        }
                      }}
                      className="w-12 h-13 rounded-xl border-2 border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-center text-lg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] transition-all"
                      style={{ fontWeight: 700 }}
                      autoFocus={i === 0}
                    />
                  ))}
                </div>

                <Button
                  className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white h-12"
                  disabled={!otpFilled || verifying}
                  onClick={handleVerifyOtp}
                >
                  {verifying ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />{" "}
                      Verifying...
                    </>
                  ) : (
                    <>
                      Verify & Continue <ArrowRight className="w-4 h-4 ml-2" />
                    </>
                  )}
                </Button>

                <div className="text-center mt-4 space-y-2">
                  {resendTimer > 0 ? (
                    <p className="text-xs text-gray-400">
                      Resend code in{" "}
                      <span
                        className="text-[var(--brand-primary)]"
                        style={{ fontWeight: 600 }}
                      >
                        {resendTimer}s
                      </span>
                    </p>
                  ) : (
                    <button
                      onClick={async () => {
                        setOtp(["", "", "", "", "", ""]);
                        await handleSendOtp();
                      }}
                      className="text-xs text-[var(--brand-primary)] hover:underline"
                      style={{ fontWeight: 500 }}
                    >
                      Resend Code
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setStep(1);
                      setPatientChallengeId("");
                      setOtpSent(false);
                      setOtp(["", "", "", "", "", ""]);
                    }}
                    className="block w-full text-xs text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    Change email address
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 3: PATIENT DETAILS ── */}
        {step === 3 && (
          <div className="max-w-lg mx-auto">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm overflow-hidden">
              <div className="px-6 py-5 border-b border-gray-100 dark:border-zinc-800 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--brand-primary)]/10 flex items-center justify-center">
                  <User className="w-5 h-5 text-[var(--brand-primary)]" />
                </div>
                <div>
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Your details
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    First, who is this appointment for? We register the patient
                    before booking.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-4">
                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    Full Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    placeholder="Enter patient's full name"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    className="h-11"
                    autoFocus
                  />
                </div>

                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    Phone Number <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+91 XXXXXXXXXX"
                    value={patientPhone}
                    onChange={(e) =>
                      setPatientPhone(
                        formatPhoneForInput(e.target.value, phoneCurrency),
                      )
                    }
                    className="h-11"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                      Age <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      placeholder="e.g. 32"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={patientAge}
                      onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, "").slice(0, 3);
                        setPatientAge(v);
                      }}
                      className="h-11"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                      Gender <span className="text-red-500">*</span>
                    </Label>
                    <select
                      value={patientGender}
                      onChange={(e) => setPatientGender(e.target.value)}
                      className="h-11 w-full rounded-md border border-input bg-input-background dark:bg-zinc-900 px-3 py-1 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] transition-[color,box-shadow]"
                    >
                      <option value="">Select...</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>

                {/*
                  Email and its code, in place.

                  These were two screens of their own at the very front of the
                  flow. They are one field here, with the code boxes opening
                  under it, so the visitor confirms who they are at the end,
                  beside the rest of their details, rather than before they
                  have been allowed to see anything.
                */}
                <div className="pt-1">
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    Email Address <span className="text-red-500">*</span>
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="Your email address"
                      value={email}
                      disabled={emailVerified}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setOtpSent(false);
                        setOtp(["", "", "", "", "", ""]);
                      }}
                      className="h-11 flex-1"
                    />
                    {!emailVerified && (
                      <Button
                        variant="outline"
                        className="h-11 shrink-0"
                        disabled={
                          !isValidEmail(email.trim()) ||
                          sendingOtp ||
                          resendTimer > 0
                        }
                        onClick={handleSendOtp}
                      >
                        {sendingOtp ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : resendTimer > 0 ? (
                          `${resendTimer}s`
                        ) : otpSent ? (
                          "Resend"
                        ) : (
                          "Send code"
                        )}
                      </Button>
                    )}
                  </div>
                  <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-1.5">
                    We send a 6-digit code to verify your email and register you
                    as a patient.
                  </p>
                </div>

                {otpSent && !emailVerified && (
                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-zinc-800/50 border border-gray-200 dark:border-zinc-700 space-y-3">
                    <p className="text-xs text-gray-600 dark:text-zinc-400">
                      Enter the code sent to{" "}
                      <span
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {email}
                      </span>
                    </p>
                    <div className="flex gap-2">
                      {otp.map((digit, i) => (
                        <input
                          key={i}
                          id={`booking-otp-${i}`}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "");
                            const next = [...otp];
                            next[i] = v;
                            setOtp(next);
                            if (v && i < 5) {
                              document
                                .getElementById(`booking-otp-${i + 1}`)
                                ?.focus();
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Backspace" && !otp[i] && i > 0) {
                              document
                                .getElementById(`booking-otp-${i - 1}`)
                                ?.focus();
                            }
                          }}
                          className="w-11 h-12 rounded-lg border-2 border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center text-lg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] transition-all"
                          style={{ fontWeight: 700 }}
                        />
                      ))}
                    </div>
                    <Button
                      className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white h-11"
                      disabled={!otpFilled || verifying}
                      onClick={handleVerifyOtp}
                    >
                      {verifying ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Verifying...
                        </>
                      ) : (
                        "Verify email"
                      )}
                    </Button>
                  </div>
                )}

                {emailVerified && (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-green-50 dark:bg-green-900/10 border border-green-200/60 dark:border-green-800/30">
                    <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-[0.6875rem] text-green-600 dark:text-green-400"
                        style={{ fontWeight: 500 }}
                      >
                        Email verified
                      </p>
                      <p className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                        {email}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-gray-100 dark:border-zinc-800 flex items-center justify-between bg-gray-50/50 dark:bg-zinc-900/50">
                {/* The first screen: there is nothing behind it but the site. */}
                <Button variant="outline" onClick={() => router.push("/")}>
                  <ArrowLeft className="w-4 h-4 mr-1.5" /> Home
                </Button>
                <Button
                  className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                  disabled={
                    !patientName.trim() ||
                    !patientPhone.trim() ||
                    !patientAge.trim() ||
                    !patientGender ||
                    !emailVerified
                  }
                  onClick={handleNext}
                >
                  Continue <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: LOCATION */}
        {step === 4 && (
          <div className="max-w-4xl mx-auto">
            <div className="mb-6">
              <h2
                className="text-lg text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Select Location
              </h2>
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Choose the clinic branch for this booking
              </p>
            </div>

            <div className="grid xl:grid-cols-2 gap-4">
              {allBookingLocations.map((location) => {
                const isSelected = selectedLocationId === location.branchId;
                const availableDoctorCount = bookingDoctors.filter((doctor) =>
                  doctor.locations.some(
                    (doctorLocation) =>
                      doctorLocation.branchId === location.branchId,
                  ),
                ).length;
                return (
                  <button
                    key={location.branchId}
                    type="button"
                    className={`rounded-2xl border p-5 text-left transition-all shadow-sm ${
                      isSelected
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/15 shadow-md"
                        : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-[var(--brand-primary)]/40 hover:shadow-md"
                    }`}
                    onClick={() => setSelectedLocationId(location.branchId)}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                        <MapPin className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-3">
                          <div
                            className="text-sm text-gray-900 dark:text-white leading-snug"
                            style={{ fontWeight: 600 }}
                          >
                            {location.branchName}
                          </div>
                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
                          )}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                          {location.departmentName}
                        </p>
                        <p className="text-xs text-[var(--brand-primary)] mt-3">
                          {availableDoctorCount} doctors available
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {allBookingLocations.length === 0 && (
              <div className="rounded-xl border border-dashed border-gray-200 dark:border-zinc-800 p-5 text-sm text-gray-500 dark:text-zinc-400">
                No booking locations are available right now.
              </div>
            )}

            <div className="flex items-center justify-between mt-8 pt-6 border-t border-gray-200 dark:border-zinc-800">
              <Button variant="outline" onClick={handleBack}>
                <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
              </Button>
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                disabled={!selectedBookingLocation}
                onClick={handleNext}
              >
                Continue <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 5: APPOINTMENT TYPE */}
        {step === 5 && (
          <div className="w-full max-w-6xl mx-auto">
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[var(--brand-primary)]/10 flex items-center justify-center">
                  <FileText className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <div>
                  <h2
                    className="text-xl text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Consultation Mode
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    How would you like to consult with the doctor?
                  </p>
                </div>
              </div>

              <div className="space-y-7">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {CONSULTATION_APPOINTMENT_TYPES.map((t) => {
                    const Icon = t.icon;
                    const isSelected = appointmentType === t.id;
                    return (
                      <button
                        key={t.id}
                        onClick={() => setAppointmentType(t.id)}
                        className={`min-h-32 rounded-2xl border p-5 transition-all text-center flex flex-col items-center justify-center gap-3 shadow-sm ${
                          isSelected
                            ? `${t.borderActive} bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/10`
                            : "border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)]/40 hover:shadow-md bg-white dark:bg-zinc-900"
                        }`}
                      >
                        <span
                          className={`w-14 h-14 rounded-2xl ${t.bg} flex items-center justify-center`}
                        >
                          <Icon className={`w-6 h-6 ${t.color}`} />
                        </span>
                        <span
                          className="text-base text-gray-900 dark:text-white leading-tight"
                          style={{ fontWeight: 600 }}
                        >
                          {t.label}
                        </span>
                        {isSelected && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <h3
                      className="text-base text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Want to book any procedure?
                    </h3>
                    <div className="inline-flex w-full sm:w-auto rounded-xl border border-gray-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                      {(
                        [
                        { id: "all", label: "All" },
                        { id: "catalog", label: "Procedures" },
                        { id: "package", label: "Packages" },
                        ] as const
                      ).map((filter) => {
                        const isActive = procedureFilter === filter.id;
                        return (
                          <button
                            key={filter.id}
                            type="button"
                            onClick={() => setProcedureFilter(filter.id)}
                            className={`flex-1 sm:flex-none rounded-lg px-3 py-1.5 text-xs transition ${
                              isActive
                                ? "bg-[var(--brand-primary)] text-white shadow-sm"
                                : "text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                            }`}
                            style={{ fontWeight: 600 }}
                          >
                            {filter.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {loadingProcedureOptions && (
                      <div className="md:col-span-2 xl:col-span-3 flex items-center justify-end">
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
                      </div>
                    )}
                    {!loadingProcedureOptions &&
                      filteredProcedureOptions.length === 0 && (
                        <div className="md:col-span-2 xl:col-span-3 rounded-xl border border-dashed border-gray-200 dark:border-zinc-800 p-4 text-xs text-gray-500 dark:text-zinc-400">
                          No active procedure options are available right now.
                        </div>
                      )}
                    {filteredProcedureOptions.map((option) => {
                      const isSelected =
                        selectedProcedureOptionId === option.id;
                      const isPackage = option.bookingType === "package";
                      const packageProcedures = option.procedures ?? [];
                      const visiblePackageProcedures = packageProcedures.slice(
                        0,
                        2,
                      );
                      const extraProcedureCount =
                        packageProcedures.length -
                        visiblePackageProcedures.length;
                      const packageProcedureCount =
                        option.procedureCount ?? packageProcedures.length;
                      const packageRoomCharges = option.roomCharges ?? 0;
                      return (
                        <button
                          key={option.id}
                          onClick={() => {
                            setAppointmentType(
                              option.bookingType === "package"
                                ? "procedure-package"
                                : "catalog-procedure",
                            );
                            setSelectedProcedureOptionId(option.id);
                          }}
                          className={`min-h-44 rounded-2xl border p-4 text-left transition-all flex flex-col shadow-sm ${
                            isSelected
                              ? isPackage
                                ? "border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/15 shadow-md dark:bg-emerald-950/20"
                                : "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/15 shadow-md"
                              : isPackage
                                ? "border-emerald-200 bg-white hover:border-emerald-400 hover:shadow-md dark:border-emerald-900/60 dark:bg-zinc-900"
                                : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-[var(--brand-primary)]/40 hover:shadow-md"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div
                              className={`w-12 h-12 rounded-2xl text-white flex items-center justify-center shrink-0 shadow-sm ring-4 ${
                                isPackage
                                  ? "bg-emerald-500 ring-emerald-500/10"
                                  : "bg-[var(--brand-primary)] ring-[var(--brand-primary)]/10"
                              }`}
                            >
                              {isPackage ? (
                                <PackageCheck className="w-5 h-5" />
                              ) : (
                                <Stethoscope className="w-5 h-5" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className="text-sm text-gray-900 dark:text-white leading-snug line-clamp-2"
                                  style={{ fontWeight: 600 }}
                                >
                                  {option.name}
                                </span>
                                {isSelected && (
                                  <CheckCircle2
                                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                                      isPackage
                                        ? "text-emerald-500"
                                        : "text-[var(--brand-primary)]"
                                    }`}
                                  />
                                )}
                              </div>
                              <p
                                className={`text-xs mt-1 ${
                                  isPackage
                                    ? "text-emerald-600"
                                    : "text-[var(--brand-primary)]"
                                }`}
                              >
                                {option.code}
                              </p>
                            </div>
                          </div>

                          {isPackage && (
                            <div className="mt-4 rounded-xl bg-emerald-50/80 p-3 dark:bg-emerald-950/20">
                              <div className="flex items-center gap-1.5 text-[0.6875rem] text-emerald-700 dark:text-emerald-300">
                                <ListChecks className="w-3.5 h-3.5" />
                                <span style={{ fontWeight: 600 }}>
                                  {packageProcedureCount > 0
                                    ? `Includes ${packageProcedureCount} procedures`
                                    : "Bundled procedures"}
                                </span>
                              </div>
                              <div className="mt-2 space-y-1">
                                {visiblePackageProcedures.length > 0 ? (
                                  visiblePackageProcedures.map((procedure) => (
                                    <div
                                      key={procedure.procedureId}
                                      className="flex items-center justify-between gap-2 text-[0.6875rem] text-slate-700 dark:text-zinc-300"
                                    >
                                      <span className="truncate">
                                        {procedure.procedureName}
                                      </span>
                                      {procedure.count > 1 && (
                                        <span className="shrink-0 text-emerald-700 dark:text-emerald-300">
                                          x{procedure.count}
                                        </span>
                                      )}
                                    </div>
                                  ))
                                ) : (
                                  <p className="text-[0.6875rem] text-slate-600 dark:text-zinc-400">
                                    Package procedure details included
                                  </p>
                                )}
                                {extraProcedureCount > 0 && (
                                  <p className="text-[0.6875rem] text-emerald-700 dark:text-emerald-300">
                                    +{extraProcedureCount} more
                                  </p>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="mt-5 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-zinc-400">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                              <span className="truncate">
                                {option.estimatedDurationMinutes} min
                              </span>
                            </div>
                            <div className="flex items-center min-w-0 justify-end">
                              <Badge
                                className={`border-0 px-2 py-0.5 ${
                                  isPackage
                                    ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                                    : "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
                                }`}
                              >
                                {isPackage ? "Package" : "Procedure"}
                              </Badge>
                            </div>
                          </div>
                          {/* A package costs package price + room + GST. The
                              services' own total is struck through — shown
                              for comparison, never charged. */}
                          {isPackage ? (
                            <div className="mt-3 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                              {option.individualTotal ? (
                                <span className="mr-1.5 text-slate-400 line-through dark:text-zinc-500">
                                  {formatClinicAmount(option.individualTotal)}
                                </span>
                              ) : null}
                              {option.packagePrice != null
                                ? `${formatClinicAmount(option.packagePrice)} package`
                                : "Package"}
                              {packageRoomCharges > 0
                                ? ` + ${formatClinicAmount(packageRoomCharges)} room`
                                : ""}
                              {option.gstAmount
                                ? ` + ${formatClinicAmount(option.gstAmount)} GST (${option.gstPercent ?? 0}%)`
                                : ""}
                              {option.savings ? (
                                <span className="ml-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                                  You save {formatClinicAmount(option.savings)}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          <div className="mt-auto pt-5 flex items-end justify-between border-t border-gray-100 dark:border-zinc-800">
                            <span className="text-xs text-slate-500 dark:text-zinc-400">
                              {isPackage ? "Total" : "Fee"}
                            </span>
                            <span
                              className="text-base text-gray-900 dark:text-white"
                              style={{ fontWeight: 700 }}
                            >
                              {formatClinicAmount(option.price)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <Button variant="outline" onClick={handleBack}>
                  <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
                </Button>
                <Button
                  className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                  disabled={
                    !appointmentType ||
                    (requiresProcedureSelection && !selectedProcedureOption)
                  }
                  onClick={handleNext}
                >
                  Continue <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: SELECT DOCTOR */}
        {step === 6 && (
          <div>
            <div className="mb-6">
              <h2
                className="text-lg text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Choose Your Doctor
              </h2>
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Select the doctor you&apos;d like to consult with
                {selectedTypeObj && (
                  <span>
                    {" "}
                    for your{" "}
                    <span
                      className="text-[var(--brand-primary)]"
                      style={{ fontWeight: 500 }}
                    >
                      {selectedTypeObj.label.toLowerCase()}
                    </span>
                  </span>
                )}
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {!bookableDoctorsLoaded && (
                <div className="sm:col-span-2 flex items-center gap-2 rounded-xl border border-gray-100 p-4 text-sm text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-primary)]" />
                  Loading doctors...
                </div>
              )}
              {bookableDoctorsLoaded &&
                visibleBookingDisplayDoctors.length === 0 && (
                  <div className="sm:col-span-2 rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
                    No doctors are available for the selected booking option
                    right now.
                  </div>
                )}
              {visibleBookingDisplayDoctors.map((doc) => {
                const isSelected = selectedDoctor === doc.id;
                return (
                  <div
                    key={doc.id}
                    className={`relative p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                      isSelected
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-2 ring-[var(--brand-primary)]/15 shadow-sm"
                        : "border-gray-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-[var(--brand-primary)]/40 hover:shadow-sm"
                    }`}
                    onClick={() => setSelectedDoctor(doc.id)}
                  >
                    {isSelected && (
                      <div className="absolute top-3 right-3">
                        <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] flex items-center justify-center">
                          <Check className="w-3.5 h-3.5 text-white" />
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-3">
                      <Avatar className="w-14 h-14 shrink-0">
                        <AvatarFallback
                          className="text-white text-sm"
                          style={{ backgroundColor: "var(--brand-primary)" }}
                        >
                          {doc.avatar}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0 pt-0.5">
                        <div
                          className="text-sm text-gray-900 dark:text-white truncate"
                          style={{ fontWeight: 600 }}
                        >
                          {ensureDoctorDisplayName(doc.name)}
                        </div>
                        <div className="text-xs text-[var(--brand-primary)] mt-0.5">
                          {doc.specialization ||
                            doc.department ||
                            "General Medicine"}
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <Badge
                            variant="outline"
                            className="text-[0.625rem] py-0 px-1.5 text-gray-500 dark:text-zinc-400 border-gray-200 dark:border-zinc-700"
                          >
                            {doc.experience || "Experienced"}
                          </Badge>
                          <Badge className="text-[0.625rem] py-0 px-1.5 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-0">
                            {formatClinicAmount(doc.consultationFee)}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between mt-8 pt-6 border-t border-gray-200 dark:border-zinc-800">
              <Button variant="outline" onClick={handleBack}>
                <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
              </Button>
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                disabled={!selectedDoctor}
                onClick={handleNext}
              >
                Continue <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 7: DATE & TIME */}
        {step === 7 && doctor && (
          <div>
            {/* Doctor context bar */}
            <div className="flex items-center gap-3 mb-6 p-3 rounded-xl bg-white dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
              <Avatar className="w-10 h-10 shrink-0">
                <AvatarFallback
                  className="text-white text-sm"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {doctor.avatar}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <div
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {ensureDoctorDisplayName(doctor.name)}
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                  <span>
                    {doctor.specialization ||
                      doctor.department ||
                      "General Medicine"}
                  </span>
                  {selectedTypeObj && (
                    <>
                      <span className="text-gray-300 dark:text-zinc-600">
                        &middot;
                      </span>
                      <div className="flex items-center gap-1">
                        <selectedTypeObj.icon
                          className={`w-3 h-3 ${selectedTypeObj.color}`}
                        />
                        <span>{selectedTypeObj.label}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
              <Badge className="bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-0 text-xs">
                {formatClinicAmount(doctor.consultationFee)}
              </Badge>
            </div>

            <div className="grid md:grid-cols-[auto_1fr] gap-6">
              <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 self-start shadow-sm">
                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={(d) => {
                    setSelectedDate(d);
                    setSelectedSlot("");
                  }}
                  disabled={!selectedBookingLocation || disabledDays}
                  className="rounded-md"
                />
              </div>

              <div>
                {!selectedBookingLocation ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-zinc-800 flex items-center justify-center mb-3">
                      <MapPin className="w-8 h-8 text-gray-300 dark:text-zinc-600" />
                    </div>
                    <p className="text-sm text-gray-500 dark:text-zinc-400">
                      Select a location to view available time slots
                    </p>
                  </div>
                ) : selectedDate ? (
                  <>
                    <div className="flex items-center gap-2 mb-4 px-1">
                      <CalendarIcon className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {selectedDate.toLocaleDateString("en-IN", {
                          weekday: "long",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                      <Badge
                        variant="outline"
                        className="ml-auto text-[0.625rem] text-gray-500 dark:text-zinc-400"
                      >
                        {loadingSlots
                          ? "Loading..."
                          : `${availableSlots.length} slots`}
                      </Badge>
                    </div>

                    {loadingSlots ? (
                      <div className="flex items-center justify-center py-12 text-gray-500 dark:text-zinc-400">
                        <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                        Loading available slots...
                      </div>
                    ) : availableSlots.length > 0 ? (
                      <div className="space-y-4">
                        {slotSections.map((section) => (
                          <div key={section.id}>
                            <p
                              className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-[0.18em] mb-2 px-1"
                              style={{ fontWeight: 600 }}
                            >
                              {section.label}
                            </p>
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                              {section.slots.map((slot) => {
                                const isSelected =
                                  selectedSlot === slot.startTime;
                                return (
                                  <button
                                    key={`${slot.startTime}-${slot.endTime}`}
                                    className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border-2 text-xs transition-all ${
                                      isSelected
                                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-sm shadow-[var(--brand-primary)]/20"
                                        : "border-gray-100 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:border-[var(--brand-primary)]/40 bg-white dark:bg-zinc-900"
                                    }`}
                                    style={{ fontWeight: 500 }}
                                    onClick={() =>
                                      setSelectedSlot(slot.startTime)
                                    }
                                  >
                                    <Clock
                                      className={`w-3 h-3 ${isSelected ? "text-white" : "text-gray-400"}`}
                                    />
                                    {slot.time}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 text-gray-500 dark:text-zinc-400">
                        <Clock className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                        <p className="text-sm">
                          No slots available for this date
                        </p>
                      </div>
                    )}

                    {selectedSlot && (
                      <div className="mt-4 p-3.5 rounded-xl bg-[var(--brand-primary)]/5 border border-[var(--brand-primary)]/20 flex items-center gap-2.5">
                        <CheckCircle2 className="w-4.5 h-4.5 text-[var(--brand-primary)] shrink-0" />
                        <span className="text-sm text-gray-700 dark:text-zinc-300">
                          Selected:{" "}
                          <span
                            style={{ fontWeight: 600 }}
                            className="text-[var(--brand-primary)]"
                          >
                            {selectedSlotLabel}
                          </span>{" "}
                          on{" "}
                          {selectedDate.toLocaleDateString("en-IN", {
                            weekday: "short",
                            day: "2-digit",
                            month: "short",
                          })}
                        </span>
                      </div>
                    )}

                    <div className="mt-4 pt-3 border-t border-gray-100 dark:border-zinc-800">
                      <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                        Notes for Doctor (optional)
                      </Label>
                      <textarea
                        className="w-full h-16 rounded-lg bg-gray-50 dark:bg-zinc-800/50 border border-gray-200 dark:border-zinc-700 text-xs text-gray-700 dark:text-zinc-300 p-2.5 resize-none placeholder:text-gray-400"
                        placeholder="Describe your symptoms or reason for visit..."
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-zinc-800 flex items-center justify-center mb-3">
                      <CalendarIcon className="w-8 h-8 text-gray-300 dark:text-zinc-600" />
                    </div>
                    <p className="text-sm text-gray-500 dark:text-zinc-400">
                      Select a date to view available time slots
                    </p>
                    <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                      Greyed-out dates are unavailable
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between mt-8 pt-6 border-t border-gray-200 dark:border-zinc-800">
              <Button variant="outline" onClick={handleBack}>
                <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
              </Button>
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                disabled={
                  !selectedBookingLocation || !selectedDate || !selectedSlot
                }
                onClick={handleNext}
              >
                Continue <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 8: REVIEW & PAY */}
        {/*
          Review has to say something.

          This block is gated on `doctor`, so whenever the booking state was
          incomplete the step rendered NOTHING: a blank page under a "Step 4 of
          4" heading, with no error, no explanation and no way forward. Whatever
          emptied the state, a dead end is never the right thing to show — so
          the missing piece is named and the patient is sent back to the step
          that can supply it.
        */}
        {step === 8 && !doctor && (
          <div className="max-w-lg mx-auto">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm p-6 md:p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-900/10 flex items-center justify-center mx-auto mb-4">
                <AlertCircle className="w-6 h-6 text-amber-500" />
              </div>
              <h2
                className="text-lg text-gray-900 dark:text-white mb-2"
                style={{ fontWeight: 600 }}
              >
                We lost part of your booking
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-6">
                Your {missingBookingPiece} is no longer selected, so there is
                nothing to confirm yet. Your details are saved &mdash; pick it
                again and you will come straight back here.
              </p>
              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                onClick={() => setStep(missingBookingStep)}
              >
                <ArrowLeft className="w-4 h-4 mr-1.5" />
                Go back and choose
              </Button>
            </div>
          </div>
        )}

        {step === 8 && doctor && (
          <div className="max-w-lg mx-auto">
            <div className="text-center mb-6">
              <h2
                className="text-lg text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Review & Pay
              </h2>
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Confirm your booking details before final submission
              </p>
            </div>

            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 overflow-hidden shadow-sm">
              {/* Patient Info */}
              <div className="px-5 py-4 border-b border-gray-100 dark:border-zinc-800">
                <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-2">
                  Patient
                </p>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <User className="w-5 h-5 text-[var(--brand-primary)]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {patientName}
                    </div>
                    <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      {patientAge} yrs, {patientGender} &middot; {patientPhone}
                    </div>
                  </div>
                </div>
              </div>

              {/* Appointment Type */}
              {selectedTypeObj && (
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800 flex items-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-lg ${selectedTypeObj.bg} flex items-center justify-center`}
                  >
                    <selectedTypeObj.icon
                      className={`w-4.5 h-4.5 ${selectedTypeObj.color}`}
                    />
                  </div>
                  <div>
                    <p className="text-[0.625rem] uppercase tracking-wider text-gray-400">
                      Appointment Type
                    </p>
                    <span
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {selectedTypeObj.label}
                    </span>
                  </div>
                </div>
              )}

              {selectedProcedureOption && (
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800">
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400">
                    Procedure
                  </p>
                  <div
                    className="text-sm text-gray-900 dark:text-white mt-1"
                    style={{ fontWeight: 500 }}
                  >
                    {selectedProcedureOption.name}
                  </div>
                  <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {selectedProcedureOption.code} -{" "}
                    {selectedProcedureOption.visitType}
                  </div>
                </div>
              )}

              {/* Doctor */}
              <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800 flex items-center gap-3">
                <Avatar className="w-9 h-9">
                  <AvatarFallback
                    className="text-white text-xs"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    {doctor.avatar}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400">
                    Doctor
                  </p>
                  <div
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 500 }}
                  >
                    {ensureDoctorDisplayName(doctor.name)}
                  </div>
                  <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {doctor.department ||
                      doctor.specialization ||
                      "General Medicine"}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                  <MapPin className="w-4.5 h-4.5 text-[var(--brand-primary)]" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400">
                    Location
                  </p>
                  <div
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 500 }}
                  >
                    {selectedBookingLocation?.branchName || "Select a location"}
                  </div>
                  <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {selectedBookingLocation?.departmentName ||
                      doctor.department ||
                      doctor.specialization ||
                      "General Medicine"}
                  </div>
                </div>
              </div>

              {/* Date & Time */}
              <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1">
                      Date
                    </p>
                    <div className="flex items-center gap-1.5">
                      <CalendarIcon className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                      <span
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {selectedDate?.toLocaleDateString("en-IN", {
                          weekday: "short",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  </div>
                  <div>
                    <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1">
                      Time
                    </p>
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                      <span
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {selectedSlotLabel}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {notes && (
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800">
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-1">
                    Notes for Doctor
                  </p>
                  <p className="text-sm text-gray-700 dark:text-zinc-300">
                    {notes}
                  </p>
                </div>
              )}

              {/* Fee Breakdown */}
              <div className="px-5 py-4 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500 dark:text-zinc-400">
                    {selectedProcedureOption
                      ? "Procedure Fee"
                      : "Consultation Fee"}
                  </span>
                  <span className="text-gray-900 dark:text-white">
                    {formatClinicAmount(
                      selectedProcedureOption ? procedureFee : consultFee,
                    )}
                  </span>
                </div>

                {selectedProcedureOption && doctorConsultationFee > 0 ? (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500 dark:text-zinc-400">
                      Consultation Fee
                    </span>
                    <span className="text-gray-900 dark:text-white">
                      {formatClinicAmount(doctorConsultationFee)}
                    </span>
                  </div>
                ) : null}

                <div className="border-t border-gray-200 dark:border-zinc-700 pt-3 mt-2 flex justify-between items-center">
                  <span
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Total Amount
                  </span>
                  <span
                    className="text-xl text-[var(--brand-primary)]"
                    style={{ fontWeight: 700 }}
                  >
                    {formatClinicAmount(consultFee)}
                  </span>
                </div>
              </div>
            </div>

            {/* Pay Button */}
            <div className="mt-5 space-y-3">
              <Button
                className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white h-12 rounded-xl"
                disabled={paymentProcessing}
                onClick={handlePayment}
              >
                {paymentProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Opening
                    secure payment...
                  </>
                ) : (
                  <>
                    {consultFee > 0 ? (
                      <CreditCard className="w-4 h-4 mr-2" />
                    ) : (
                      <Check className="w-4 h-4 mr-2" />
                    )}
                    {consultFee <= 0
                      ? "Confirm booking"
                      : pendingPaymentBooking?.invoiceId
                        ? "Retry Payment"
                        : "Pay & Confirm Booking"}
                  </>
                )}
              </Button>

              {/*
                Payment chrome only when there is a payment.
                A zero-total booking never opens a checkout — its invoice is
                created settled — so naming Razorpay and listing card brands
                under it described something that was not about to happen.
              */}
              {consultFee > 0 ? (
                <>
                  <div className="flex items-center justify-center gap-2">
                    <Shield className="w-3 h-3 text-gray-400" />
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                      Secure checkout powered by Razorpay
                    </span>
                  </div>

                  <div className="flex items-center justify-center gap-3 pt-1">
                    {["UPI", "Cards", "Net Banking", "Wallets"].map((m) => (
                      <span
                        key={m}
                        className="text-[0.625rem] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-center gap-2">
                  <Check className="w-3 h-3 text-green-500" />
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    Nothing to pay for this appointment
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-start mt-8 pt-6 border-t border-gray-200 dark:border-zinc-800">
              <Button variant="outline" onClick={handleBack}>
                <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
              </Button>
            </div>
          </div>
        )}
        </div>

        {/*
          The booking as it stands, always on screen.

          Everything here was already chosen on a screen the visitor has since
          left, so without it the only way to check a choice was to walk back
          through the flow. It fills in as they go and is the one place the fee
          appears before the last step.
        */}
        <aside className="hidden lg:block self-start sticky top-6">
          <div className="rounded-2xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 dark:border-zinc-800">
              <p
                className="text-[0.6875rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                style={{ fontWeight: 600 }}
              >
                Your booking
              </p>
            </div>

            <div className="p-5 space-y-4">
              {summaryRows.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-zinc-500 leading-relaxed">
                  Your choices will appear here as you make them.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {summaryRows.map((row) => (
                    <div key={row.label} className="flex gap-3 items-start">
                      <row.icon className="w-4 h-4 text-gray-400 dark:text-zinc-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                          {row.label}
                        </p>
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {row.value}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {doctor && (
                <>
                  <div className="h-px bg-gray-100 dark:bg-zinc-800" />
                  <div className="flex items-baseline justify-between">
                    <span
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Total
                    </span>
                    <span
                      className="text-lg text-[var(--brand-primary)]"
                      style={{ fontWeight: 700 }}
                    >
                      {consultFee > 0 ? formatClinicAmount(consultFee) : "No fee"}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
