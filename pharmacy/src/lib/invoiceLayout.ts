import { formatExpiry, sharedUnit, showQty, toNumber, unitWord } from './format';

/**
 * The counter's GST bill, as a print model.
 *
 * The invoice endpoint (`GET /pharmacy/pos/sales/:id/invoice`) is the one
 * reading of a sale that the PDF, the GSTR-1 export and this printout share, so
 * the bill is drawn from it rather than from the cart or the checkout response:
 * a reprint has to show what was charged. Everything here is pure so the sums,
 * the words and the column arithmetic can be pinned by tests without a browser.
 *
 * The JSON is read defensively. Postgres numerics can arrive as strings, older
 * backends omit fields newer ones send (`packSize`, a batch `mrp`), and a bill
 * that prints with a blank is better than a counter that cannot print at all.
 */

// ---------------------------------------------------------------- formats

export const RECEIPT_FORMATS = ['THERMAL_80', 'A5', 'A4'] as const;
export type ReceiptFormat = (typeof RECEIPT_FORMATS)[number];
export type PageFormat = Exclude<ReceiptFormat, 'THERMAL_80'>;

export const RECEIPT_FORMAT_LABELS: Record<ReceiptFormat, string> = {
  THERMAL_80: '80 mm',
  A5: 'A5',
  A4: 'A4',
};

/** Settings stores the format as free text; anything unknown prints on the roll. */
export function toReceiptFormat(value: unknown, fallback: ReceiptFormat = 'THERMAL_80'): ReceiptFormat {
  const normalised = String(value ?? '').trim().toUpperCase();
  return (RECEIPT_FORMATS as readonly string[]).includes(normalised)
    ? (normalised as ReceiptFormat)
    : fallback;
}

/**
 * The paper each format prints on, in millimetres.
 *
 * `contentWidthMm` is what is left inside the page margins, and is what the
 * item table is sized to. The 80 mm roll has no page margin: the receipt pads
 * itself so that its text column is exactly `THERMAL_LINE_CHARS` monospace
 * characters wide (about 65-72 mm at 8pt, by font), centred on the roll. The
 * fixed-width item rows and the label/figure rows then end at the same right
 * edge; with a 4 mm pad the item amounts stopped short of every other figure.
 */
export const PAPER: Record<ReceiptFormat, { widthMm: number; marginMm: number; contentWidthMm: number }> = {
  THERMAL_80: { widthMm: 80, marginMm: 0, contentWidthMm: 72 },
  A5: { widthMm: 148, marginMm: 6, contentWidthMm: 136 },
  A4: { widthMm: 210, marginMm: 8, contentWidthMm: 194 },
};

export const THERMAL_LINE_CHARS = 42;

/**
 * The A4 / A5 invoice layouts a clinic chooses between in Settings. The 80 mm
 * roll has one layout whichever is chosen.
 */
export const INVOICE_TEMPLATES = ['classic', 'retail', 'modern'] as const;
export type InvoiceTemplate = (typeof INVOICE_TEMPLATES)[number];

export const INVOICE_TEMPLATE_LABELS: Record<InvoiceTemplate, { name: string; hint: string }> = {
  classic: {
    name: 'Classic',
    hint: 'MRP, discount, GST % and net amount on each line; GST and HSN summaries below.',
  },
  retail: {
    name: 'Retail',
    hint: 'Amount, discount % and net on each line and a one-line GST statement, as most chemists print.',
  },
  modern: {
    name: 'Modern',
    hint: 'Branded in the clinic colour, with the taxable value and CGST/SGST on every line.',
  },
};

export function toInvoiceTemplate(value: unknown): InvoiceTemplate {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (INVOICE_TEMPLATES as readonly string[]).includes(raw) ? (raw as InvoiceTemplate) : 'classic';
}

/** The HSN summary prints unless the clinic turned it off. */
export function toShowHsnSummary(value: unknown): boolean {
  return value !== false;
}

/** The templates with an HSN summary to switch: Retail prints a GST line instead. */
export function templateHasHsnSummary(template: InvoiceTemplate): boolean {
  return template !== 'retail';
}

/**
 * The `@page` rule for one print job.
 *
 * A roll has no fixed length, and a thermal driver given an A4-length page
 * feeds a foot of blank paper after every bill. So the receipt's measured
 * height sets the page length, with a little slack for the cutter and for the
 * print renderer's rounding - a receipt one line longer than its page would be
 * cut in two.
 */
export function pageRule(format: ReceiptFormat, contentHeightMm?: number | null): string {
  if (format === 'THERMAL_80') {
    const measured = toNumber(contentHeightMm, 0);
    const length = measured > 0 ? Math.max(80, Math.ceil(measured) + 10) : 297;
    return `@page { size: 80mm ${length}mm; margin: 0; }`;
  }
  return `@page { size: ${format} portrait; margin: ${PAPER[format].marginMm}mm; }`;
}

// ---------------------------------------------------------------- the JSON

type Numeric = number | string | null | undefined;

/** One line as the invoice endpoint sends it. Every field is read leniently. */
export interface InvoiceLineJson {
  serial?: Numeric;
  medicineName?: string | null;
  /** Being added to the endpoint; older backends leave it out. */
  packSize?: string | null;
  /** What the quantity counts ("Tablet"); older backends leave it out. */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: Numeric;
  batchNo?: string | null;
  expiryDate?: string | null;
  hsnCode?: string | null;
  qty?: Numeric;
  mrp?: Numeric;
  rate?: Numeric;
  discountAmount?: Numeric;
  taxableValue?: Numeric;
  gstPercent?: Numeric;
  cgstAmount?: Numeric;
  sgstAmount?: Numeric;
  igstAmount?: Numeric;
  cessAmount?: Numeric;
  /** Short names some payloads use for the same figures. */
  cgst?: Numeric;
  sgst?: Numeric;
  igst?: Numeric;
  cess?: Numeric;
  totalAmount?: Numeric;
}

export interface InvoiceHsnJson {
  hsnCode?: string | null;
  ratePercent?: Numeric;
  qty?: Numeric;
  taxableValue?: Numeric;
  cgst?: Numeric;
  sgst?: Numeric;
  igst?: Numeric;
  cessAmount?: Numeric;
  totalAmount?: Numeric;
}

