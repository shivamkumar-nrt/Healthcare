import { normalizeAssetUrl } from "@/lib/asset-url";
import { canAccessTenantPath } from "@/lib/tenant-permissions";
import type { TenantAccessManifest } from "@/lib/tenant-navigation-manifest";

/**
 * Pure pieces of Quick Search's data layer — which modules a user may search,
 * and how a hit's secondary line is composed. Kept free of network/service
 * imports so they stay unit-testable.
 */

export type GlobalSearchGroupKey =
  | "patients"
  | "appointments"
  | "invoices"
  | "medicines"
  | "staff";

export interface GlobalSearchHit {
  id: string;
  group: GlobalSearchGroupKey;
  /** Primary line — the name/number a user would search by. */
  title: string;
  /** Secondary line — identifiers and context. */
  subtitle: string;
  /** Optional short status/amount chip. */
  badge?: string;
  /** The person's photo (patients, staff); the group icon shows without one. */
  imageUrl?: string;
  /** Tenant-relative route this hit opens. */
  url: string;
}

export interface GlobalSearchGroupResult {
  key: GlobalSearchGroupKey;
  label: string;
  /** Route the module-level "see all" affordance points at. */
  modulePath: string;
  hits: GlobalSearchHit[];
}

export interface GlobalSearchSourceMeta {
  key: GlobalSearchGroupKey;
  label: string;
  /**
   * Module route used both as the permission gate and as the "see all"
   * destination — if the user cannot access it, the source is not queried.
   */
  modulePath: string;
}

export const GLOBAL_SEARCH_MIN_QUERY_LENGTH = 2;

/** Display order of the data groups in the palette. */
export const GLOBAL_SEARCH_SOURCES: GlobalSearchSourceMeta[] = [
  { key: "patients", label: "Patients", modulePath: "/patients/all-patients" },
  { key: "appointments", label: "Appointments", modulePath: "/opd/appointments" },
  { key: "invoices", label: "Invoices", modulePath: "/billing/invoices" },
  { key: "medicines", label: "Medicines", modulePath: "/pharmacy/medicines" },
  { key: "staff", label: "Team", modulePath: "/team/staff" },
];

/**
 * Sources the signed-in user is allowed to search. Gating here (rather than
 * letting the request 403) keeps Quick Search from hinting at the existence of
 * records in modules the user cannot open.
 */
export function getPermittedGlobalSearchSources(
  access: TenantAccessManifest,
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): GlobalSearchSourceMeta[] {
  return GLOBAL_SEARCH_SOURCES.filter((source) =>
    canAccessTenantPath(
      access,
      source.modulePath,
      permissionSlugs,
      planFeatureSlugs,
    ),
  );
}

export function isSearchableGlobalQuery(query: string): boolean {
  return query.trim().length >= GLOBAL_SEARCH_MIN_QUERY_LENGTH;
}

export function formatSearchDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatSearchCurrency(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return `₹${value.toLocaleString("en-IN")}`;
}

/** A stored photo as a servable `/public/uploads/...` URL; none when absent. */
export function searchHitImageUrl(
  value: string | null | undefined,
): string | undefined {
  return normalizeAssetUrl(value) || undefined;
}

/** Joins the non-empty parts of a hit's secondary line. */
export function joinHitParts(parts: Array<string | null | undefined>): string {
  return parts.filter((part) => Boolean(part && part.trim())).join(" · ");
}
