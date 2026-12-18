import { directoryApiQuery, type DirectoryQuery } from "@/lib/directory-query";
import { serverFetch } from "@/lib/server-api";
import type { components } from "@/types/openapi.generated";

/*
 * Server-side reads of the platform-wide hospital and doctor directory.
 *
 * The directory pages are server-rendered so search engines index real
 * content; every call goes through serverFetch() like all server-side backend
 * traffic. The endpoints are public and take no tenant, so nothing here
 * depends on the visitor's session.
 */

// Response shapes of backend/src/modules/public-directory, from the generated
// OpenAPI types. Consent-gated fields are null or empty unless the doctor
// agreed to publish them.
type Schemas = components["schemas"];

export type DirectoryHospitalRef = Schemas["DirectoryHospitalRefDto"];
export type DirectoryHospital = Schemas["DirectoryHospitalListItemDto"];
export type DirectoryBranch = Schemas["DirectoryBranchDto"];
export type DirectoryDoctor = Schemas["DirectoryDoctorListItemDto"];
export type DirectorySession = Schemas["DirectoryScheduleSessionDto"];
export type DirectoryDoctorDetail = Schemas["DirectoryDoctorDetailDto"];
export type DirectoryDepartment = Schemas["DirectoryDepartmentDto"];
export type DirectoryHospitalStats = Schemas["DirectoryHospitalStatsDto"];
export type DirectoryContentItem = Schemas["DirectoryContentItemDto"];
export type DirectoryHospitalContent = Schemas["DirectoryHospitalContentDto"];
export type DirectoryHospitalDetail = Schemas["DirectoryHospitalDetailDto"];
export type DirectoryFacet = Schemas["DirectoryFacetDto"];
export type DirectoryFilters = Schemas["DirectoryFiltersDto"];

export interface DirectoryPage<T> {
  items: T[];
  totalItems: number;
  totalPages: number;
  currentPage: number;
  itemsPerPage: number;
}

export {
  DOCTOR_GENDERS,
  DOCTOR_SORTS,
  FEE_RANGES,
  HOSPITAL_SORTS,
  PAGE_SIZES,
  directoryApiQuery,
  doctorFilterParams,
  parseDirectoryQuery,
  type DirectoryQuery,
} from "@/lib/directory-query";

/** Directory data changes slowly; a short cache keeps search pages fast. */
const REVALIDATE_SECONDS = 120;

type Envelope<T> = {
  data?: T | null;
  meta?: {
    totalItems?: number;
    totalPages?: number;
    currentPage?: number;
    itemsPerPage?: number;
  };
};

function toSearch(query: DirectoryQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(directoryApiQuery(query))) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

async function read<T>(endpoint: string): Promise<Envelope<T> | null> {
  try {
    const response = await serverFetch(endpoint, {
      next: { revalidate: REVALIDATE_SECONDS },
    });
    if (!response.ok) return null;
    return (await response.json()) as Envelope<T>;
  } catch {
    return null;
  }
}

async function readPage<T>(
  endpoint: string,
  query: DirectoryQuery,
): Promise<DirectoryPage<T> | null> {
  const payload = await read<T[]>(`${endpoint}${toSearch(query)}`);
  if (!payload || !Array.isArray(payload.data)) return null;
  return {
    items: payload.data,
    totalItems: payload.meta?.totalItems ?? payload.data.length,
    totalPages: payload.meta?.totalPages ?? 1,
    currentPage: payload.meta?.currentPage ?? 1,
    itemsPerPage: payload.meta?.itemsPerPage ?? payload.data.length,
  };
}

export function getDirectoryHospitals(query: DirectoryQuery) {
  return readPage<DirectoryHospital>("/directory/hospitals", query);
}

export function getDirectoryDoctors(query: DirectoryQuery) {
  return readPage<DirectoryDoctor>("/directory/doctors", query);
}

export async function getDirectoryFilters(): Promise<DirectoryFilters> {
  const payload = await read<DirectoryFilters>("/directory/filters");
  return (
    payload?.data ?? {
      specialties: [],
      cities: [],
      languages: [],
      hospitalCount: 0,
      doctorCount: 0,
    }
  );
}

export async function getDirectoryHospital(
  slug: string,
): Promise<DirectoryHospitalDetail | null> {
  if (!/^[a-z0-9-]{1,63}$/i.test(slug)) return null;
  const payload = await read<DirectoryHospitalDetail>(
    `/directory/hospitals/${encodeURIComponent(slug.toLowerCase())}`,
  );
  return payload?.data ?? null;
}

export async function getDirectoryDoctor(
  id: string,
): Promise<DirectoryDoctorDetail | null> {
  const payload = await read<DirectoryDoctorDetail>(
    `/directory/doctors/${encodeURIComponent(id)}`,
  );
  return payload?.data ?? null;
}