export interface InvoiceJson {
  saleId?: string;
  invoiceNumber?: string | null;
  code?: string | null;
  invoiceDate?: string | null;
  financialYear?: string | null;
  issuedAt?: string | null;
  counterName?: string | null;
  supplier?: {
    legalName?: string | null;
    tradeName?: string | null;
    gstin?: string | null;
    stateCode?: string | null;
    address?: string | null;
    phone?: string | null;
    drugLicenses?: Array<string | null> | null;
    /** The licences with their form ("20", "21B"); preferred when sent. */
    drugLicenceForms?: Array<{ form?: string | null; number?: string | null }> | null;
    /** The branch's terms, or the defaults for its state. */
    terms?: string | null;
    email?: string | null;
    cin?: string | null;
    upiId?: string | null;
    brandColor?: string | null;
  } | null;
  buyer?: {
    name?: string | null;
    mobile?: string | null;
    gstin?: string | null;
    placeOfSupplyStateCode?: string | null;
    isRegistered?: boolean;
    patientNumber?: string | null;
  } | null;
  pharmacist?: { name?: string | null; registrationNo?: string | null } | null;
  prescriber?: { name?: string | null; registrationNo?: string | null } | null;
  lines?: InvoiceLineJson[] | null;
  hsnSummary?: InvoiceHsnJson[] | null;
  totals?: {
    grossAmount?: Numeric;
    discountAmount?: Numeric;
    taxableValue?: Numeric;
    cgstAmount?: Numeric;
    sgstAmount?: Numeric;
    igstAmount?: Numeric;
    cessAmount?: Numeric;
    taxAmount?: Numeric;
    roundOffAmount?: Numeric;
    /** Storefront delivery: after tax, inside `invoiceTotal`. */
    deliveryCharge?: Numeric;
    /** GST inside `deliveryCharge` when the clinic taxes delivery (SAC 9968). */
    deliveryGstPercent?: Numeric;
    deliveryGstAmount?: Numeric;
    invoiceTotal?: Numeric;
    amountInWords?: string | null;
  } | null;
  payment?: {
    method?: string | null;
    paidAmount?: Numeric;
    dueAmount?: Numeric;
    status?: string | null;
    /** Each method and how much it paid; absent from servers before 26 Sep. */
    tenders?: Array<{ method?: string | null; amount?: Numeric }> | null;
  } | null;
  isInterState?: boolean;
  isAdjusted?: boolean;
  /** The counter's Remark; absent from servers before 22-10-2026. */
  remark?: string | null;
}

// ---------------------------------------------------------------- the model

export interface InvoicePrintLine {
  serial: number;
  name: string;
  packSize: string | null;
  /** What the quantity counts ("Tablet"), null when the bill does not say. */
  unitLabel: string | null;
  /** The pack the item comes in ("Strip") and the loose units in one, when the bill says. */
  packLabel?: string | null;
  unitsPerPack?: number;
  hsnCode: string | null;
  batchNo: string | null;
  /** `MM/YY`, as the pack prints it. */
  expiry: string | null;
  qty: number;
  mrp: number;
  rate: number;
  discount: number;
  taxable: number;
  gstPercent: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  amount: number;
}

export interface TaxSummaryRow {
  ratePercent: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface HsnSummaryRow extends TaxSummaryRow {
  /** Null when the item carries no HSN; printed as a dash. */
  hsnCode: string | null;
  qty: number;
}

export interface InvoicePrintModel {
  /** The legal invoice number, or the sale code before a series was assigned. */
  reference: string;
  code: string;
  /** `DD/MM/YYYY`, read as the calendar day the invoice names. */
  invoiceDate: string | null;
  issuedAt: string | null;
  financialYear: string | null;
  counterName: string | null;
  seller: {
    name: string;
    /** Printed under the trade name only when it differs from it. */
    legalName: string | null;
    address: string | null;
    phone: string | null;
    gstin: string | null;
    state: string | null;
    /** Each licence as the bill prints it: "DL-DWR-118780 (20)". */
    drugLicences: string[];
    /** Terms & conditions for the bill, as the branch set them. */
    terms: string | null;
    email: string | null;
    /** Corporate Identity Number, for a company. */
    cin: string | null;
    /** The UPI ID the "Scan to pay" QR pays; none prints no QR. */
    upiId: string | null;
    /** The clinic's brand colour, `#rrggbb`, for the branded template. */
    brandColor: string | null;
  };
  buyer: {
    name: string;
    mobile: string | null;
    gstin: string | null;
    patientNumber: string | null;
  };
  doctor: string | null;
  pharmacist: string | null;
  placeOfSupply: string | null;
  isInterState: boolean;
  isAdjusted: boolean;
  /** The remark typed at the counter, printed under the customer; null for none. */
  remark: string | null;
  lines: InvoicePrintLine[];
  gstSummary: TaxSummaryRow[];
  hsnSummary: HsnSummaryRow[];
  totals: {
    itemCount: number;
    unitCount: number;
    /** What `unitCount` counts: the unit every line shares, else blank. */
    unitLabel: string;
    /**
     * Lines in different units ("10 tablets" and "1 bottle"): their count
     * adds up to nothing, so no total quantity is printed.
     */
    unitsMixed: boolean;
    gross: number;
    discount: number;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    cess: number;
    totalTax: number;
    roundOff: number;
    /** Delivery charge added after tax; 0 for a counter bill. */
    delivery: number;
    /** GST inside `delivery`; 0 when delivery is not taxed. */
    deliveryGst: number;
    deliveryGstPercent: number;
    net: number;
  };
  payment: {
    method: string | null;
    paid: number;
    due: number;
    status: string | null;
    /** Each method and what it paid, for a bill settled more than one way. */
    tenders: Array<{ method: string; amount: number }>;
  };
  amountInWords: string;
}

const text = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
};

