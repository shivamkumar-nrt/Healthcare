/**
 * `GET /pharmacy/storage-locations/stock` - items, units and value per room,
 * rack, shelf and bin. Kept apart from `pharmacyApi.ts` like the other stock
 * view clients.
 */

import { apiGetSafe, toQueryString } from '../http';
import type { RackStockReport } from '../rackStock';

export const rackStockApi = {
  /**
   * The branch's tree with rolled-up figures. `storageLocationId` adds the
   * items on that node and beneath it; `includeUnplaced` lists the in-stock
   * items standing on no shelf. Null when the read fails.
   */
  stock(params: {
    branchId?: string;
    storageLocationId?: string;
    includeUnplaced?: boolean;
    withStockOnly?: boolean;
  }): Promise<RackStockReport | null> {
    return apiGetSafe<RackStockReport | null>(
      `/pharmacy/storage-locations/stock${toQueryString(params)}`,
      null,
    );
  },
};
