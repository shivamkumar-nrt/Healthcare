/**
 * The Custom Report Builder and Report Scheduler reads and writes, typed to
 * what backend/src/modules-tenant/pharmacy/pharmacy-report-builder.controller.ts
 * returns (response DTOs in dto/report-builder.dto.ts).
 *
 * These throw rather than swallow: an empty preview after a refused or failed
 * run would read as "nothing matched".
 *
 * No JSX, so `node --test` can load it.
 */

import {
  apiDelete,
  apiDownloadBase64,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  toQueryString,
  type Paginated,
} from '../http';

const P = '/pharmacy/report-builder';

export type ReportFieldType = 'string' | 'number' | 'date' | 'enum';

export type ReportFilterOp =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'in'
  | 'notIn'
  | 'contains'
  | 'startsWith'
  | 'isNull'
  | 'notNull';

export type ReportAggregateFn = 'count' | 'countDistinct' | 'sum' | 'avg' | 'min' | 'max';

export interface ReportFieldDef {
  key: string;
  label: string;
  type: ReportFieldType;
  enumValues?: string[];
  groupable: boolean;
  aggregates: ReportAggregateFn[];
  filterOps: ReportFilterOp[];
  /** Present only for callers allowed to see it; the catalogue omits the rest. */
  sensitivity?: 'cost';
}

export interface ReportDatasetDef {
  key: string;
  label: string;
  description: string;
  /** False for clinic-wide data (purchasing), which takes no branch. */
  branchScoped: boolean;
  /** Null for a point-in-time snapshot the date range does not apply to. */
  dateFieldLabel: string | null;
  fields: ReportFieldDef[];
}

export interface ReportLimits {
  maxRangeDays: number;
  maxColumns: number;
  maxGroupBy: number;
  maxFilters: number;
  maxAggregates: number;
  maxSort: number;
  maxScreenRows: number;
  maxExportRows: number;
}

export interface ReportCatalogue {
  datasets: ReportDatasetDef[];
  limits: ReportLimits;
}

export interface ReportFilterSpec {
  field: string;
  op: ReportFilterOp;
  value?: string | number | Array<string | number>;
}

export interface ReportSpec {
  dataset: string;
  columns: string[];
  filters?: ReportFilterSpec[];
  groupBy?: string[];
  aggregates?: Array<{ field: string; fn: ReportAggregateFn }>;
  sort?: Array<{ field?: string; aggAlias?: string; dir: 'asc' | 'desc' }>;
  dateFrom: string;
  dateTo: string;
  limit?: number;
  branchId?: string;
}

export type ReportCell = string | number | null;

export interface ReportResult {
  dataset: string;
  columns: Array<{ key: string; label: string; type: ReportFieldType }>;
  rows: Array<Record<string, ReportCell>>;
  rowCount: number;
  truncated: boolean;
  limit: number;
  period: { from: string; to: string };
  branchId: string | null;
}

export type ReportVisibility = 'private' | 'shared';

export interface SavedReport {
  id: string;
  name: string;
  dataset: string;
  visibility: ReportVisibility;
  spec: ReportSpec;
  ownerUserId: string;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly';
export type ScheduleRangePreset = 'yesterday' | 'last7' | 'lastMonth' | 'mtd';

export interface ReportSchedule {
  id: string;
  reportDefinitionId: string;
  reportName: string | null;
  frequency: ScheduleFrequency;
  hour: number;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  rangePreset: ScheduleRangePreset;
  format: 'csv';
  recipients: string[];
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdBy: string;
  canEdit: boolean;
  createdAt: string;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface ScheduleInput {
  reportDefinitionId: string;
  frequency: ScheduleFrequency;
  hour: number;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  rangePreset: ScheduleRangePreset;
  recipients: string[];
  enabled?: boolean;
}

export type ReportRunStatus = 'SENT' | 'PARTIAL' | 'FAILED' | 'SKIPPED';

export interface ReportRun {
  id: string;
  scheduleId: string;
  startedAt: string;
  finishedAt: string | null;
  status: ReportRunStatus;
  rowCount: number;
  recipientCount: number;
  failureReason: string | null;
  triggeredBy: 'schedule' | 'manual';
}

export const reportBuilderApi = {
  catalogue: () => apiGet<ReportCatalogue>(`${P}/datasets`),

  preview: (spec: ReportSpec) => apiPost<ReportResult>(`${P}/preview`, spec),

  listReports: (page = 1, limit = 100) =>
    apiGetPaginated<SavedReport>(`${P}/reports${toQueryString({ page, limit })}`),

  createReport: (input: { name: string; visibility: ReportVisibility; spec: ReportSpec }) =>
    apiPost<SavedReport>(`${P}/reports`, input),

  updateReport: (
    id: string,
    input: Partial<{ name: string; visibility: ReportVisibility; spec: ReportSpec }>,
  ) => apiPatch<SavedReport>(`${P}/reports/${encodeURIComponent(id)}`, input),

  deleteReport: (id: string) => apiDelete<null>(`${P}/reports/${encodeURIComponent(id)}`),

  runReport: (id: string, overrides: { dateFrom?: string; dateTo?: string; branchId?: string } = {}) =>
    apiPost<ReportResult>(`${P}/reports/${encodeURIComponent(id)}/run`, overrides),

  /** Server-side CSV of up to 50,000 rows, saved straight to the browser. */
  exportReport: (id: string, range: { dateFrom?: string; dateTo?: string }, fallbackName: string) =>
    apiDownloadBase64(
      `${P}/reports/${encodeURIComponent(id)}/export${toQueryString({ format: 'csv', ...range })}`,
      fallbackName,
    ),

  listSchedules: (page = 1, limit = 100): Promise<Paginated<ReportSchedule>> =>
    apiGetPaginated<ReportSchedule>(`${P}/schedules${toQueryString({ page, limit })}`),

  createSchedule: (input: ScheduleInput) => apiPost<ReportSchedule>(`${P}/schedules`, input),

  updateSchedule: (id: string, input: Partial<Omit<ScheduleInput, 'reportDefinitionId'>>) =>
    apiPatch<ReportSchedule>(`${P}/schedules/${encodeURIComponent(id)}`, input),

  deleteSchedule: (id: string) => apiDelete<null>(`${P}/schedules/${encodeURIComponent(id)}`),

  runScheduleNow: (id: string) => apiPost<ReportRun>(`${P}/schedules/${encodeURIComponent(id)}/run-now`),

  listRuns: (id: string, page = 1, limit = 20) =>
    apiGetPaginated<ReportRun>(
      `${P}/schedules/${encodeURIComponent(id)}/runs${toQueryString({ page, limit, sortBy: 'startedAt:DESC' })}`,
    ),
};