/** Half-up to the paisa, without `1.005 * 100` landing on 100.49999. */
export function round2(value: unknown): number {
  const n = toNumber(value);
  const sign = n < 0 ? -1 : 1;
  const shifted = Number(`${Math.abs(n)}e2`);
  const cents = Number.isFinite(shifted) ? Math.round(shifted) : Math.round(Math.abs(n) * 100);
  return (sign * cents) / 100 || 0;
}

/** "2026-09-18" → "18/09/2026", with no time zone to shift the day. */
export function invoiceDateText(value: unknown): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

/** GST state codes, for "Place of supply: 07-Delhi". */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

export function stateText(code: unknown): string | null {
  const trimmed = text(code);
  if (!trimmed) return null;
  const padded = trimmed.padStart(2, '0');
  const name = GST_STATES[padded];
  return name ? `${padded}-${name}` : trimmed;
}

/** The backend's label for a line with no HSN; printed as a dash like any other blank. */
const UNCLASSIFIED = 'UNCLASSIFIED';

function toLine(raw: InvoiceLineJson, index: number): InvoicePrintLine {
  const hsn = text(raw.hsnCode);
  return {
    serial: toNumber(raw.serial, index + 1) || index + 1,
    name: text(raw.medicineName) ?? 'Item',
    packSize: text(raw.packSize),
    unitLabel: text(raw.salesUnitLabel),
    packLabel: text(raw.purchaseUnitLabel),
    unitsPerPack: toNumber(raw.unitsPerPurchaseUnit, 1) || 1,
    hsnCode: hsn && hsn.toUpperCase() !== UNCLASSIFIED ? hsn : null,
    batchNo: text(raw.batchNo),
    expiry: raw.expiryDate ? formatExpiry(raw.expiryDate, '') || null : null,
    qty: toNumber(raw.qty),
    mrp: toNumber(raw.mrp),
    rate: toNumber(raw.rate),
    discount: toNumber(raw.discountAmount),
    taxable: toNumber(raw.taxableValue),
    gstPercent: toNumber(raw.gstPercent),
    cgst: toNumber(raw.cgstAmount ?? raw.cgst),
    sgst: toNumber(raw.sgstAmount ?? raw.sgst),
    igst: toNumber(raw.igstAmount ?? raw.igst),
    cess: toNumber(raw.cessAmount ?? raw.cess),
    amount: toNumber(raw.totalAmount),
  };
}

const sum = <T>(rows: readonly T[], pick: (row: T) => number) =>
  round2(rows.reduce((total, row) => total + pick(row), 0));

/**
 * The stored line figures, summed per GST rate, lowest rate first.
 *
 * Added up from the lines rather than recomputed from the taxable value, so
 * the summary is the lines' own paise and always ties to the item table above
 * it.
 */
export function gstSummaryByRate(lines: readonly InvoicePrintLine[]): TaxSummaryRow[] {
  const byRate = new Map<number, InvoicePrintLine[]>();
  for (const line of lines) {
    const group = byRate.get(line.gstPercent) ?? [];
    group.push(line);
    byRate.set(line.gstPercent, group);
  }
  return [...byRate.entries()]
    .map(([ratePercent, group]) => summarise(ratePercent, group))
    .sort((a, b) => a.ratePercent - b.ratePercent);
}

function summarise(ratePercent: number, group: readonly InvoicePrintLine[]): TaxSummaryRow {
  const row = {
    ratePercent,
    taxable: sum(group, (line) => line.taxable),
    cgst: sum(group, (line) => line.cgst),
    sgst: sum(group, (line) => line.sgst),
    igst: sum(group, (line) => line.igst),
    cess: sum(group, (line) => line.cess),
  };
  return { ...row, totalTax: round2(row.cgst + row.sgst + row.igst + row.cess) };
}

/**
 * HSN-wise totals: the invoice's own when it sent them, else grouped here.
 *
 * Grouped by HSN *and* rate, as the backend does, because one HSN can carry two
 * rates on a bill across a rate change and GSTR-1 wants them apart.
 */
export function hsnSummaryRows(
  provided: readonly InvoiceHsnJson[] | null | undefined,
  lines: readonly InvoicePrintLine[],
): HsnSummaryRow[] {
  if (Array.isArray(provided) && provided.length > 0) {
    return provided.map((row) => {
      const hsn = text(row.hsnCode);
      const figures = {
        ratePercent: toNumber(row.ratePercent),
        taxable: round2(row.taxableValue),
        cgst: round2(row.cgst),
        sgst: round2(row.sgst),
        igst: round2(row.igst),
        cess: round2(row.cessAmount),
      };
      return {
        hsnCode: hsn && hsn.toUpperCase() !== UNCLASSIFIED ? hsn : null,
        qty: toNumber(row.qty),
        ...figures,
        totalTax: round2(figures.cgst + figures.sgst + figures.igst + figures.cess),
      };
    });
  }

  const groups = new Map<string, InvoicePrintLine[]>();
  for (const line of lines) {
    const key = `${line.hsnCode ?? ''}|${line.gstPercent}`;
    const group = groups.get(key) ?? [];
    group.push(line);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({
      hsnCode: group[0].hsnCode,
      qty: sum(group, (line) => line.qty),
      ...summarise(group[0].gstPercent, group),
    }))
    .sort(
      (a, b) =>
        (a.hsnCode ?? '￿').localeCompare(b.hsnCode ?? '￿') || a.ratePercent - b.ratePercent,
    );
}

/** A total row under a summary table. */
export function summaryTotal(rows: readonly TaxSummaryRow[]): Omit<TaxSummaryRow, 'ratePercent'> {
  return {
    taxable: sum(rows, (row) => row.taxable),
    cgst: sum(rows, (row) => row.cgst),
    sgst: sum(rows, (row) => row.sgst),
    igst: sum(rows, (row) => row.igst),
    cess: sum(rows, (row) => row.cess),
    totalTax: sum(rows, (row) => row.totalTax),
  };
}

export interface ModelOptions {
  /** Printed when the GST profile has neither a trade nor a legal name. */
  fallbackSellerName?: string | null;
  /** The counter's phone, when the invoice payload does not carry one. */
  phone?: string | null;
}

