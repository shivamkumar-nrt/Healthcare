import type {
  PatientBookingConsultationType,
  PatientBookingDoctorMeta,
  PatientBookingTenant,
  PatientPortalClinic,
} from "@/services/patient-portal.service";

export type PatientBookingClinicOption = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  address: string;
  logo: string;
  rating: number | null;
  doctors: number | null;
  specialties: string[];
};

export type LockedPrescriptionFollowUpContext = {
  source: "prescription";
  prescriptionId: string;
  tenantId: string;
  tenantSlug: string;
  doctorId: string;
  branchId: string;
  departmentId: string;
  followUpDate: string | null;
};

export type LockedPrescriptionFollowUpResolution =
  | {
      status: "ready";
      clinicId: string;
      doctorId: string;
      branchId: string;
      departmentId: string;
    }
  | {
      status: "blocked";
      reason:
        | "invalid_context"
        | "clinic_unavailable"
        | "doctor_unavailable"
        | "location_unavailable";
      message: string;
    };

const PATIENT_BOOK_ROUTE = "/book";

export function formatLocalDateOnly(input: Date): string {
  const year = input.getFullYear();
  const month = `${input.getMonth() + 1}`.padStart(2, "0");
  const day = `${input.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function buildPatientBookingClinicOptions(input: {
  tenants: PatientBookingTenant[];
  clinics: PatientPortalClinic[];
}): PatientBookingClinicOption[] {
  const clinicById = new Map(
    input.clinics.map((clinic) => [clinic.id, clinic]),
  );
  const clinicBySlug = new Map(
    input.clinics.map((clinic) => [clinic.slug, clinic]),
  );

  return input.tenants.map((tenant) => {
    const linkedClinic =
      clinicById.get(tenant.id) ?? clinicBySlug.get(tenant.slug);
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      currency: linkedClinic?.currency ?? "INR",
      address: linkedClinic?.address ?? titleCaseSlug(tenant.slug),
      logo: linkedClinic?.logo ?? initials(tenant.name),
      rating:
        typeof linkedClinic?.rating === "number" ? linkedClinic.rating : null,
      doctors:
        typeof linkedClinic?.doctors === "number" ? linkedClinic.doctors : null,
      specialties: linkedClinic?.specialties ?? [],
    };
  });
}

export function buildPrescriptionFollowUpBookingUrl(input: {
  prescriptionId: string;
  tenantId: string;
  tenantSlug: string;
  doctorId: string;
  branchId: string;
  departmentId: string;
  followUpDate?: string | null;
}): string {
  const params = new URLSearchParams({
    source: "prescription",
    prescriptionId: input.prescriptionId,
    tenantId: input.tenantId,
    tenantSlug: input.tenantSlug,
    doctorId: input.doctorId,
    branchId: input.branchId,
    departmentId: input.departmentId,
  });

  if (input.followUpDate?.trim()) {
    params.set("followUpDate", input.followUpDate);
  }

  return `${PATIENT_BOOK_ROUTE}?${params.toString()}`;
}

export function parseLockedPrescriptionFollowUpParams(input: {
  source: string | null;
  prescriptionId: string | null;
  tenantId: string | null;
  tenantSlug: string | null;
  doctorId: string | null;
  branchId: string | null;
  departmentId: string | null;
  followUpDate: string | null;
}): LockedPrescriptionFollowUpContext | null {
  if (input.source !== "prescription") {
    return null;
  }

  if (
    !input.prescriptionId ||
    !input.tenantId ||
    !input.tenantSlug ||
    !input.doctorId ||
    !input.branchId ||
    !input.departmentId
  ) {
    return null;
  }

  return {
    source: "prescription",
    prescriptionId: input.prescriptionId,
    tenantId: input.tenantId,
    tenantSlug: input.tenantSlug,
    doctorId: input.doctorId,
    branchId: input.branchId,
    departmentId: input.departmentId,
    followUpDate: input.followUpDate,
  };
}

export function resolveLockedPrescriptionFollowUp(input: {
  context: LockedPrescriptionFollowUpContext | null;
  clinics: PatientBookingClinicOption[];
  doctors: PatientBookingDoctorMeta[];
}): LockedPrescriptionFollowUpResolution {
  if (!input.context) {
    return {
      status: "blocked",
      reason: "invalid_context",
      message: "This follow-up prescription is missing the booking context.",
    };
  }

  const clinic = input.clinics.find(
    (item) =>
      item.id === input.context?.tenantId ||
      item.slug === input.context?.tenantSlug,
  );
  if (!clinic) {
    return {
      status: "blocked",
      reason: "clinic_unavailable",
      message:
        "The original clinic is not available for patient booking right now.",
    };
  }

  const doctor = input.doctors.find(
    (item) => item.id === input.context?.doctorId,
  );
  if (!doctor) {
    return {
      status: "blocked",
      reason: "doctor_unavailable",
      message:
        "The original doctor is not available for online follow-up booking right now.",
    };
  }

  const location = doctor.locations.find(
    (item) =>
      item.branchId === input.context?.branchId &&
      item.departmentId === input.context?.departmentId,
  );
  if (!location) {
    return {
      status: "blocked",
      reason: "location_unavailable",
      message:
        "The original follow-up location is no longer bookable for this doctor.",
    };
  }

  return {
    status: "ready",
    clinicId: clinic.id,
    doctorId: doctor.id,
    branchId: location.branchId,
    departmentId: location.departmentId,
  };
}

export function resolvePreferredBookingClinicId(input: {
  preferredTenantId?: string | null;
  preferredTenantSlug: string | null;
  clinics: PatientBookingClinicOption[];
}): string {
  if (input.preferredTenantId) {
    return (
      input.clinics.find((clinic) => clinic.id === input.preferredTenantId)
        ?.id ?? ""
    );
  }

  if (!input.preferredTenantSlug) {
    return "";
  }

  return (
    input.clinics.find((clinic) => clinic.slug === input.preferredTenantSlug)
      ?.id ?? ""
  );
}

export function getFutureFollowUpDate(
  value: string | null | undefined,
  today = new Date(),
): Date | undefined {
  if (!value?.trim()) {
    return undefined;
  }

  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  const normalizedToday = new Date(today);
  normalizedToday.setHours(0, 0, 0, 0);
  if (date < normalizedToday) {
    return undefined;
  }

  return date;
}

function titleCaseSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function initials(value: string): string {
  return value
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/**
 * The cheapest and dearest consultation a doctor offers, for the doctor card.
 * A doctor without priced consultation types has the one base fee.
 */
export function doctorFeeRange(
  doctor: Pick<PatientBookingDoctorMeta, "fee" | "consultationTypes">,
): { min: number; max: number } {
  const amounts = doctor.consultationTypes
    .map((type) => type.amount)
    .filter((amount) => amount > 0);
  if (!amounts.length) {
    return { min: doctor.fee, max: doctor.fee };
  }
  return { min: Math.min(...amounts), max: Math.max(...amounts) };
}

/**
 * Which consultation to preselect once a doctor is chosen.
 *
 * One offered: that one, there is nothing to ask. Several: none, so the
 * patient has to pick, except on a locked prescription follow-up, which
 * skips the doctor step and so preselects the follow-up (else the first).
 */
export function defaultConsultationTypeId(
  types: readonly PatientBookingConsultationType[],
  options: { followUp: boolean },
): string {
  if (types.length === 1) {
    return types[0].id;
  }
  if (!options.followUp || !types.length) {
    return "";
  }
  const followUp = types.find((type) => /follow/i.test(type.name));
  return (followUp ?? types[0]).id;
}

type PortalSlotCapacity = {
  isAvailable: boolean;
  availableCount?: number;
  maxPatientsPerSlot?: number;
};

/**
 * Why a slot can or cannot be taken, and how many places it has left.
 *
 * A doctor can see more than one patient in the same slot, so a slot is only
 * "full" once every place is taken. The API also closes a slot whose time has
 * already passed today; that one is "passed", not booked.
 */
export function portalSlotState(slot: PortalSlotCapacity): {
  state: "open" | "full" | "passed";
  /** Only once a shared slot is partly taken; an untouched one says nothing. */
  placesLeft: number | null;
} {
  const capacity = slot.maxPatientsPerSlot ?? 1;
  const left = slot.availableCount ?? (slot.isAvailable ? capacity : 0);
  if (left <= 0) {
    return { state: "full", placesLeft: null };
  }
  if (!slot.isAvailable) {
    return { state: "passed", placesLeft: null };
  }
  return {
    state: "open",
    placesLeft: capacity > 1 && left < capacity ? left : null,
  };
}

/**
 * A time slot on the booking and reschedule screens: free ones in light
 * green, full ones in light red, passed ones greyed (neither clickable), the
 * chosen one in the brand colour - so a patient sees at a glance what is open.
 */
export function portalSlotClass(
  slot: PortalSlotCapacity,
  selected: boolean,
): string {
  const { state } = portalSlotState(slot);
  const base =
    "flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-3 py-1.5 text-xs leading-tight transition-all";
  if (state === "passed") {
    return `${base} cursor-not-allowed border-gray-200 bg-gray-50 text-gray-300 dark:border-zinc-800 dark:bg-zinc-800/30 dark:text-zinc-600`;
  }
  if (state === "full") {
    return `${base} cursor-not-allowed border-rose-200 bg-rose-50 text-rose-400 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-400/80`;
  }
  if (selected) {
    return `${base} border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-lg shadow-[var(--brand-primary)]/20`;
  }
  return `${base} border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300`;
}
