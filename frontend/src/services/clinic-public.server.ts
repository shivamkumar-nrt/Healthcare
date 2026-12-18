import { serverFetch } from "@/lib/server-api";
import {
  normalizePublicClinicSettings,
  type PublicClinicSettings,
  type PublicDoctorDetail,
  type PublicDoctorListItem,
  type PublicClinicBranch,
} from "./clinic-public.service";
import {
  DEFAULT_CMS_LANDING,
  DEFAULT_CMS_NAVIGATION,
  type CmsLandingResponse,
  type CmsNavigationResponse,
} from "./cms-landing.service";

type ApiEnvelope<T> = {
  data?: T;
  message?: string;
  error?: string;
};

type ServerFetchOptions = RequestInit & {
  next?: {
    revalidate?: number | false;
    tags?: string[];
  };
};

export const CMS_LANDING_CACHE_TAG = "cms-landing";
export const CMS_NAVIGATION_CACHE_TAG = "cms-navigation";
export const CMS_PAGES_CACHE_TAG = "cms-pages";
export const PUBLIC_CMS_REVALIDATE_SECONDS = 300;

async function readServerPayload<T>(
  endpoint: string,
  options: ServerFetchOptions = { cache: "no-store" },
): Promise<T> {
  const response = await serverFetch(endpoint, options);
  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<T>;

  if (!response.ok) {
    throw new Error(payload.message || payload.error || "Request failed");
  }

  return payload.data as T;
}

function normalizeNullableClinicSettings(
  settings: PublicClinicSettings | null,
): PublicClinicSettings | null {
  if (!settings?.tenantId) {
    return null;
  }

  return normalizePublicClinicSettings(settings);
}

function normalizeDoctorListItem(
  doctor: PublicDoctorListItem,
): PublicDoctorListItem {
  return {
    ...doctor,
    avatar: doctor.avatar || doctor.name.slice(0, 2).toUpperCase(),
    consultationFee:
      typeof doctor.consultationFee === "number" &&
      Number.isFinite(doctor.consultationFee)
        ? doctor.consultationFee
        : 0,
  };
}

function normalizeDoctorDetail(doctor: PublicDoctorDetail): PublicDoctorDetail {
  return {
    ...normalizeDoctorListItem(doctor),
    licenseNo: doctor.licenseNo ?? null,
    bio: doctor.bio ?? null,
    scheduleSessions: Array.isArray(doctor.scheduleSessions)
      ? doctor.scheduleSessions
      : [],
  };
}

export async function getServerPublicClinicSettings(): Promise<PublicClinicSettings> {
  try {
    const settings = await readServerPayload<PublicClinicSettings | null>(
      "/settings/general/public",
    );
    return normalizePublicClinicSettings(settings);
  } catch {
    return normalizePublicClinicSettings(null);
  }
}

export async function getServerPublicClinicSettingsOrNull(): Promise<PublicClinicSettings | null> {
  try {
    const settings = await readServerPayload<PublicClinicSettings | null>(
      "/settings/general/public",
    );
    return normalizeNullableClinicSettings(settings);
  } catch {
    return null;
  }
}

export async function getServerPublicDoctors(): Promise<PublicDoctorListItem[]> {
  try {
    const doctors = await readServerPayload<PublicDoctorListItem[]>(
      "/patient-portal/public/doctors",
    );
    if (!Array.isArray(doctors)) {
      return [];
    }

    return doctors.map(normalizeDoctorListItem);
  } catch {
    return [];
  }
}

export async function getServerPublicDoctorProfile(
  doctorId: string,
): Promise<PublicDoctorDetail | null> {
  try {
    const doctor = await readServerPayload<PublicDoctorDetail>(
      `/patient-portal/public/doctors/${doctorId}`,
    );
    return normalizeDoctorDetail(doctor);
  } catch {
    return null;
  }
}

export async function getServerPublicCmsLanding(): Promise<CmsLandingResponse> {
  try {
    const landing = await readServerPayload<CmsLandingResponse | null>(
      "/cms/landing/public",
      {
        next: {
          revalidate: PUBLIC_CMS_REVALIDATE_SECONDS,
          tags: [CMS_LANDING_CACHE_TAG, CMS_PAGES_CACHE_TAG],
        },
      },
    );
    if (!landing?.sections?.length) {
      return DEFAULT_CMS_LANDING;
    }
    return landing;
  } catch {
    return DEFAULT_CMS_LANDING;
  }
}

export async function getServerPublicCmsNavigation(): Promise<CmsNavigationResponse> {
  try {
    const navigation = await readServerPayload<CmsNavigationResponse | null>(
      "/cms/navigation/public",
      {
        next: {
          revalidate: PUBLIC_CMS_REVALIDATE_SECONDS,
          tags: [CMS_NAVIGATION_CACHE_TAG, CMS_PAGES_CACHE_TAG],
        },
      },
    );
    if (!navigation?.items?.length) {
      return DEFAULT_CMS_NAVIGATION;
    }
    return navigation;
  } catch {
    return DEFAULT_CMS_NAVIGATION;
  }
}

/** The clinic's public branches (address, phone, hours); [] when unavailable. */
export async function getServerPublicBranches(): Promise<PublicClinicBranch[]> {
  try {
    const branches = await readServerPayload<PublicClinicBranch[]>(
      "/patient-portal/public/branches",
    );
    return Array.isArray(branches) ? branches : [];
  } catch {
    return [];
  }
}