/** The licences with the form each is under, as the bill prints them. */
function licenceLabels(supplier: NonNullable<InvoiceJson['supplier']>): string[] {
  const forms = (Array.isArray(supplier.drugLicenceForms) ? supplier.drugLicenceForms : [])
    .map((entry) => ({ form: text(entry?.form), number: text(entry?.number) }))
    .filter((entry): entry is { form: string | null; number: string } => Boolean(entry.number));
  if (forms.length > 0) {
    return forms.map((entry) => (entry.form ? `${entry.number} (${entry.form})` : entry.number));
  }
  return (Array.isArray(supplier.drugLicenses) ? supplier.drugLicenses : [])
    .map(text)
    .filter((value): value is string => Boolean(value));
}

export function buildInvoicePrintModel(raw: unknown, options: ModelOptions = {}): InvoicePrintModel {
  const invoice = (raw ?? {}) as InvoiceJson;
  const supplier = invoice.supplier ?? {};
  const buyer = invoice.buyer ?? {};
  const lines = (Array.isArray(invoice.lines) ? invoice.lines : []).map(toLine);
  const stored = invoice.totals ?? null;

  const tradeName = text(supplier.tradeName);
  const legalName = text(supplier.legalName);
  const code = text(invoice.code) ?? '';

  // Stored totals win: they are what the sale recorded, round-off included.
  // The line sums stand in only for a payload that did not send them.
  const pick = (value: Numeric, fallback: number) =>
    stored && value !== undefined && value !== null && value !== '' ? toNumber(value, fallback) : fallback;
  const gross = pick(stored?.grossAmount, sum(lines, (line) => line.rate * line.qty));
  const discount = pick(stored?.discountAmount, sum(lines, (line) => line.discount));
  const taxable = pick(stored?.taxableValue, sum(lines, (line) => line.taxable));
  const cgst = pick(stored?.cgstAmount, sum(lines, (line) => line.cgst));
  const sgst = pick(stored?.sgstAmount, sum(lines, (line) => line.sgst));
  const igst = pick(stored?.igstAmount, sum(lines, (line) => line.igst));
  const cess = pick(stored?.cessAmount, sum(lines, (line) => line.cess));
  const net = pick(stored?.invoiceTotal, sum(lines, (line) => line.amount));

  const person = (value: { name?: string | null; registrationNo?: string | null } | null | undefined) => {
    const name = text(value?.name);
    if (!name) return null;
    const registration = text(value?.registrationNo);
    return registration ? `${name} (Reg. ${registration})` : name;
  };

  return {
    reference: text(invoice.invoiceNumber) ?? code,
    code,
    invoiceDate: invoiceDateText(invoice.invoiceDate ?? invoice.issuedAt),
    issuedAt: text(invoice.issuedAt),
    financialYear: text(invoice.financialYear),
    counterName: text(invoice.counterName),
    seller: {
      name: tradeName ?? legalName ?? text(options.fallbackSellerName) ?? 'Pharmacy',
      legalName: tradeName && legalName && legalName !== tradeName ? legalName : null,
      address: text(supplier.address),
      phone: text(supplier.phone) ?? text(options.phone),
      gstin: text(supplier.gstin),
      state: stateText(supplier.stateCode),
      drugLicences: licenceLabels(supplier),
      terms: text(supplier.terms),
      email: text(supplier.email),
      cin: text(supplier.cin),
      upiId: text(supplier.upiId),
      brandColor: /^#[0-9a-f]{6}$/i.test(text(supplier.brandColor) ?? '') ? text(supplier.brandColor) : null,
    },
    buyer: {
      name: text(buyer.name) ?? 'Walk-in customer',
      mobile: text(buyer.mobile),
      gstin: text(buyer.gstin),
      patientNumber: text(buyer.patientNumber),
    },
    doctor: person(invoice.prescriber),
    pharmacist: person(invoice.pharmacist),
    placeOfSupply: stateText(buyer.placeOfSupplyStateCode ?? supplier.stateCode),
    isInterState: Boolean(invoice.isInterState),
    isAdjusted: Boolean(invoice.isAdjusted),
    remark: text(invoice.remark),
    lines,
    gstSummary: gstSummaryByRate(lines),
    hsnSummary: hsnSummaryRows(invoice.hsnSummary, lines),
    totals: {
      itemCount: lines.length,
      unitCount: sum(lines, (line) => line.qty),
      unitLabel: sharedUnit(lines.map((line) => line.unitLabel), ''),
      unitsMixed: new Set(lines.map((line) => (line.unitLabel ?? '').trim().toLowerCase()).filter(Boolean)).size > 1,
      gross,
      discount,
      taxable,
      cgst,
      sgst,
      igst,
      cess,
      totalTax: pick(stored?.taxAmount, round2(cgst + sgst + igst + cess)),
      roundOff: pick(stored?.roundOffAmount, 0),
      delivery: pick(stored?.deliveryCharge, 0),
      deliveryGst: pick(stored?.deliveryGstAmount, 0),
      deliveryGstPercent: pick(stored?.deliveryGstPercent, 0),
      net,
    },
    payment: {
      method: text(invoice.payment?.method),
      paid: toNumber(invoice.payment?.paidAmount),
      due: toNumber(invoice.payment?.dueAmount),
      status: text(invoice.payment?.status),
      tenders: (invoice.payment?.tenders ?? [])
        .map((tender) => ({ method: text(tender.method) ?? 'Other', amount: toNumber(tender.amount) }))
        .filter((tender) => tender.amount !== 0),
    },
    amountInWords: amountInWords(net),
  };
}

// ---------------------------------------------------------------- words

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n];
  return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', n % 100 ? belowHundred(n % 100) : '']
    .filter(Boolean)
    .join(' ');
}

/** Lakh and crore, the scale the reader checks the figures against. */
function integerWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  // Past 99 crore the count of crores is itself spelled out, "One Hundred Crore".
  if (crore) parts.push(`${integerWords(crore)} Crore`);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  const thousand = Math.floor((n % 100_000) / 1000);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  const rest = n % 1000;
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}

