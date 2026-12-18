/**
 * The Custom Report Builder's screen logic, kept free of React so it can be
 * tested with `node --test`.
 *
 * The builder edits a draft - plain strings straight from the inputs - and
 * turns it into the backend's structured spec only when the report is run or
 * saved. Checking a value here is for a friendly message next to the filter;
 * the server re-validates every key, operator and value against its own
 * registry regardless, so nothing here is a security boundary.
 */

import type {
  ReportAggregateFn,
  ReportDatasetDef,
  ReportFieldDef,
  ReportFilterOp,
  ReportFilterSpec,
  ReportRunStatus,
  ReportSchedule,
  ReportSpec,
  ScheduleFrequency,
  ScheduleRangePreset,
} from './api/reportBuilderApi';

/** The route gate: the Reports tab's permission or accounting read. */
export const REPORT_BUILDER_SLUGS = [
  'tenant:nav.pharmacy.reports:read',
  'tenant:pharmacy.accounting:read',
] as const;

export const OP_LABELS: Record<ReportFilterOp, string> = {
  eq: 'is',
  neq: 'is not',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  between: 'between',
  in: 'is any of',
  notIn: 'is none of',
  contains: 'contains',
  startsWith: 'starts with',
  isNull: 'is empty',
  notNull: 'is not empty',
};

export const AGGREGATE_LABELS: Record<ReportAggregateFn, string> = {
  count: 'Count',
  countDistinct: 'Distinct count',
  sum: 'Sum',
  avg: 'Average',
  min: 'Min',
  max: 'Max',
};

export interface FilterDraft {
  id: string;
  field: string;
  op: ReportFilterOp;
  /** The single value, or the lower bound of `between`. */
  value: string;
  /** The upper bound of `between`. */
  value2: string;
  /** Picked values for `in` / `notIn` on an enum. */
  values: string[];
}

export interface AggregateDraft {
  field: string;
  fn: ReportAggregateFn;
}

export interface BuilderDraft {
  dataset: string;
  mode: 'detail' | 'grouped';
  columns: string[];
  groupBy: string[];
  aggregates: AggregateDraft[];
  filters: FilterDraft[];
  /** An output key: a field key, or an aggregate key such as `sum__total_amount`. */
  sortKey: string;
  sortDir: 'asc' | 'desc';
  dateFrom: string;
  dateTo: string;
  branchId: string;
  limit: number;
}

export function emptyDraft(dataset: string, dateFrom: string, dateTo: string): BuilderDraft {
  return {
    dataset,
    mode: 'detail',
    columns: [],
    groupBy: [],
    aggregates: [],
    filters: [],
    sortKey: '',
    sortDir: 'desc',
    dateFrom,
    dateTo,
    branchId: '',
    limit: 200,
  };
}

/** Mirrors the backend's `aggregateKey`. */
export function aggregateKey(aggregate: AggregateDraft): string {
  return `${aggregate.fn}__${aggregate.field === '*' ? 'all' : aggregate.field}`;
}

export function aggregateLabel(aggregate: AggregateDraft, fields: readonly ReportFieldDef[]): string {
  if (aggregate.field === '*') return 'Row count';
  const field = fields.find((entry) => entry.key === aggregate.field);
  return `${AGGREGATE_LABELS[aggregate.fn]} of ${field?.label ?? aggregate.field}`;
}

/** Whole days from `from` to `to`, both ends counted. */
export function rangeDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER = /^-?\d+(\.\d+)?$/;

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function parseScalar(field: ReportFieldDef, raw: string): Parsed<string | number> {
  const text = raw.trim();
  if (!text) return { ok: false, error: `Enter a value for ${field.label}.` };
  if (field.type === 'number') {
    return NUMBER.test(text) ? { ok: true, value: Number(text) } : { ok: false, error: `${field.label} needs a number.` };
  }
  if (field.type === 'date') {
    return ISO_DATE.test(text) ? { ok: true, value: text } : { ok: false, error: `${field.label} needs a date.` };
  }
  if (field.type === 'enum' && !(field.enumValues ?? []).includes(text)) {
    return { ok: false, error: `Pick a value for ${field.label}.` };
  }
  return text.length > 200
    ? { ok: false, error: `${field.label} is limited to 200 characters.` }
    : { ok: true, value: text };
}

