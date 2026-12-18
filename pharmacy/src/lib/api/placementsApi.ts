/**
 * `GET|PUT /pharmacy/medicines/:id/placements` - which shelves an item stands
 * on in a branch, one of them primary. Kept apart from `pharmacyApi.ts` like
 * the other stock view clients.
 */

import { apiGet, apiPut, toQueryString } from '../http';

export interface ItemPlacement {
  id: string;
  branchId: string;
  storageLocationId: string;
  storageFullCode: string | null;
  storageName: string | null;
  isRefrigerated: boolean;
  /** False once the shelf is retired; the item may still stand on it. */
  isActive: boolean;
  isPrimary: boolean;
  createdAt: string;
}

export interface ItemPlacements {
  medicineId: string;
  branchId: string | null;
  placements: ItemPlacement[];
  /** The item-level shelf older screens read: the latest primary anywhere. */
  legacyStorageLocationId: string | null;
}

export interface PlacementWriteRow {
  storageLocationId: string;
  isPrimary: boolean;
}

export const placementsApi = {
  /** Throws on failure: an empty list after a refused read would look like "on no shelf". */
  list(medicineId: string, branchId: string): Promise<ItemPlacements> {
    return apiGet<ItemPlacements>(
      `/pharmacy/medicines/${encodeURIComponent(medicineId)}/placements${toQueryString({ branchId })}`,
    );
  },

  /** Replaces the item's shelves in the branch; an empty list takes it off all of them. */
  replace(medicineId: string, body: { branchId: string; locations: PlacementWriteRow[] }): Promise<ItemPlacements> {
    return apiPut<ItemPlacements>(`/pharmacy/medicines/${encodeURIComponent(medicineId)}/placements`, body);
  },
};