/**
 * The total spelled out, as Indian invoices print it:
 * 162.40 → "Rupees One Hundred Sixty Two and Forty Paise Only".
 *
 * Rounded to the paisa first, so 99.999 reads as one hundred rupees rather
 * than ninety-nine rupees and a hundred paise.
 */
export function amountInWords(amount: unknown): string {
  const value = toNumber(amount);
  const totalPaise = Math.round(Math.abs(round2(value)) * 100);
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const sign = value < 0 && totalPaise > 0 ? 'Minus ' : '';
  if (rupees === 0 && paise > 0) return `${sign}${belowHundred(paise)} Paise Only`;
  const paiseWords = paise ? ` and ${belowHundred(paise)} Paise` : '';
  return `${sign}Rupees ${integerWords(rupees)}${paiseWords} Only`;
}

// ---------------------------------------------------------------- figures

const FIXED_2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A table figure: grouped the Indian way, two decimals, no rupee sign. */
export function fixed2(value: unknown): string {
  return FIXED_2.format(round2(value));
}

/**
 * An item-table figure: two decimals, no grouping. A comma is a character a
 * 10 mm column cannot spare; the totals and summaries keep the grouping.
 */
export function plain2(value: unknown): string {
  return round2(value).toFixed(2);
}

/** A quantity: whole units print whole, a loose strip keeps its decimals. */
export function qtyText(value: unknown): string {
  const n = toNumber(value);
  return Number.isInteger(n) ? String(n) : String(round2(n));
}

/**
 * A line's quantity with what it counts, as the pharmacy shows quantities:
 * "2 strips + 5 tablets" or "10 tablets". Bare when the bill does not name the
 * unit. Too wide for a Qty column; printed under the item name.
 */
export function lineQtyText(
  line: Pick<InvoicePrintLine, 'qty' | 'unitLabel'> & Partial<Pick<InvoicePrintLine, 'packLabel' | 'unitsPerPack'>>,
): string {
  if (!line.unitLabel) return qtyText(line.qty);
  return showQty(line.qty, { unitsPerPack: line.unitsPerPack, packLabel: line.packLabel, unitLabel: line.unitLabel });
}

/**
 * The quantity to print beside the item itself: only a quantity kept in packs
 * ("2 strips + 5 tablets"), which says what the bare count in the Qty column
 * cannot. A plain count ("15 pieces") is that column's figure again, and
 * printed twice it read as two quantities; that gives null.
 */
export function packQtyText(
  line: Pick<InvoicePrintLine, 'qty' | 'unitLabel'> & Partial<Pick<InvoicePrintLine, 'packLabel' | 'unitsPerPack'>>,
): string | null {
  if (!line.unitLabel) return null;
  const counted = lineQtyText(line);
  // The same formatter with no pack: the loose count it would otherwise be.
  return counted === showQty(line.qty, { unitLabel: line.unitLabel }) ? null : counted;
}

/**
 * The bill's total quantity with its unit ("12 tablets"), or null when the
 * lines count different things and a total would mean nothing.
 */
export function totalQtyText(totals: Pick<InvoicePrintModel['totals'], 'unitCount' | 'unitLabel' | 'unitsMixed'>): string | null {
  // Lines of different items: counted in their shared loose unit, never in packs.
  return totals.unitsMixed ? null : `${qtyText(totals.unitCount)} ${unitWord(totals.unitLabel, totals.unitCount)}`.trim();
}

/** A GST rate without a trailing ".00": 12, 2.5, 0. */
export function rateText(value: unknown): string {
  return String(round2(value));
}

// ---------------------------------------------------------------- A5 / A4 columns

export type InvoiceColumnKey =
  | 'serial'
  | 'product'
  | 'pack'
  | 'hsn'
  | 'batch'
  | 'expiry'
  | 'batchExpiry'
  | 'qty'
  | 'mrp'
  | 'rate'
  | 'discount'
  | 'taxable'
  | 'gstPercent'
  | 'cgst'
  | 'sgst'
  | 'igst'
  | 'gstAmount'
  | 'gross'
  | 'discountPercent'
  | 'item'
  | 'amount';

export interface InvoiceColumn {
  key: InvoiceColumnKey;
  label: string;
  align: 'left' | 'right' | 'center';
  /** Share of the sheet's content width, in millimetres. */
  widthMm: number;
}

type ColumnSpec = [InvoiceColumnKey, string, InvoiceColumn['align'], number];

/**
 * The item table's columns for a sheet format.
 *
 * Every column but the product is fixed and the product takes what is left, so
 * the table is exactly the printable width.
 *
 * The row is what the customer paid: MRP, quantity, discount, the GST rate
 * and the net amount. The taxable value and the CGST/SGST split are not per-row
 * columns - with the tax inside the price they read as tax charged on top -
 * and are stated per rate in the GST summary and per HSN in the HSN summary,
 * which is where the law asks for them. Rate appears only when a line was sold
 * below its MRP (`showRate`), so every row still adds up. A5 stacks the expiry
 * under the batch and prints the pack under the product name. HSN is wide
 * enough for a full 8-digit code.
 */
export function invoiceColumns(
  format: PageFormat,
  options: { isInterState: boolean; taxLabel?: string | null; showRate?: boolean },
): InvoiceColumn[] {
  const tax = text(options.taxLabel) ?? 'GST';
  const rate = options.showRate ?? false;
  const specs: ColumnSpec[] =
    format === 'A4'
      ? [
          ['serial', 'Sr', 'center', 5.5],
          ['product', 'Product', 'left', 0],
          ['pack', 'Pack', 'left', 11],
          ['hsn', 'HSN', 'left', 15],
          ['batch', 'Batch', 'left', 20],
          ['expiry', 'Exp', 'center', 10],
          ['qty', 'Qty', 'right', 8],
          ['mrp', 'MRP', 'right', 14],
          ...(rate ? ([['rate', 'Rate', 'right', 14]] as ColumnSpec[]) : []),
          ['discount', 'Disc', 'right', 12],
          ['gstPercent', `${tax}%`, 'right', 10],
          ['amount', 'Net Amount', 'right', 19],
        ]
      : [
          ['serial', 'Sr', 'center', 4],
          ['product', 'Product', 'left', 0],
          ['hsn', 'HSN', 'left', 13],
          ['batchExpiry', 'Batch/Exp', 'left', 18],
          ['qty', 'Qty', 'right', 6],
          ['mrp', 'MRP', 'right', 11.5],
          ...(rate ? ([['rate', 'Rate', 'right', 11.5]] as ColumnSpec[]) : []),
          ['discount', 'Disc', 'right', 10],
          ['gstPercent', `${tax}%`, 'right', 9],
          ['amount', 'Net Amt', 'right', 14],
        ];
  const used = specs.reduce((total, [, , , width]) => total + width, 0);
  return specs.map(([key, label, align, width]) => ({
    key,
    label,
    align,
    widthMm: key === 'product' ? PAPER[format].contentWidthMm - used : width,
  }));
}