/** One filter row as the API takes it, or why it cannot be sent yet. */
export function parseFilter(field: ReportFieldDef | undefined, draft: FilterDraft): Parsed<ReportFilterSpec> {
  if (!field) return { ok: false, error: 'Pick a field to filter on.' };
  if (!field.filterOps.includes(draft.op)) {
    return { ok: false, error: `"${OP_LABELS[draft.op]}" does not apply to ${field.label}.` };
  }
  if (draft.op === 'isNull' || draft.op === 'notNull') {
    return { ok: true, value: { field: field.key, op: draft.op } };
  }
  if (draft.op === 'between') {
    const low = parseScalar(field, draft.value);
    if (!low.ok) return low;
    const high = parseScalar(field, draft.value2);
    if (!high.ok) return high;
    if (low.value > high.value) return { ok: false, error: `${field.label}: the first value is larger than the second.` };
    return { ok: true, value: { field: field.key, op: 'between', value: [low.value, high.value] } };
  }
  if (draft.op === 'in' || draft.op === 'notIn') {
    const raw = field.type === 'enum' ? draft.values : draft.value.split(',').map((entry) => entry.trim()).filter(Boolean);
    if (raw.length === 0) return { ok: false, error: `Choose at least one value for ${field.label}.` };
    if (raw.length > 50) return { ok: false, error: `At most 50 values for ${field.label}.` };
    const values: Array<string | number> = [];
    for (const entry of raw) {
      const parsed = parseScalar(field, entry);
      if (!parsed.ok) return parsed;
      values.push(parsed.value);
    }
    return { ok: true, value: { field: field.key, op: draft.op, value: values } };
  }
  const parsed = parseScalar(field, draft.value);
  if (!parsed.ok) return parsed;
  return { ok: true, value: { field: field.key, op: draft.op, value: parsed.value } };
}

/** The output keys a report can be sorted by, with their labels. */
export function sortOptions(draft: BuilderDraft, dataset: ReportDatasetDef): Array<{ key: string; label: string }> {
  const label = (key: string) => dataset.fields.find((field) => field.key === key)?.label ?? key;
  if (draft.mode === 'detail') return draft.columns.map((key) => ({ key, label: label(key) }));
  return [
    ...draft.groupBy.map((key) => ({ key, label: label(key) })),
    ...draft.aggregates.map((aggregate) => ({
      key: aggregateKey(aggregate),
      label: aggregateLabel(aggregate, dataset.fields),
    })),
  ];
}

/** The draft as the API's spec, or the first thing stopping it. */
export function draftToSpec(
  draft: BuilderDraft,
  dataset: ReportDatasetDef,
  limits: { maxRangeDays: number },
): Parsed<ReportSpec> {
  if (!draft.dateFrom || !draft.dateTo) return { ok: false, error: 'Choose a date range.' };
  if (draft.dateFrom > draft.dateTo) return { ok: false, error: 'The start date is after the end date.' };
  if (rangeDays(draft.dateFrom, draft.dateTo) > limits.maxRangeDays) {
    return { ok: false, error: `The date range can cover at most ${limits.maxRangeDays} days.` };
  }

  const grouped = draft.mode === 'grouped';
  if (!grouped && draft.columns.length === 0) return { ok: false, error: 'Choose at least one column.' };
  if (grouped && draft.groupBy.length === 0 && draft.aggregates.length === 0) {
    return { ok: false, error: 'Choose something to group by or a total to show.' };
  }

  const filters: ReportFilterSpec[] = [];
  for (const filter of draft.filters) {
    const parsed = parseFilter(
      dataset.fields.find((field) => field.key === filter.field),
      filter,
    );
    if (!parsed.ok) return parsed;
    filters.push(parsed.value);
  }

  const spec: ReportSpec = {
    dataset: dataset.key,
    columns: grouped ? [] : [...draft.columns],
    dateFrom: draft.dateFrom,
    dateTo: draft.dateTo,
    limit: draft.limit,
  };
  if (filters.length) spec.filters = filters;
  if (grouped) {
    if (draft.groupBy.length) spec.groupBy = [...draft.groupBy];
    if (draft.aggregates.length) spec.aggregates = draft.aggregates.map((entry) => ({ ...entry }));
  }
  const sortable = sortOptions(draft, dataset).map((option) => option.key);
  if (draft.sortKey && sortable.includes(draft.sortKey)) {
    const isAggregate =
      grouped && draft.aggregates.some((aggregate) => aggregateKey(aggregate) === draft.sortKey);
    spec.sort = [isAggregate ? { aggAlias: draft.sortKey, dir: draft.sortDir } : { field: draft.sortKey, dir: draft.sortDir }];
  }
  if (draft.branchId && dataset.branchScoped) spec.branchId = draft.branchId;
  return { ok: true, value: spec };
}

