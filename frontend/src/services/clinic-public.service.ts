import { BRAND_FALLBACK } from "@/lib/brand-colors";
import { clientApi } from "@/lib/client-api";
import { normalizeAssetUrl } from "@/lib/asset-url";

export interface PublicClinicSettings {
  tenantId: string;
  clinicName: string;
  tagline: string;
  description: string | null;
  currency: string;
  primaryColor: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  phoneNumber: string | null;
  emailAddress: string;
  website: string | null;
}

export interface PublicDoctorScheduleSession {
  id: string;
  day: string;
  startTime: string;
  endTime: string;
  type: string;
  slotDuration: number;
  maxPatientsPerSlot: number;
}

export interface PublicDoctorListItem {
  id: string;
  name: string;
  avatar: string;
  specialization: string | null;
  department: string | null;
  designation: string | null;
  qualification: string | null;
  experience: string | null;
  consultationFee: number;
  branch: string | null;
  workingDays: string | null;
  workingHours: string | null;
}

export interface PublicDoctorDetail extends PublicDoctorListItem {
  licenseNo: string | null;
  bio: string | null;
  scheduleSessions: PublicDoctorScheduleSession[];
}

export interface PublicContactEnquiryPayload {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
}

export interface PublicContactEnquiryResponse {
  id: string;
  submitted: boolean;
  telecrmSyncStatus: string;
}

export const PUBLIC_CLINIC_SETTINGS_FALLBACK: PublicClinicSettings = {
  tenantId: "",
  clinicName: "Klinivate Healthcare",
  tagline: "Advanced Multi-Specialty Hospital",
  description: null,
  currency: "INR",
  primaryColor: BRAND_FALLBACK.primary,
  logoUrl: null,
  faviconUrl: null,
  phoneNumber: "+91 80 4567 8900",
  emailAddress: "info@klinivate.com",
  website: null,
};

export function normalizePublicClinicSettings(
  settings: Partial<PublicClinicSettings> | null | undefined,
): PublicClinicSettings {
  return {
    ...PUBLIC_CLINIC_SETTINGS_FALLBACK,
    ...(settings ?? {}),
    logoUrl: normalizeAssetUrl(settings?.logoUrl ?? null),
    faviconUrl: normalizeAssetUrl(settings?.faviconUrl ?? null),
  };
}

export function ensureDoctorDisplayName(
  name: string | null | undefined,
): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) {
    return "Assigned Doctor";
  }

  return trimmed;
}

export async function getPublicDoctorProfile(
  doctorId: string,
): Promise<PublicDoctorDetail> {
  return clientApi<PublicDoctorDetail>(
    `/patient-portal/public/doctors/${doctorId}`,
    {
      cache: "no-store",
    },
  );
}

export async function submitPublicContactEnquiry(
  payload: PublicContactEnquiryPayload,
): Promise<PublicContactEnquiryResponse> {
  return clientApi<PublicContactEnquiryResponse>(
    "/patient-portal/public/contact-enquiries",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

/** A branch as the clinic's public website shows it (GET /patient-portal/public/branches). */
export interface PublicClinicBranch {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  operatingHours: string | null;
  isPrimary: boolean;
}

/** The branch the header and footer speak for: the primary one, else the first. */
export function pickPrimaryBranch(
  branches: readonly PublicClinicBranch[],
): PublicClinicBranch | null {
  return branches.find((branch) => branch.isPrimary) ?? branches[0] ?? null;
}

/** A Google Maps search link for a branch address; null without an address. */
export function buildDirectionsUrl(
  branch: Pick<PublicClinicBranch, "name" | "address">,
): string | null {
  if (!branch.address) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${branch.name}, ${branch.address}`,
  )}`;
}