/**
 * Whether any line was sold below its MRP. Only then does the item table need
 * a Rate column: at MRP the row reads MRP x Qty - Disc = Net Amount on its own.
 */
export function showsRateColumn(lines: readonly Pick<InvoicePrintLine, 'mrp' | 'rate'>[]): boolean {
  return lines.some((line) => line.mrp > 0 && Math.abs(line.mrp - line.rate) > 0.005);
}

/**
 * Whether the bill added GST on top of its prices. With the tax inside the
 * price (MRP-inclusive) the bill is Gross - Discount = Net, and listing the
 * taxable value and CGST/SGST in the totals reads as tax charged twice; the
 * GST and HSN summaries carry the tax instead.
 */
export function taxAddedOnTop(model: Pick<InvoicePrintModel, 'totals'>): boolean {
  const { gross, discount, net, roundOff, delivery } = model.totals;
  return Math.abs(round2(gross - discount) - round2(net - roundOff - delivery)) > 0.05;
}

function sizedColumns(format: PageFormat, specs: ColumnSpec[], flexKey: InvoiceColumnKey): InvoiceColumn[] {
  const used = specs.reduce((total, [, , , width]) => total + width, 0);
  return specs.map(([key, label, align, width]) => ({
    key,
    label,
    align,
    widthMm: key === flexKey ? PAPER[format].contentWidthMm - used : width,
  }));
}

/**
 * The Retail template's item table, as most chemists' software prints it:
 * the line's amount before discount, the discount as a percentage, and the
 * net. Rate appears only when a line went below its MRP.
 */
export function retailColumns(format: PageFormat, options: { showRate?: boolean; taxLabel?: string | null }): InvoiceColumn[] {
  const tax = text(options.taxLabel) ?? 'GST';
  const rate = options.showRate ?? false;
  const specs: ColumnSpec[] =
    format === 'A4'
      ? [
          ['serial', 'SN', 'center', 6],
          ['product', 'Product name', 'left', 0],
          ['pack', 'Pack', 'left', 11],
          ['hsn', 'HSN', 'left', 15],
          ['batch', 'Batch', 'left', 18],
          ['expiry', 'Exp', 'center', 9],
          ['qty', 'Qty', 'right', 7],
          ['mrp', 'M.R.P', 'right', 13],
          ...(rate ? ([['rate', 'Rate', 'right', 13]] as ColumnSpec[]) : []),
          ['gstPercent', `${tax}%`, 'right', 9],
          ['gross', 'Amount', 'right', 15],
          ['discountPercent', 'Dis%', 'right', 9],
          ['amount', 'Net', 'right', 16],
        ]
      : [
          ['serial', 'SN', 'center', 4.5],
          ['product', 'Product name', 'left', 0],
          ['hsn', 'HSN', 'left', 12.5],
          ['batchExpiry', 'Batch/Exp', 'left', 16],
          ['qty', 'Qty', 'right', 5.5],
          ['mrp', 'M.R.P', 'right', 11],
          ...(rate ? ([['rate', 'Rate', 'right', 11]] as ColumnSpec[]) : []),
          ['gstPercent', `${tax}%`, 'right', 7.5],
          ['gross', 'Amount', 'right', 12],
          ['discountPercent', 'Dis%', 'right', 7.5],
          ['amount', 'Net', 'right', 13],
        ];
  return sizedColumns(format, specs, 'product');
}

/**
 * The Modern template's item table: the item with its HSN, pack and MRP under
 * the name, and the taxable value and the tax split on every line.
 */
export function modernColumns(format: PageFormat, options: { isInterState: boolean; taxLabel?: string | null }): InvoiceColumn[] {
  const tax = text(options.taxLabel) ?? 'GST';
  const compact = format === 'A5';
  const specs: ColumnSpec[] = [
    ['serial', '#', 'center', compact ? 4 : 6],
    ['item', 'Item', 'left', 0],
    ['batchExpiry', 'Batch / Exp', 'left', compact ? 15 : 22],
    ['qty', 'Qty', 'right', compact ? 6 : 9],
    ['rate', 'Rate', 'right', compact ? 10 : 15],
    ['discount', 'Disc', 'right', compact ? 9 : 12],
    ['taxable', 'Taxable', 'right', compact ? 11 : 17],
    ['gstPercent', tax, 'right', compact ? 7 : 10],
    ...(options.isInterState
      ? ([['igst', 'IGST', 'right', compact ? 11 : 16]] as ColumnSpec[])
      : ([
          ['cgst', 'CGST', 'right', compact ? 9.5 : 14],
          ['sgst', 'SGST', 'right', compact ? 9.5 : 14],
        ] as ColumnSpec[])),
    ['amount', 'Amount', 'right', compact ? 12 : 18],
  ];
  return sizedColumns(format, specs, 'item');
}

/**
 * The Retail template's one-line GST statement, one per rate:
 * "GST 5%: ₹2,115.27 × 2.5% + 2.5% = CGST ₹52.89 + SGST ₹52.89".
 */