let filterSeq = 0;
/** A fresh filter row id; only needs to be unique within the screen. */
export function newFilterId(): string {
  filterSeq += 1;
  return `f${filterSeq}`;
}

/** A saved spec back into an editable draft. Unknown keys are dropped. */
export function specToDraft(spec: ReportSpec, dataset: ReportDatasetDef): BuilderDraft {
  const known = new Set(dataset.fields.map((field) => field.key));
  const grouped = Boolean(spec.groupBy?.length || spec.aggregates?.length);
  const sort = spec.sort?.[0];
  return {
    dataset: dataset.key,
    mode: grouped ? 'grouped' : 'detail',
    columns: (spec.columns ?? []).filter((key) => known.has(key)),
    groupBy: (spec.groupBy ?? []).filter((key) => known.has(key)),
    aggregates: (spec.aggregates ?? []).filter((entry) => entry.field === '*' || known.has(entry.field)),
    filters: (spec.filters ?? [])
      .filter((filter) => known.has(filter.field))
      .map((filter) => {
        const value = filter.value;
        const list = Array.isArray(value) ? value.map(String) : [];
        return {
          id: newFilterId(),
          field: filter.field,
          op: filter.op,
          value: Array.isArray(value)
            ? filter.op === 'between'
              ? String(value[0] ?? '')
              : list.join(', ')
            : value === undefined
              ? ''
              : String(value),
          value2: filter.op === 'between' && Array.isArray(value) ? String(value[1] ?? '') : '',
          values: filter.op === 'in' || filter.op === 'notIn' ? list : [],
        };
      }),
    sortKey: sort?.field ?? sort?.aggAlias ?? '',
    sortDir: sort?.dir ?? 'desc',
    dateFrom: spec.dateFrom,
    dateTo: spec.dateTo,
    branchId: spec.branchId ?? '',
    limit: spec.limit ?? 200,
  };
}

// ---------------------------------------------------------------------------
// Scheduler
// ---------------------------------------------------------------------------

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export const FREQUENCY_LABELS: Record<ScheduleFrequency, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export const RANGE_PRESET_LABELS: Record<ScheduleRangePreset, string> = {
  yesterday: 'Yesterday',
  last7: 'Last 7 days',
  lastMonth: 'Last month',
  mtd: 'Month to date (to yesterday)',
};

export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

/** "Every Monday at 08:00 IST". */
export function describeSchedule(
  schedule: Pick<ReportSchedule, 'frequency' | 'hour' | 'dayOfWeek' | 'dayOfMonth'>,
): string {
  const at = `at ${hourLabel(schedule.hour)} IST`;
  if (schedule.frequency === 'weekly') return `Every ${WEEKDAYS[schedule.dayOfWeek ?? 1]} ${at}`;
  if (schedule.frequency === 'monthly') return `Monthly on day ${schedule.dayOfMonth ?? 1} ${at}`;
  return `Daily ${at}`;
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Addresses from a comma/newline separated box, de-duplicated. */
export function parseRecipients(text: string): { emails: string[]; invalid: string[] } {
  const entries = text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const entry of entries) {
    if (!EMAIL.test(entry)) invalid.push(entry);
    else if (!emails.includes(entry)) emails.push(entry);
  }
  return { emails, invalid };
}

export const RUN_STATUS_TONES: Record<ReportRunStatus, 'success' | 'warning' | 'danger' | 'muted'> = {
  SENT: 'success',
  PARTIAL: 'warning',
  FAILED: 'danger',
  SKIPPED: 'muted',
};

const RUN_REASONS: Record<string, string> = {
  report_deleted: 'The saved report was deleted.',
  owner_inactive: "The schedule's creator is no longer active.",
  report_not_visible_to_owner: 'The report was made private by its owner.',
  owner_lost_access: "The schedule's creator no longer has access to this report.",
  report_invalid_or_too_slow: 'The report is no longer valid, or took too long to build.',
  report_failed: 'The report could not be built.',
  email_unavailable: 'Email delivery is not available.',
  email_delivery_failed: 'The mail server refused one or more recipients.',
  channel_disabled: 'Email is switched off for scheduled reports in notification settings.',
  notification_settings_missing: 'Notification settings are not configured.',
  missing_email_recipient: 'A recipient address was missing.',
  no_recipients: 'The schedule has no recipients.',
};

/** A run's reason codes in words. */
export function describeRunReason(reason: string | null): string {
  if (!reason) return '';
  return reason
    .split(',')
    .map((code) => RUN_REASONS[code.trim()] ?? code.trim())
    .join(' ');
}
