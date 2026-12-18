"use client";

/**
 * Browser-side calls for the portal's OTC storefront. Relative `/api/v1` paths
 * through the proxy, like every other portal call; the tenant is the host the
 * portal is served on and the patient is the signed-in session — neither is
 * ever sent in a request.
 */
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";
import type { PatientPharmacyOrderPayload } from "@/components/tenant/features/patient-portal/patient-pharmacy.validation";

// TODO: regenerate api types — backend was unavailable. These mirror the
// backend's PatientStorefrontResponseDto, PatientCatalogueItemResponseDto and
// PatientOnlineOrderResponseDto (modules-tenant/pharmacy-storefront/dto).
export interface PatientStorefront {
  enabled: boolean;
  allowPickup: boolean;
  allowHomeDelivery: boolean;
  deliveryCharge: number;
  freeDeliveryAbove: number | null;
  minOrderValue: number;
  restrictsPincodes: boolean;
  holdHours: number;
  notes: string | null;
  pharmacyName: string | null;
  /** Whether the pharmacy's bill rounds its total to the nearest rupee. */
  roundToRupee: boolean;
}

export interface PatientPharmacyCatalogueItem {
  id: string;
  name: string;
  genericName: string;
  strength: string;
  dosageForm: string | null;
  packSize: string;
  manufacturer: string;
  mrp: number;
  sellingPrice: number;
  /** Per unit, GST included, as the pharmacy's checkout prices it. */
  unitPriceInclTax: number;
  inStock: boolean;
}

export interface PatientPharmacyOrderLine {
  medicineId: string;
  medicineName: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface PatientPharmacyOrder {
  id: string;
  code: string;
  status: string;
  paymentStatus: string;
  paymentLinkUrl: string | null;
  fulfilment: "pickup" | "delivery";
  deliveryAddress: string | null;
  pincode: string | null;
  items: PatientPharmacyOrderLine[];
  subtotal: number;
  deliveryCharge: number;
  totalAmount: number;
  notes: string | null;
  holdUntil: string;
  createdAt: string;
  canCancel: boolean;
}

const BASE = "/patient-portal/pharmacy";

/**
 * The portal's `?tenantSlug` hint, passed through as-is. The backend only uses
 * it to choose among the signed-in patient's own clinics and refuses one that
 * is not theirs, so it can never widen what the patient reaches.
 */
function withClinic(path: string, tenantSlug?: string | null): string {
  if (!tenantSlug) {
    return path;
  }
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}tenantSlug=${encodeURIComponent(tenantSlug)}`;
}

export function getPatientStorefront(
  tenantSlug?: string | null,
): Promise<PatientStorefront> {
  return clientApi<PatientStorefront>(withClinic(BASE, tenantSlug));
}

export function getPatientPharmacyCatalogue(input: {
  page: number;
  search: string;
  tenantSlug?: string | null;
}): Promise<PaginatedData<PatientPharmacyCatalogueItem>> {
  const params = new URLSearchParams({
    page: String(input.page),
    limit: "24",
    sortBy: "name:ASC",
  });
  if (input.search.trim()) {
    params.set("search", input.search.trim());
  }
  return clientPaginatedApi<PatientPharmacyCatalogueItem>(
    withClinic(`${BASE}/catalogue?${params.toString()}`, input.tenantSlug),
  );
}

export function placePatientPharmacyOrder(
  payload: PatientPharmacyOrderPayload,
  tenantSlug?: string | null,
): Promise<PatientPharmacyOrder> {
  return clientApi<PatientPharmacyOrder>(
    withClinic(`${BASE}/orders`, tenantSlug),
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function getPatientPharmacyOrders(
  page: number,
  tenantSlug?: string | null,
): Promise<PaginatedData<PatientPharmacyOrder>> {
  const params = new URLSearchParams({
    page: String(page),
    limit: "10",
    sortBy: "createdAt:DESC",
  });
  return clientPaginatedApi<PatientPharmacyOrder>(
    withClinic(`${BASE}/orders?${params.toString()}`, tenantSlug),
  );
}

export function cancelPatientPharmacyOrder(
  orderId: string,
  tenantSlug?: string | null,
): Promise<PatientPharmacyOrder> {
  return clientApi<PatientPharmacyOrder>(
    withClinic(`${BASE}/orders/${encodeURIComponent(orderId)}/cancel`, tenantSlug),
    { method: "POST", body: JSON.stringify({}) },
  );
}
