import type { TaxRate, TaxRateInput } from './pharmacyApi';

/**
 * What the HSN & GST master decides without React.
 *
 * The master is dated: a rate change is a new row with its own effective
 * date, never an edit, so an old invoice reprints with the tax it charged.
 * The list shows one row per HSN — the one in force today — and keeps the
 * older ones as its history.
 */

/** The date the GST rate cut (GST 2.0) took effect: the rates below are from it. */
export const GST_REFORM_DATE = '2025-09-22';

/**
 * The HSN codes a pharmacy bills under, with the GST each attracts from
 * 22-09-2025. Offered as a starting list; each rate stays editable before it
 * is added, and the clinic's CA has the last word.
 */
export const COMMON_HSN: ReadonlyArray<{ code: string; description: string; ratePercent: number }> = [
  { code: '3004', description: 'Medicaments in measured doses (tablets, capsules, creams, syrups, injections)', ratePercent: 5 },
  { code: '3003', description: 'Medicaments not in measured doses (bulk)', ratePercent: 5 },
  { code: '3002', description: 'Vaccines, sera, blood products', ratePercent: 5 },
  { code: '3005', description: 'Wadding, gauze, bandages, dressings', ratePercent: 5 },
  { code: '3006', description: 'Pharmaceutical goods: sutures, first-aid kits, gels for medical use', ratePercent: 5 },
  { code: '3304', description: 'Beauty and skin-care preparations, sunscreens', ratePercent: 18 },
  { code: '3305', description: 'Hair preparations (shampoo, hair oil)', ratePercent: 5 },
  { code: '3401', description: 'Soap and cleansing bars', ratePercent: 5 },
  { code: '2106', description: 'Food supplements / nutraceuticals', ratePercent: 18 },
  { code: '4015', description: 'Rubber gloves', ratePercent: 5 },
  { code: '6307', description: 'Face masks and other made-up textile articles', ratePercent: 5 },
  { code: '9018', description: 'Medical instruments: syringes, needles, cannulas', ratePercent: 5 },
  { code: '9025', description: 'Thermometers', ratePercent: 5 },
];

export const HSN_GST_RATES = [0, 5, 12, 18, 28] as const;

/** One HSN as the list shows it: today's rate, and how many rows sit behind it. */
export interface HsnRow {
  current: TaxRate;
  history: TaxRate[];
}

/**
 * Group the master by HSN, today's row first.
 *
 * An HSN whose every row starts in the future still shows, on its earliest
 * row, so a rate entered ahead of time is not hidden until the day it starts.
 */
export function hsnRows(rates: readonly TaxRate[]): HsnRow[] {
  const byCode = new Map<string, TaxRate[]>();
  for (const rate of rates) {
    const list = byCode.get(rate.hsnCode) ?? [];
    list.push(rate);
    byCode.set(rate.hsnCode, list);
  }
  return [...byCode.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, list]) => {
      const history = [...list].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
      const current = history.find((rate) => rate.isCurrent) ?? history[history.length - 1];
      return { current, history };
    });
}

/** The common HSNs the master does not have yet. */
export function missingCommonHsn(rates: readonly TaxRate[]) {
  const have = new Set(rates.map((rate) => rate.hsnCode));
  return COMMON_HSN.filter((row) => !have.has(row.code));
}

export interface HsnForm {
  hsnCode: string;
  description: string;
  ratePercent: string;
  cessPercent: string;
  isExempt: boolean;
  effectiveFrom: string;
}

export type HsnFormErrors = Partial<Record<keyof HsnForm, string>>;

const percent = (value: string) => {
  const parsed = Number(value);
  return value.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= 100;
};

/**
 * Check a new HSN, or a new rate for one already listed.
 *
 * `existing` is the master as loaded: the server refuses a second row for the
 * same HSN and date, so the form says so first.
 */
export function hsnFormProblems(
  form: HsnForm,
  existing: ReadonlyArray<Pick<TaxRate, 'hsnCode' | 'effectiveFrom'>>,
): HsnFormErrors {
  const errors: HsnFormErrors = {};
  const code = form.hsnCode.trim();
  if (!code) errors.hsnCode = 'Enter the HSN code.';
  else if (!/^\d{4}(\d{2}){0,2}$/.test(code)) errors.hsnCode = 'HSN is 4, 6 or 8 digits.';
  if (!form.isExempt && !percent(form.ratePercent)) errors.ratePercent = 'A rate from 0 to 100.';
  if (form.cessPercent.trim() && !percent(form.cessPercent)) errors.cessPercent = 'A rate from 0 to 100.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.effectiveFrom)) errors.effectiveFrom = 'Pick the date the rate starts.';
  else if (!errors.hsnCode && existing.some((rate) => rate.hsnCode === code && rate.effectiveFrom === form.effectiveFrom)) {
    errors.effectiveFrom = `HSN ${code} already has a rate from this date.`;
  }
  return errors;
}

export function hsnPayload(form: HsnForm): TaxRateInput {
  return {
    hsnCode: form.hsnCode.trim(),
    description: form.description.trim() || undefined,
    ratePercent: form.isExempt ? 0 : Number(form.ratePercent),
    cessPercent: form.cessPercent.trim() ? Number(form.cessPercent) : 0,
    isExempt: form.isExempt,
    effectiveFrom: form.effectiveFrom,
  };
}

/** "5%", "Exempt", or "5% + 1% cess" — the rate as the list prints it. */
export function rateLabel(rate: Pick<TaxRate, 'ratePercent' | 'cessPercent' | 'isExempt'>): string {
  if (rate.isExempt) return 'Exempt';
  const base = `${Number(rate.ratePercent)}%`;
  return Number(rate.cessPercent) > 0 ? `${base} + ${Number(rate.cessPercent)}% cess` : base;
}