export function gstStatementLines(
  model: Pick<InvoicePrintModel, 'gstSummary' | 'isInterState'>,
  format: (amount: number) => string,
): string[] {
  return model.gstSummary
    .filter((row) => row.ratePercent > 0)
    .map((row) => {
      const half = rateText(row.ratePercent / 2);
      return model.isInterState
        ? `GST ${rateText(row.ratePercent)}%: ${format(row.taxable)} × ${rateText(row.ratePercent)}% = IGST ${format(row.igst)}`
        : `GST ${rateText(row.ratePercent)}%: ${format(row.taxable)} × ${half}% + ${half}% = CGST ${format(row.cgst)} + SGST ${format(row.sgst)}`;
    });
}

/**
 * The `upi://pay` link the bill's QR encodes: the seller's UPI ID and name,
 * the balance due when there is one (a paid bill leaves the amount to the
 * payer), and the bill's number as the note so the payment can be matched.
 */
export function upiPayUri(
  model: Pick<InvoicePrintModel, 'seller' | 'payment' | 'reference'>,
): string | null {
  const upiId = text(model.seller.upiId);
  if (!upiId) return null;
  const parts = [
    ['pa', upiId],
    ['pn', model.seller.name],
    ...(model.payment.due > 0 ? [['am', round2(model.payment.due).toFixed(2)]] : []),
    ['cu', 'INR'],
    ['tn', `Bill ${model.reference}`],
  ];
  return `upi://pay?${parts.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;
}

/** What Settings knows about the seller, for the sample bill it previews. */
export interface SampleInvoiceSeller {
  legalName?: string | null;
  tradeName?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  cin?: string | null;
  upiId?: string | null;
  terms?: string | null;
  drugLicenceForms?: Array<{ form: string; number: string | null | undefined }>;
  invoiceNumber: string;
  invoiceDate: string;
}

/**
 * A two-line bill with figures that add up (MRP inclusive of GST, one line
 * discounted), headed with the clinic's own details: what Settings previews
 * each layout with, so a choice is made against the real thing.
 */
export function sampleInvoiceJson(seller: SampleInvoiceSeller): InvoiceJson {
  return {
    invoiceNumber: seller.invoiceNumber,
    code: 'SAMPLE',
    invoiceDate: seller.invoiceDate,
    issuedAt: `${seller.invoiceDate}T05:30:00Z`,
    counterName: 'Counter 1',
    supplier: {
      legalName: text(seller.legalName),
      tradeName: text(seller.tradeName) ?? (text(seller.legalName) ? null : 'Your pharmacy'),
      gstin: text(seller.gstin),
      stateCode: text(seller.stateCode),
      address: text(seller.address),
      phone: text(seller.phone),
      email: text(seller.email),
      cin: text(seller.cin),
      upiId: text(seller.upiId),
      terms: text(seller.terms),
      drugLicenceForms: (seller.drugLicenceForms ?? []).filter((entry) => text(entry.number)),
    },
    buyer: { name: 'Sample Customer', mobile: '9876543210', placeOfSupplyStateCode: null },
    prescriber: { name: 'Dr. A. Sharma', registrationNo: null },
    lines: [
      {
        serial: 1,
        medicineName: 'Paracetamol 650 mg Tablet',
        packSize: '15 TAB',
        salesUnitLabel: 'Strip',
        batchNo: 'PCM2611',
        expiryDate: '2028-03-31',
        hsnCode: '30049099',
        qty: 2,
        mrp: 30.9,
        rate: 30.9,
        discountAmount: 0,
        taxableValue: 58.86,
        gstPercent: 5,
        cgstAmount: 1.47,
        sgstAmount: 1.47,
        igstAmount: 0,
        totalAmount: 61.8,
      },
      {
        serial: 2,
        medicineName: 'Gentle Skin Cleanser 125 ml',
        packSize: '125 ML',
        salesUnitLabel: 'Bottle',
        batchNo: 'GSC7720',
        expiryDate: '2027-11-30',
        hsnCode: '33049910',
        qty: 1,
        mrp: 450,
        rate: 450,
        discountAmount: 45,
        taxableValue: 343.22,
        gstPercent: 18,
        cgstAmount: 30.89,
        sgstAmount: 30.89,
        igstAmount: 0,
        totalAmount: 405,
      },
    ],
    totals: {
      grossAmount: 511.8,
      discountAmount: 45,
      taxableValue: 402.08,
      cgstAmount: 32.36,
      sgstAmount: 32.36,
      igstAmount: 0,
      cessAmount: 0,
      taxAmount: 64.72,
      roundOffAmount: 0.2,
      invoiceTotal: 467,
    },
    payment: { method: 'UPI', paidAmount: 467, dueAmount: 0, status: 'Paid' },
    isInterState: false,
  };
}

/** `weight` of a brand colour over white, as `#rrggbb`: the branded template's tints. */
export function tintHex(hex: string, weight: number): string {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return '#f3f4f6';
  const mix = (channel: string) =>
    Math.round(255 - (255 - parseInt(channel, 16)) * Math.max(0, Math.min(1, weight)))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(match[1])}${mix(match[2])}${mix(match[3])}`;
}

// ---------------------------------------------------------------- 80 mm lines

/**
 * Cuts to `width` characters, ending in a full stop the way a hand-written
 * abbreviation does, so a clipped name reads as shortened rather than whole.
 */
export function truncateText(value: string, width: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (width <= 0) return '';
  if (clean.length <= width) return clean;
  return width === 1 ? clean.slice(0, 1) : `${clean.slice(0, width - 1).trimEnd()}.`;
}

/**
 * Word-wraps to `width` characters a line, splitting a word only when it is
 * longer than a whole line (a batch code, a long salt name). With `maxLines`,
 * the last line kept is truncated rather than dropping text silently.
 */
export function wrapText(value: string, width: number, maxLines = Infinity): string[] {
  const words = value.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (width <= 0 || words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (let word of words) {
    while (word.length > width) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (!current) current = word;
    else if (current.length + 1 + word.length <= width) current = `${current} ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = truncateText(`${kept[maxLines - 1]} ${lines[maxLines]}`, width);
  return kept;
}

/**
 * `left` and `right` on one line, `right` flush to the edge; on two when they
 * do not both fit - a figure is never truncated to make room for a label.
 */
