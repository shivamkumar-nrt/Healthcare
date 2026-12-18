/**
 * The endpoints behind the inventory stock views: dashboard, ledger,
 * adjustments and stock takes, valuation.
 *
 * Kept apart from `pharmacyApi.ts` so these screens could be built alongside
 * others without editing the shared client; typed to what the controller and
 * service actually send (backend/src/modules-tenant/pharmacy).
 */

import {
  apiDownloadBase64,
  apiGet,
  apiGetAllPagesSafe,
  apiGetPaginatedSafe,
  apiGetSafe,
  apiPost,
  apiPut,
  toQueryString,
  type AllPages,
  type Paginated,
  type QueryValue,
} from '../http';
import type {
  CompanyWiseStock,
  LedgerMovement,
  StockBalanceRow,
  StockLocationType,
} from '../inventoryStock';
import type { ClosingStockReport, ValuationReport } from '../inventoryStockValuation';
import type { CountLinePayload, StockTake, StockTakeStatus } from '../inventoryStockTake';

const P = '/pharmacy';

type Query = Record<string, QueryValue>;

/** The API's page cap; a larger `limit` is clamped, not refused. */
export const LEDGER_MAX_PAGE_SIZE = 100;

export const inventoryStockApi = {
  /** `GET stock-balances` - one row per item, batch and place. Tenant-wide unless filtered. */
  stockBalances(
    params: {
      locationType?: StockLocationType;
      pharmacyId?: string;
      warehouseId?: string;
      medicineId?: string;
    } = {},
  ): Promise<StockBalanceRow[]> {
    return apiGetSafe<StockBalanceRow[]>(`${P}/stock-balances${toQueryString(params)}`, []);
  },

  /** `GET stock/company-wise` - tenant-wide; the endpoint takes a search and nothing else. */
  companyWiseStock(search?: string): Promise<CompanyWiseStock | null> {
    return apiGetSafe<CompanyWiseStock | null>(
      `${P}/stock/company-wise${toQueryString({ search: search?.trim() })}`,
      null,
    );
  },

  /** One page of `GET stock-transactions`. `params` from `ledgerQuery` plus paging. */
  ledgerPage(params: Query): Promise<Paginated<LedgerMovement>> {
    return apiGetPaginatedSafe<LedgerMovement>(`${P}/stock-transactions${toQueryString(params)}`);
  },

  /**
   * `GET stock-transactions/export` - the ledger as CSV, built on the server
   * with the same `filter.*`, `search` and `sortBy` as the list, up to 10,000
   * rows. Cost columns are dropped for a user without costs:read. Saves the
   * file and resolves to its name; throws if the export fails.
   */
  exportLedger(params: Query): Promise<string> {
    return apiDownloadBase64(`${P}/stock-transactions/export${toQueryString(params)}`, 'stock-ledger.csv');
  },

  /**
   * Every page of the ledger for the filters, up to `maxPages` of 100 - for a
   * running view, or the export's fallback when the server export fails.
   */
  ledgerAll(params: Query, maxPages = 50): Promise<AllPages<LedgerMovement>> {
    return apiGetAllPagesSafe<LedgerMovement>(
      (page) =>
        `${P}/stock-transactions${toQueryString({ ...params, limit: LEDGER_MAX_PAGE_SIZE, page })}`,
      maxPages,
    );
  },

  /**
   * `GET stock-takes` - the newest 100, optionally one status. Each row
   * carries `pharmacyName` / `warehouseName` / `departmentStoreName`.
   */
  stockTakes(status?: StockTakeStatus | ''): Promise<StockTake[]> {
    return apiGetSafe<StockTake[]>(`${P}/stock-takes${toQueryString({ status })}`, []);
  },

  /** `GET stock-takes/:id` - the sheet with its lines. Throws, so a failed open is reported. */
  stockTake(id: string): Promise<StockTake> {
    return apiGet<StockTake>(`${P}/stock-takes/${id}`);
  },

  /** `POST stock-takes` - snapshots system quantities at one place (or everywhere). */
  startStockTake(body: {
    pharmacyId?: string;
    warehouseId?: string;
    rackFilter?: string;
    notes?: string;
  }): Promise<StockTake> {
    return apiPost<StockTake>(`${P}/stock-takes`, body);
  },

  /** `PUT stock-takes/:id/counts` - saves counts; `submit` sends the sheet for approval. */
  recordStockTakeCounts(
    id: string,
    body: { lines: CountLinePayload[]; submit?: boolean },
  ): Promise<StockTake> {
    return apiPut<StockTake>(`${P}/stock-takes/${id}/counts`, body);
  },

  /** `POST stock-takes/:id/approve` - posts the variance. Not by the person who counted. */
  approveStockTake(id: string): Promise<StockTake> {
    return apiPost<StockTake>(`${P}/stock-takes/${id}/approve`, {});
  },

  /**
   * `POST stock-takes/:id/cancel` - abandons a Counting or Submitted sheet
   * (an approved one is refused). Nothing moves; the reason goes on the
   * activity log.
   */
  cancelStockTake(id: string, reason?: string): Promise<StockTake> {
    return apiPost<StockTake>(`${P}/stock-takes/${id}/cancel`, reason?.trim() ? { reason: reason.trim() } : {});
  },

  /**
   * `GET reports/stock-valuation` - all four bases at once. `pharmacyId` or
   * `warehouseId` values only the stock held at that place (from its
   * balances); neither means every location.
   */
  stockValuation(
    params: { category?: string | null; pharmacyId?: string; warehouseId?: string } = {},
  ): Promise<ValuationReport | null> {
    return apiGetSafe<ValuationReport | null>(
      `${P}/reports/stock-valuation${toQueryString({
        category: params.category || undefined,
        pharmacyId: params.pharmacyId,
        warehouseId: params.warehouseId,
      })}`,
      null,
    );
  },

  /**
   * `GET reports/closing-stock?asOfDate=` - `branchId` narrows it to that
   * branch's counters and warehouses (balances and the movements rewound
   * alike). Rows carry the printed `batchNumber`.
   */
  closingStock(asOfDate: string, branchId?: string | null): Promise<ClosingStockReport | null> {
    return apiGetSafe<ClosingStockReport | null>(
      `${P}/reports/closing-stock${toQueryString({ asOfDate, branchId: branchId || undefined })}`,
      null,
    );
  },
};
