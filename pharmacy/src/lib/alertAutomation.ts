/**
 * The Automation tab on `/alerts`: what the pharmacy's scheduler does on its
 * own, when, whether the clinic has it switched on, and what it did last.
 *
 * The settings live on the POS settings row (`alertSettings`, returned by
 * `GET pharmacy/pos/settings` with defaults filled in) and the last runs come
 * from `GET pharmacy/jobs/runs`. The rules mirror the backend's
 * `pharmacy.alert-settings.ts`: anything absent is the default, and the
 * defaults are what the jobs did before settings existed.
 *
 * No JSX, so `node --test` can load it.
 */

export const AUTOMATION_TAB = 'automation';

export type AutomationJob =
  | 'expiry-quarantine'
  | 'near-expiry-digest'
  | 'refill-reminders'
  | 'course-nudges'
  | 'cold-chain-check'
  | 'stock-watch'
  | 'owner-digest'
  | 'dues-watch'
  | 'transit-watch';

export interface AlertSettings {
  customerDues: { enabled: boolean; minOutstanding: number; minAgeDays: number };
  supplierDues: { enabled: boolean; dueWithinDays: number; includeOverdue: boolean };
  transitOverdue: { enabled: boolean; olderThanDays: number };
  nearExpiry: { enabled: boolean };
  stockWatch: { enabled: boolean };
  coldChain: { enabled: boolean };
  ownerDigest: { enabled: boolean };
}

export type AlertSettingKey = keyof AlertSettings;

export type AlertSettingsPatch = {
  [K in AlertSettingKey]?: Partial<AlertSettings[K]>;
};

/** One row of `GET pharmacy/jobs/runs`. */
export interface JobRun {
  job: AutomationJob | string;
  hour: number;
  lastRunOn: string | null;
  lastRunSucceeded: boolean | null;
  lastRunNote: string | null;
  lastRunAffected: number | null;
}

/** Same bounds the API validates. */
export const ALERT_SETTING_BOUNDS = {
  minOutstanding: { min: 0, max: 10_000_000 },
  minAgeDays: { min: 0, max: 365 },
  dueWithinDays: { min: 0, max: 90 },
  olderThanDays: { min: 1, max: 90 },
} as const;

export type ThresholdField = keyof typeof ALERT_SETTING_BOUNDS;