export function spreadLine(left: string, right: string, width: number): string[] {
  if (left.length + 1 + right.length <= width) {
    return [`${left}${' '.repeat(width - left.length - right.length)}${right}`];
  }
  // A label that fits keeps its own spacing: truncating squeezes runs of
  // spaces, and the item rows lost the two-space gaps the others print.
  return [left.length <= width ? left : truncateText(left, width), right.padStart(width)];
}

/**
 * Short labelled parts ("HSN 3004", "Exp 08/27") laid along lines, two spaces
 * apart, a part moving whole to the next line rather than being split: "MRP"
 * at the end of one line and its figure at the start of the next reads as two
 * different things.
 */
export function packParts(parts: readonly string[], width: number, gap = '  '): string[] {
  const lines: string[] = [];
  let current = '';
  for (const part of parts) {
    const piece = truncateText(part, width);
    if (!piece) continue;
    if (!current) current = piece;
    else if (current.length + gap.length + piece.length <= width) current = `${current}${gap}${piece}`;
    else {
      lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface ThermalItemLines {
  /** Name and pack, the first line carrying the serial. */
  title: string[];
  /** HSN, batch, expiry and - when the customer paid less - MRP. */
  detail: string[];
  /** Quantity × rate, discount and GST rate, with the amount flush right. */
  figures: string[];
}

/**
 * One item on the 80 mm roll, as fixed-width lines.
 *
 * Three short lines per item rather than a squeezed table: 42 characters cannot
 * hold a GST invoice's columns, and a pharmacist checks the batch and expiry
 * against the strip in the customer's hand, so those get a line of their own.
 */
export function thermalItemLines(
  line: InvoicePrintLine,
  options: { width?: number; indent?: number } = {},
): ThermalItemLines {
  const width = options.width ?? THERMAL_LINE_CHARS;
  const serial = `${line.serial}.`;
  const indent = Math.max(options.indent ?? 0, serial.length + 1);
  const pad = ' '.repeat(indent);
  const inner = width - indent;

  const name = line.packSize ? `${line.name} (${line.packSize})` : line.name;
  const title = wrapText(name, inner, 3).map(
    (value, index) => `${index === 0 ? serial.padEnd(indent) : pad}${value}`,
  );

  // The count is printed once, on the figures row the header's "Qty x Rate"
  // names: "10 tablets x 12.50" when the unit fits beside the amount, else the
  // bare count, so the item keeps the header's three rows. Repeating the count
  // as "Qty 15 pieces" on a row of its own read as a second quantity and threw
  // the rows out of line with the header (QA P5/P6). When the amount needs a
  // row of its own anyway, the unit goes back beside the count if it fits.
  // The figures count in the loose unit the rate is per; a quantity kept in
  // packs ("2 strips + 5 tablets") goes up with the detail.
  const amount = fixed2(line.amount);
  const figuresWith = (qty: string) =>
    [`${qty} x ${fixed2(line.rate)}`, line.discount > 0 ? `Disc ${fixed2(line.discount)}` : null, `${rateText(line.gstPercent)}%`]
      .filter(Boolean)
      .join('  ');
  const withUnit = figuresWith(`${qtyText(line.qty)} ${unitWord(line.unitLabel, line.qty)}`.trim());
  const bare = figuresWith(qtyText(line.qty));
  const oneRow = (left: string) => left.length + 1 + amount.length <= inner;
  const left = oneRow(withUnit) || (!oneRow(bare) && withUnit.length <= inner) ? withUnit : bare;
  const packs = packQtyText(line);

  const parts = [
    line.hsnCode ? `HSN ${line.hsnCode}` : null,
    line.batchNo ? `B.${line.batchNo}` : null,
    line.expiry ? `Exp ${line.expiry}` : null,
    line.mrp > 0 && round2(line.mrp) !== round2(line.rate) ? `MRP ${fixed2(line.mrp)}` : null,
    packs ? `Qty ${packs}` : null,
  ].filter((value): value is string => Boolean(value));
  const detail = packParts(parts, inner).map((value) => `${pad}${value}`);

  const figures = spreadLine(left, amount, inner).map((value) => `${pad}${value}`);

  return { title, detail, figures };
}

/**
 * "TAX INVOICE" only when the seller has a GSTIN on the bill. A branch with no
 * GST profile (and no clinic-wide one) still bills, but a document headed
 * "tax invoice" with no GSTIN on it is not one.
 */
export function invoiceTitle(model: Pick<InvoicePrintModel, 'seller'>): string {
  return model.seller.gstin ? 'TAX INVOICE' : 'INVOICE';
}

type PaymentView = Pick<InvoicePrintModel, 'payment'>;

/**
 * A bill with nothing tendered and an amount due went out on credit. The sale
 * row still carries a payment method (the API needs one), which read "Cash"
 * on an invoice nobody paid.
 */
export function wentOnCredit(model: PaymentView): boolean {
  const { tenders, paid, due } = model.payment;
  return tenders.length === 0 && paid <= 0 && due > 0;
}

/**
 * The payment in the invoice header: "Cash ₹12.16 + UPI ₹5.00 + Card ₹3.00"
 * for a bill paid several ways, else the one method.
 */
export function paymentSummary(model: PaymentView, format: (amount: number) => string): string {
  const { tenders, method } = model.payment;
  if (wentOnCredit(model)) return 'Credit';
  if (tenders.length > 1) {
    return tenders.map((share) => `${share.method} ${format(share.amount)}`).join(' + ');
  }
  return tenders[0]?.method ?? method ?? '';
}

/**
 * The payment rows under the total: "Payment mode: Card" with what it paid,
 * one row per method for a bill paid several ways, "Credit" when nothing was
 * tendered.
 */
export function paymentModeRows(model: PaymentView): Array<{ label: string; amount: number }> {
  const { tenders, method, paid } = model.payment;
  if (wentOnCredit(model)) return [{ label: 'Payment mode: Credit', amount: paid }];
  if (tenders.length > 1) {
    return tenders.map((share) => ({ label: `Payment mode: ${share.method}`, amount: share.amount }));
  }
  const only = tenders[0]?.method ?? method;
  return [{ label: only ? `Payment mode: ${only}` : 'Paid', amount: paid }];
}

