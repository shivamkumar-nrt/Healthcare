/**
 * Auto-posting status and "Post missing" (pharmacy-auto-posting.controller.ts).
 *
 * Kept out of `accountsApi.ts` so the books' calls and this one maintenance
 * screen can change independently. Reads throw, as every books read does: a
 * status that failed to load must not look like "nothing missing".
 */

import { apiGet, apiPost, toQueryString } from '../http';

const BASE = '/pharmacy/accounting/auto-posting';

/** One source document type — POS bills, supplier bills and so on. */
export interface AutoPostingSourceStatus {
  sourceType: string;
  label: string;
  documents: number;
  posted: number;
  missing: number;
}

/** `getStatus` in pharmacy.auto-posting.service.ts. */
export interface AutoPostingStatus {
  from: string;
  to: string;
  /** False until the books have been opened; nothing posts before then. */
  chartReady: boolean;
  sources: AutoPostingSourceStatus[];
  totalDocuments: number;
  totalMissing: number;
}

export interface AutoPostingRunType {
  sourceType: string;
  label: string;
  documents: number;
  vouchers: number;
  failed: number;
}

/** `run` in pharmacy.auto-posting.service.ts. */
export interface AutoPostingRunResult {
  dryRun: boolean;
  from: string;
  to: string;
  documentsChecked: number;
  vouchersPosted: number;
  failedCount: number;
  byType: AutoPostingRunType[];
  failures: Array<{ sourceType: string; sourceId: string; reason: string }>;
  /** More documents were waiting than one run handles; run again. */
  moreRemaining: boolean;
}

export interface AutoPostingPeriod {
  from?: string;
  to?: string;
}

export const autoPostingApi = {
  /** `tenant:pharmacy.accounting:read`, clinic-wide users only. */
  status(period: AutoPostingPeriod = {}) {
    return apiGet<AutoPostingStatus>(`${BASE}/status${toQueryString({ ...period })}`);
  },

  /** `tenant:pharmacy.billing:payment`, clinic-wide users only. */
  run(period: AutoPostingPeriod & { dryRun: boolean }) {
    return apiPost<AutoPostingRunResult>(`${BASE}/run`, period);
  },
};