export function defaultAlertSettings(): AlertSettings {
  return {
    customerDues: { enabled: true, minOutstanding: 500, minAgeDays: 30 },
    supplierDues: { enabled: true, dueWithinDays: 3, includeOverdue: true },
    transitOverdue: { enabled: true, olderThanDays: 3 },
    nearExpiry: { enabled: true },
    stockWatch: { enabled: true },
    coldChain: { enabled: true },
    ownerDigest: { enabled: true },
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

const num = (value: unknown, fallback: number) => {
  const parsed = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * The settings as the API returned them, defaults filled in for anything
 * missing - an API older than the settings sends none at all.
 */
export function normaliseAlertSettings(raw: unknown): AlertSettings {
  const d = defaultAlertSettings();
  const src = isRecord(raw) ? raw : {};
  const section = (key: AlertSettingKey) => (isRecord(src[key]) ? (src[key] as Record<string, unknown>) : {});
  const c = section('customerDues');
  const s = section('supplierDues');
  const t = section('transitOverdue');
  return {
    customerDues: {
      enabled: bool(c.enabled, d.customerDues.enabled),
      minOutstanding: num(c.minOutstanding, d.customerDues.minOutstanding),
      minAgeDays: num(c.minAgeDays, d.customerDues.minAgeDays),
    },
    supplierDues: {
      enabled: bool(s.enabled, d.supplierDues.enabled),
      dueWithinDays: num(s.dueWithinDays, d.supplierDues.dueWithinDays),
      includeOverdue: bool(s.includeOverdue, d.supplierDues.includeOverdue),
    },
    transitOverdue: {
      enabled: bool(t.enabled, d.transitOverdue.enabled),
      olderThanDays: num(t.olderThanDays, d.transitOverdue.olderThanDays),
    },
    nearExpiry: { enabled: bool(section('nearExpiry').enabled, true) },
    stockWatch: { enabled: bool(section('stockWatch').enabled, true) },
    coldChain: { enabled: bool(section('coldChain').enabled, true) },
    ownerDigest: { enabled: bool(section('ownerDigest').enabled, true) },
  };
}

export interface AutomationDefinition {
  /** Unique per row; the dues job has two rows, one per setting. */
  id: string;
  job: AutomationJob;
  label: string;
  description: string;
  /** Null for a job the clinic cannot switch off here. */
  settingKey: AlertSettingKey | null;
  /** Who it reaches, in words. */
  audience: string;
  /** Where the alert is dealt with, inside this app. */
  href: string | null;
}

/** In the order they run through the day. */
export const AUTOMATIONS: readonly AutomationDefinition[] = [
  {
    id: 'expiry-quarantine',
    job: 'expiry-quarantine',
    label: 'Expired stock quarantine',
    description: 'Takes expired batches out of sellable stock and tells stock staff to pull them.',
    settingKey: null,
    audience: 'Stock and expiry staff',
    href: '/inventory/expiry',
  },
  {
    id: 'near-expiry',
    job: 'near-expiry-digest',
    label: 'Near-expiry digest',
    description: 'Batches expiring within 30 / 60 / 90 / 180 days, with the value at risk.',
    settingKey: 'nearExpiry',
    audience: 'Stock and expiry staff',
    href: '/alerts?type=expiry',
  },
  {
    id: 'cold-chain',
    job: 'cold-chain-check',
    label: 'Cold-chain check',
    description: 'Fridges and cold rooms with no temperature reading in the last day.',
    settingKey: 'coldChain',
    audience: 'Stock staff',
    href: '/storage-locations',
  },
  {
    id: 'transit',
    job: 'transit-watch',
    label: 'Transfers overdue',
    description: 'Stock transfers still in transit after the set number of days, or never dated.',
    settingKey: 'transitOverdue',
    audience: 'Stock and multi-location staff',
    href: '/alerts?type=transfer',
  },
  {
    id: 'refill-reminders',
    job: 'refill-reminders',
    label: 'Refill reminders',
    description: 'Messages patients three days before their medicine runs out, with their consent.',
    settingKey: null,
    audience: 'Patients',
    href: '/reminders',
  },
  {
    id: 'customer-dues',
    job: 'dues-watch',
    label: 'Customer dues',
    description: 'Customers owing at least the set amount on a bill at least the set number of days old.',
    settingKey: 'customerDues',
    audience: 'Accounts and payment staff',
    href: '/alerts?type=outstanding',
  },
  {
    id: 'supplier-dues',
    job: 'dues-watch',
    label: 'Supplier bills due',
    description: 'Supplier bills falling due within the set number of days, and optionally those overdue.',
    settingKey: 'supplierDues',
    audience: 'Accounts and payment staff',
    href: '/alerts?type=outstanding',
  },
  {
    id: 'course-nudges',
    job: 'course-nudges',
    label: 'Long-course review nudges',
    description: 'Asks patients on a long course to book their review before the next month is dispensed.',
    settingKey: null,
    audience: 'Patients',
    href: null,
  },
  {
    id: 'stock-watch',
    job: 'stock-watch',
    label: 'Stock watch',
    description: 'Items at or below reorder level, and stock that has not moved.',
    settingKey: 'stockWatch',
    audience: 'Stock staff',
    href: '/alerts?type=reorder',
  },
  {
    id: 'owner-digest',
    job: 'owner-digest',
    label: 'Day-end digest',
    description: "The day's sales, payment modes, cash in hand and stock-outs, per branch.",
    settingKey: 'ownerDigest',
    audience: 'Accounts staff',
    href: '/alerts?type=business',
  },
];

/** Built-in schedule, used until the runs endpoint answers. */
export const DEFAULT_JOB_HOURS: Record<AutomationJob, number> = {
  'expiry-quarantine': 6,
  'near-expiry-digest': 9,
  'cold-chain-check': 9,
  'transit-watch': 9,
  'refill-reminders': 10,
  'dues-watch': 10,
  'course-nudges': 11,
  'stock-watch': 15,
  'owner-digest': 21,
};

/** `9` → `09:00`: clinic-local, 24-hour, as the counter reads a timetable. */
export function formatJobHour(hour: number): string {
  const h = Number.isFinite(hour) ? Math.min(23, Math.max(0, Math.trunc(hour))) : 0;
  return `${String(h).padStart(2, '0')}:00`;
}

/** Whether the row is on; null for jobs that are always on. */
export function automationEnabled(definition: AutomationDefinition, settings: AlertSettings): boolean | null {
  return definition.settingKey ? settings[definition.settingKey].enabled : null;
}

export type RunTone = 'success' | 'danger' | 'muted';

/** One line for "last run", from the job's run row. */
export function describeLastRun(run: JobRun | undefined | null): { label: string; detail: string | null; tone: RunTone } {
  if (!run || !run.lastRunOn) {
    return { label: 'Not run yet', detail: null, tone: 'muted' };
  }
  if (run.lastRunSucceeded === false) {
    return { label: `Failed ${run.lastRunOn}`, detail: run.lastRunNote, tone: 'danger' };
  }
  return { label: `Ran ${run.lastRunOn}`, detail: run.lastRunNote, tone: 'success' };
}

/** A threshold outside the API's bounds, as a message per field. */
export function validateAlertSettings(draft: AlertSettings): Partial<Record<ThresholdField, string>> {
  const errors: Partial<Record<ThresholdField, string>> = {};
  const check = (field: ThresholdField, value: number, integer: boolean) => {
    const { min, max } = ALERT_SETTING_BOUNDS[field];
    if (!Number.isFinite(value)) {
      errors[field] = 'Enter a number.';
    } else if (integer && !Number.isInteger(value)) {
      errors[field] = 'Whole days only.';
    } else if (value < min || value > max) {
      errors[field] = `Between ${min.toLocaleString('en-IN')} and ${max.toLocaleString('en-IN')}.`;
    }
  };
  check('minOutstanding', draft.customerDues.minOutstanding, false);
  check('minAgeDays', draft.customerDues.minAgeDays, true);
  check('dueWithinDays', draft.supplierDues.dueWithinDays, true);
  check('olderThanDays', draft.transitOverdue.olderThanDays, true);
  return errors;
}

/**
 * Only what changed, section by section - or null when nothing did.
 *
 * Sending only the edited fields keeps the stored document to what the clinic
 * actually chose, so a default improved in a later release still reaches it.
 */
export function buildAlertSettingsPatch(saved: AlertSettings, draft: AlertSettings): AlertSettingsPatch | null {
  const patch: Record<string, Record<string, boolean | number>> = {};
  for (const key of Object.keys(draft) as AlertSettingKey[]) {
    const before = saved[key] as Record<string, boolean | number>;
    const after = draft[key] as Record<string, boolean | number>;
    for (const field of Object.keys(after)) {
      if (after[field] !== before[field]) {
        patch[key] = { ...(patch[key] ?? {}), [field]: after[field] };
      }
    }
  }
  return Object.keys(patch).length ? (patch as AlertSettingsPatch) : null;
}
