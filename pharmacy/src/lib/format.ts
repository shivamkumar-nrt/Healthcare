/**
 * Display formatting, in one place so a rupee looks the same on every screen.
 */

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

const INR_WHOLE = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const NUMBER = new Intl.NumberFormat('en-IN');

export function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function money(value: unknown): string {
  return INR.format(toNumber(value));
}

/** Rupees with no paise - for totals on dashboards, never on a tax invoice. */
export function moneyWhole(value: unknown): string {
  return INR_WHOLE.format(toNumber(value));
}

export function count(value: unknown): string {
  return NUMBER.format(toNumber(value));
}

/**
 * A unit label as a word for a quantity: "Strip" for 1 is "strip", for 100
 * "strips"; "Box" becomes "boxes", "Syringe" "syringes". A label that is
 * already plural, or empty, is left as it is.
 */
export function unitWord(label: string | null | undefined, quantity: unknown): string {
  const word = (label ?? '').trim().toLowerCase();
  if (!word) return '';
  const qty = Number(quantity);
  if (qty === 1 || /s$/.test(word)) return word;
  if (/(x|z|ch|sh)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

/** "200 strips": a count with what it counts. Bare when the unit is unknown. */
export function countOf(quantity: unknown, label: string | null | undefined): string {
  return `${count(quantity)} ${unitWord(label, quantity)}`.trim();
}

/**
 * Loose units shown in the pack they were bought in: 25 capsules at 5 a strip
 * is "5 strips", 23 is "4 strips + 3 capsules". Without a pack of several
 * (or a pack label) it is the plain loose count.
 */
export function packsOf(
  quantity: unknown,
  unitsPerPack: unknown,
  packLabel: string | null | undefined,
  unitLabel: string | null | undefined,
): string {
  const qty = toNumber(quantity);
  const perPack = Math.trunc(toNumber(unitsPerPack));
  if (perPack <= 1 || !(packLabel ?? '').trim() || qty < 0) return countOf(qty, unitLabel);
  const packs = Math.trunc(qty / perPack);
  const loose = Math.round((qty - packs * perPack) * 1000) / 1000;
  // Nothing at all reads in packs ("0 strips"), like the stock it would be.
  if (qty === 0) return countOf(0, packLabel);
  if (packs === 0) return countOf(loose, unitLabel);
  if (loose === 0) return countOf(packs, packLabel);
  return `${countOf(packs, packLabel)} + ${countOf(loose, unitLabel)}`;
}

/**
 * How the pharmacy shows a quantity of an item that comes in packs
 * (Settings → Counter → Quantities), the same on every screen:
 * - `both`: "12 strips + 5 tablets"
 * - `pack`: "12.5 strips"
 * - `loose`: "125 tablets"
 * An item with no pack of several shows its one unit whatever the setting.
 */
export type QuantityDisplay = 'both' | 'pack' | 'loose';

export const QUANTITY_DISPLAYS: readonly QuantityDisplay[] = ['both', 'pack', 'loose'];

let quantityDisplay: QuantityDisplay = 'both';

/** Set once from the pharmacy's settings when the session loads (rbacStore). */
export function setQuantityDisplay(value: unknown): void {
  quantityDisplay = QUANTITY_DISPLAYS.includes(value as QuantityDisplay) ? (value as QuantityDisplay) : 'both';
}

export function getQuantityDisplay(): QuantityDisplay {
  return quantityDisplay;
}

/** What an item is counted in: its loose unit, and the pack holding several. */
export interface QtyUnits {
  /** Loose units in one pack ("10" tablets a strip). */
  unitsPerPack?: unknown;
  /** The pack ("Strip"). */
  packLabel?: string | null;
  /** The loose unit ("Tablet"). */
  unitLabel?: string | null;
}

/**
 * A quantity of loose units as the pharmacy shows quantities: the one
 * function every screen uses, so the Quantities setting reaches all of them.
 */
export function showQty(
  quantity: unknown,
  units: QtyUnits,
  display: QuantityDisplay = quantityDisplay,
): string {
  const qty = toNumber(quantity);
  // A decrease reads like an increase, with its sign: "-2 strips + 5 tablets".
  if (qty < 0) return `-${showQty(-qty, units, display)}`;
  const perPack = Math.trunc(toNumber(units.unitsPerPack));
  const packLabel = (units.packLabel ?? '').trim();
  const unitLabel = (units.unitLabel ?? '').trim() || packLabel;
  if (perPack <= 1 || !packLabel || display === 'loose') {
    return countOf(qty, unitLabel);
  }
  if (display === 'pack') {
    return countOf(Math.round((qty / perPack) * 100) / 100, packLabel);
  }
  return packsOf(qty, perPack, packLabel, unitLabel);
}

/** A quantity counted in packs ("20 strips" on a purchase), shown the same way. */
export function showPackQty(
  packs: unknown,
  units: QtyUnits,
  display: QuantityDisplay = quantityDisplay,
): string {
  const perPack = Math.max(1, Math.trunc(toNumber(units.unitsPerPack)) || 1);
  return showQty(toNumber(packs) * perPack, units, display);
}

/**
 * A document's total quantity in the pack its lines are kept in: three lines
 * of 5, 10 and 20 strips is "35 strips". Lines in different packs (or not
 * whole packs) fall back to their shared loose unit ("350 tablets"), and
 * lines with nothing in common to "350 units".
 */
export function totalInPacks(
  lines: ReadonlyArray<{
    qty: unknown;
    unitsPerPurchaseUnit?: unknown;
    purchaseUnitLabel?: string | null;
    salesUnitLabel?: string | null;
  }>,
): string {
  const loose = lines.reduce((sum, line) => sum + toNumber(line.qty), 0);
  const per = (line: (typeof lines)[number]) => Math.max(1, Math.trunc(toNumber(line.unitsPerPurchaseUnit)) || 1);
  const packLabel = sharedUnit(lines.map((line) => line.purchaseUnitLabel), '');
  if (lines.length > 0 && packLabel && lines.every((line) => toNumber(line.qty) % per(line) === 0)) {
    return countOf(lines.reduce((sum, line) => sum + toNumber(line.qty) / per(line), 0), packLabel);
  }
  const looseLabel = sharedUnit(lines.map((line) => line.salesUnitLabel), '');
  return looseLabel ? countOf(loose, looseLabel) : countOf(loose, 'unit');
}

/**
 * The one unit a set of lines shares, for a total across them: "Strip" when
 * every line is in strips. Lines in different units have no common word, so
 * the caller's fallback ("pack") is used instead.
 */
export function sharedUnit(labels: ReadonlyArray<string | null | undefined>, fallback: string): string {
  const distinct = new Set(labels.map((label) => (label ?? '').trim().toLowerCase()).filter(Boolean));
  return distinct.size === 1 ? [...distinct][0] : fallback;
}

export function percent(value: unknown, digits = 1): string {
  return `${toNumber(value).toFixed(digits)}%`;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  // A bare `YYYY-MM-DD` (an expiry, a beyond-use date, an invoice date) is a
  // calendar day, not an instant. `new Date('2026-09-18')` reads it as UTC
  // midnight, which in IST is 05:30 that morning - enough to call a day that is
  // still usable "passed". Read it as the local day it names.
  const text = String(value);
  const dateOnly = DATE_ONLY.exec(text);
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `25 Apr 2026` */
export function formatDate(value: unknown, fallback = '—'): string {
  const date = toDate(value);
  if (!date) return fallback;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** `25 Apr 2026, 6:42 pm` */
export function formatDateTime(value: unknown, fallback = '—'): string {
  const date = toDate(value);
  if (!date) return fallback;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** `MM/YY`, the way an expiry is printed on a pack. */
export function formatExpiry(value: unknown, fallback = '—'): string {
  const date = toDate(value);
  if (!date) return fallback;
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getFullYear()).slice(-2)}`;
}

/** `2026-04-25`, the form every date query parameter expects. */
export function toIsoDate(value: Date | string | number): string {
  const date = toDate(value);
  if (!date) return '';
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 10);
}

/**
 * Whether a last-good day is behind us.
 *
 * The day itself still counts - a beyond-use or expiry date is read the way a
 * pharmacist reads the printed one, and the way the backend's `isVialUsable`
 * does (`asOf <= beyondUseDate`).
 */
export function isDayPassed(lastGoodDay: unknown, asOf: Date | number = new Date()): boolean {
  const day = toIsoDate(toDate(lastGoodDay) ?? new Date(Number.NaN));
  if (!day) return false;
  return toIsoDate(asOf) > day;
}

/**
 * A whole number of days inside the range the API accepts. An out-of-range
 * value is rejected by the backend, and a rejected read shows as an empty list
 * that looks like a real answer; clamping keeps every request answerable.
 */
export function clampDays(raw: unknown, min: number, max: number, fallback: number): number {
  const value = Math.trunc(Number(raw));
  if (!Number.isFinite(value) || String(raw).trim() === '') return fallback;
  return Math.min(max, Math.max(min, value));
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function daysAgoIso(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return toIsoDate(date);
}

export function startOfMonthIso(): string {
  const date = new Date();
  return toIsoDate(new Date(date.getFullYear(), date.getMonth(), 1));
}

/**
 * How near an expiry is, as something a shelf reviewer can act on rather than
 * a raw day count.
 */
export function expiryTone(daysToExpiry: number): {
  label: string;
  className: string;
} {
  if (daysToExpiry < 0) {
    return {
      label: 'EXPIRED',
      className: 'bg-danger/20 text-danger-emphasis border-danger/40',
    };
  }
  if (daysToExpiry <= 30) {
    return {
      label: `${daysToExpiry}d left`,
      className: 'bg-danger/20 text-danger-emphasis border-danger/40',
    };
  }
  if (daysToExpiry <= 90) {
    return {
      label: `${daysToExpiry}d left`,
      className: 'bg-warning/20 text-warning-emphasis border-warning/40',
    };
  }
  return {
    label: `${daysToExpiry}d left`,
    className: 'bg-success/20 text-success-emphasis border-success/40',
  };
}
