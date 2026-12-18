/**
 * Typed access for the E-commerce screen: the patient-portal storefront's
 * settings, which items are sold online, and the orders patients placed.
 *
 * Backend: `modules-tenant/pharmacy-storefront` (`/pharmacy/storefront/*`).
 * Reads throw rather than degrade to empty, like the other screen APIs: an
 * empty catalogue after a refused read would look like "nothing listed".
 */

import { apiGet, apiGetPaginated, apiPatch, apiPut, type Paginated, toQueryString, type QueryValue } from '../http';

const P = '/pharmacy/storefront';

/** `StorefrontSettingsResponseDto`. */
export interface StorefrontSettings {
  enabled: boolean;
  fulfilmentBranchId: string | null;
  fulfilmentPharmacyId: string | null;
  deliveryCharge: number;
  freeDeliveryAbove: number | null;
  minOrderValue: number;
  serviceablePincodes: string[];
  allowPickup: boolean;
  allowHomeDelivery: boolean;
  holdHours: number;
  notes: string | null;
  /** The clinic runs counters; a fulfilment counter is then required to open. */
  multiplePharmacies: boolean;
  updatedAt: string | null;
}

/** `UpdateStorefrontSettingsDto`. */
export type StorefrontSettingsInput = Omit<StorefrontSettings, 'multiplePharmacies' | 'updatedAt'>;

/** `StorefrontCatalogueItemResponseDto`. No cost, batch or supplier fields exist on it. */
export interface StorefrontCatalogueItem {
  id: string;
  code: string;
  name: string;
  genericName: string;
  strength: string;
  dosageForm: string | null;
  packSize: string;
  manufacturer: string;
  schedule: string;
  otc: boolean;
  onlineListed: boolean;
  notListableReason: string | null;
  mrp: number;
  sellingPrice: number;
  /** Sellable units at the fulfilment counter, net of holds. */
  availableQty: number;
  /** What `availableQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** Last change to the item record, for the Date modified column. */
  updatedAt?: string;
}

/** `StorefrontOrderSummaryResponseDto`. */
export interface StorefrontOrderSummary {
  held: number;
  paid: number;
  collected: number;
  released: number;
  expired: number;
  openValue: number;
}

/** `StorefrontStaffOrderResponseDto`. */
export interface StorefrontOrder {
  id: string;
  reservationId: string;
  code: string;
  customerName: string | null;
  fulfilment: 'pickup' | 'delivery';
  deliveryAddress: string | null;
  pincode: string | null;
  status: string;
  paymentStatus: string;
  subtotal: number;
  deliveryCharge: number;
  totalAmount: number;
  notes: string | null;
  createdAt: string;
  updatedAt?: string;
}

export const storefrontApi = {
  getSettings(): Promise<StorefrontSettings> {
    return apiGet<StorefrontSettings>(`${P}/settings`);
  },

  saveSettings(payload: StorefrontSettingsInput): Promise<StorefrontSettings> {
    return apiPut<StorefrontSettings>(`${P}/settings`, payload);
  },

  listCatalogue(params: Record<string, QueryValue>): Promise<Paginated<StorefrontCatalogueItem>> {
    return apiGetPaginated<StorefrontCatalogueItem>(`${P}/catalogue${toQueryString(params)}`);
  },

  setListing(medicineIds: string[], listed: boolean): Promise<{ updated: number; listed: boolean }> {
    return apiPatch<{ updated: number; listed: boolean }>(`${P}/catalogue`, { medicineIds, listed });
  },

  orderSummary(): Promise<StorefrontOrderSummary> {
    return apiGet<StorefrontOrderSummary>(`${P}/orders/summary`);
  },

  listOrders(params: Record<string, QueryValue>): Promise<Paginated<StorefrontOrder>> {
    return apiGetPaginated<StorefrontOrder>(`${P}/orders${toQueryString(params)}`);
  },
};
