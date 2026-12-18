/**
 * The arithmetic behind the purchase grid, kept out of React so it is tested
 * once and the screen, the totals and the payload cannot disagree.
 *
 * The grid follows the supplier's bill the way Indian pharmacy software lays
 * it out (Marg's DIS1% / VDIS%): quantity and rate (PTR) per purchase unit, a
 * scheme discount and a trade discount per line, a cash discount on the
 * whole bill after those, GST from the item master on what is left, scheme
 * (free) units that add to the shelf without adding to the bill, and the
 * total rounded to the rupee the way the bill prints it.
 */

/** Paise, not floating-point noise: 0.1 + 0.2 is 0.3 on a bill. */
export function round2(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** A discount is a share of the rate: never negative, never more than all of it. */
export function clampPercent(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

export interface PurchaseLineInput {
  /** Paid quantity, in purchase units. */
  qty: number;
  /** Scheme quantity: on the shelf, not on the bill. */
  freeQty?: number;
  /** PTR per purchase unit, before the line discounts. */
  rate: number;
  /** Trade discount (the bill's DIS%). */
  discountPercent: number;
  /** Scheme discount (SCH% / SCM%), taken before the trade discount. */
  schemePercent?: number;
  gstPercent: number;
}

export interface PurchaseLineFigures {
  /** qty × rate */
  gross: number;
  /** Scheme discount, on the gross. */
  scheme: number;
  /** Trade discount, on what the scheme left. */
  discount: number;
  /** The bill's cash discount, this line's share of it. */
  cash: number;
  /** gross less every discount: the line amount, and what GST is charged on. */
  taxable: number;
  gst: number;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * One line of the bill. Each figure is rounded to paise here, the way the
 * printed bill rounds it, so the footer is the sum of what the grid shows.
 */
export function lineFigures(line: PurchaseLineInput, cashPercent = 0): PurchaseLineFigures {
  const qty = Math.max(0, num(line.qty));
  const rate = Math.max(0, num(line.rate));
  const gross = round2(qty * rate);
  // Each discount on what the one before left, rounded at each step, in the
  // bill's order - scheme on the gross, trade on what is left, cash last.
  // Essen's 9,341.00 less 23.08% (2,155.90) less 3% (215.55) is 6,969.55,
  // to the paisa of the printed bill.
  const scheme = round2(gross * (clampPercent(num(line.schemePercent)) / 100));
  const afterScheme = round2(gross - scheme);
  const discount = round2(afterScheme * (clampPercent(num(line.discountPercent)) / 100));
  const afterTrade = round2(afterScheme - discount);
  const cash = round2(afterTrade * (clampPercent(num(cashPercent)) / 100));
  const taxable = round2(afterTrade - cash);
  const gst = round2(taxable * (Math.max(0, num(line.gstPercent)) / 100));
  return { gross, discount, scheme, cash, taxable, gst };
}

/**
 * What one unit actually cost, the price the batch is booked at.
 *
 * The API takes a single unit price per line and has no discount field, so
 * the trade discount is folded in here: sent at the list rate, a 10% discount
 * would have been booked as stock worth 10% more than was paid for it.
 */
export function landedUnitPrice(
  rate: number,
  discountPercent: number,
  schemePercent = 0,
  cashPercent = 0,
): number {
  const keep = (percent: number) => 1 - clampPercent(num(percent)) / 100;
  return round2(Math.max(0, num(rate)) * keep(discountPercent) * keep(schemePercent) * keep(cashPercent));
}

export interface PurchaseTotals {
  gross: number;
  discount: number;
  scheme: number;
  cash: number;
  taxable: number;
  gst: number;
  /** taxable + GST, to the paisa. */
  net: number;
  /** What rounds `net` to the rupee, as the bill prints it: −0.25, +0.39. */
  roundOff: number;
  /** The bill total: `net` rounded to the rupee. */
  payable: number;
  /** Scheme units across every line. */
  freeUnits: number;
  /** Paid and free units together - what lands on the shelf. */
  units: number;
  lines: number;
}

export function purchaseTotals(lines: readonly PurchaseLineInput[], cashPercent = 0): PurchaseTotals {
  const totals = lines.reduce(
    (sum, line) => {
      const figures = lineFigures(line, cashPercent);
      const qty = Math.max(0, num(line.qty));
      const free = Math.max(0, num(line.freeQty));
      return {
        gross: sum.gross + figures.gross,
        discount: sum.discount + figures.discount,
        scheme: sum.scheme + figures.scheme,
        cash: sum.cash + figures.cash,
        taxable: sum.taxable + figures.taxable,
        gst: sum.gst + figures.gst,
        freeUnits: sum.freeUnits + free,
        units: sum.units + qty + free,
      };
    },
    { gross: 0, discount: 0, scheme: 0, cash: 0, taxable: 0, gst: 0, freeUnits: 0, units: 0 },
  );
  const taxable = round2(totals.taxable);
  const gst = round2(totals.gst);
  const net = round2(taxable + gst);
  const payable = Math.round(net);
  return {
    gross: round2(totals.gross),
    discount: round2(totals.discount),
    scheme: round2(totals.scheme),
    cash: round2(totals.cash),
    taxable,
    gst,
    net,
    roundOff: round2(payable - net),
    payable,
    freeUnits: totals.freeUnits,
    units: totals.units,
    lines: lines.length,
  };
}

/**
 * The rate for one purchase unit from the item master's cost, which is kept
 * per single unit (stock is counted in single units). A strip of 15 at ₹2 a
 * tablet is ₹30 a strip; for an item sold as bought the two are the same.
 */
export function packRate(unitCost: number | null | undefined, unitsPerPurchaseUnit: number): number {
  const perPack = Math.max(1, Math.trunc(num(unitsPerPurchaseUnit)) || 1);
  return round2(Math.max(0, num(unitCost)) * perPack);
}

/**
 * Items whose rate (as it will be sent) is zero.
 *
 * A user without the costs permission gets no purchase price from the item
 * master, so the rate is prefilled as 0; sent unchanged, the stock would be
 * booked at no cost. Free units have their own column, so a paid line at 0
 * is almost always a rate nobody typed.
 */
export function zeroRateNames<T extends { medicineName: string }>(
  lines: readonly T[],
  rateOf: (line: T) => unknown,
): string[] {
  return lines.filter((line) => !(num(rateOf(line)) > 0)).map((line) => line.medicineName);
}

/** The confirmation to show before saving zero-rate lines; null when there are none. */
export function zeroRateWarning(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const shown = names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
  const one = names.length === 1;
  return (
    `${shown} ${one ? 'has' : 'have'} a rate of 0, so ${one ? 'it' : 'they'} would be booked at no cost. ` +
    `Check the rate against the supplier's bill. Save at 0 anyway?`
  );
}

// ---------------------------------------------------------------------------
// Expiry as it is printed on the pack
// ---------------------------------------------------------------------------

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function daysInMonth(year: number, month: number): number {
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function expandYear(text: string): number {
  const year = Number(text);
  return text.length === 2 ? 2000 + year : year;
}

function isoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null;
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/**
 * The expiry box as the operator types: the "/" goes in by itself once the
 * month is complete, the way the pack prints it. `12` becomes `12/`, `1224`
 * becomes `12/24`, a lone `3` becomes `03/` (no month starts with 3-9).
 *
 * Only digits are reshaped, and only while typing forward: Backspace removes
 * the slash like any character, and a date typed with its own separators
 * (`31/12/26`, `2027-03-15`) or digits that are not a month (`2027...`) are
 * left exactly as typed for `parseExpiryInput` to read.
 */
export function formatExpiryTyping(next: string, previous = ''): string {
  if (next.length < previous.length) return next;
  if (!/^\d+$/.test(next)) return next;
  if (next.length === 1) return /[2-9]/.test(next) ? `0${next}/` : next;
  const month = Number(next.slice(0, 2));
  if (month < 1 || month > 12) return next;
  return `${next.slice(0, 2)}/${next.slice(2, 6)}`;
}

/**
 * An expiry typed the way it is printed - `03/27`, `3-2027`, `0327` - as the
 * last day of that month, which is what a month-only expiry means. A full
 * date (`2027-03-15`, `15/03/2027`) is taken as that day. Anything else is
 * null, so the grid can mark the cell rather than send a guess.
 */
export function parseExpiryInput(input: string | null | undefined): string | null {
  const text = (input ?? '').trim();
  if (!text) return null;

  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})$/.exec(text);
  if (match) return isoDate(expandYear(match[3]), Number(match[2]), Number(match[1]));

  match = /^(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})$/.exec(text) ?? /^(\d{2})(\d{2})$/.exec(text);
  if (match) {
    const year = expandYear(match[2]);
    const month = Number(match[1]);
    if (month < 1 || month > 12) return null;
    return isoDate(year, month, daysInMonth(year, month));
  }

  return null;
}
