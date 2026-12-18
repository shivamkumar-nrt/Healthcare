/**
 * The billing counter's view of a sellable item.
 *
 * The backend keeps a medicine and its batches apart, which is right for
 * inventory but wrong for a POS line: what the counter picks up is one batch
 * of one medicine, priced. `SellableBatch` is that pairing, and it is what the
 * whole POS screen works in.
 */

import type { PosProduct } from './posCatalogue';
import { formatExpiry, toNumber, type QtyUnits } from './format';
import { apiGetSafe, apiPost, toQueryString } from './http';
import type { Medicine, MedicineBatch } from './pharmacyApi';
import { nameWithStrength } from './productName';

export type ScheduleCategory = 'Schedule H' | 'Schedule H1' | 'Narcotics' | 'General';

export interface SellableBatch {
  /** Composite, because a line is identified by both. */
  id: string;
  medicineId: string;
  batchId: string | null;
  medicineName: string;
  medicineCode: string;
  saltComposition: string;
  manufacturer: string;
  batchNumber: string;
  /** `MM/YY`, as printed on the pack. */
  expiryDate: string;
  expiryDateIso: string | null;
  daysToExpiry: number | null;
  isExpired: boolean;
  rackLocation: string;
  stockQuantity: number;
  /** Printed on the pack. Shown to the customer, not what the bill charges. */
  mrp: number;
  /** What the bill charges per unit. This is the figure the backend prices at. */
  sellingPrice: number;
  /**
   * The item's MRP per sales unit, the ceiling the bill may not cross. The
   * batch `mrp` above can be per pack, so the cap reads the item's.
   */
  unitMrp: number;
  /** The item says its selling price already holds its GST. */
  taxInclusive: boolean;
  /** Purchase price. Null when the role may not see cost. */
  ptr: number | null;
  gstPercent: number;
  scheduleCategory: ScheduleCategory;
  prescriptionRequired: boolean;
  /** Sold only on a prescription: Schedule G, H, H1 or X, or flagged so (the server's rule). */
  rxOnly?: boolean;
  packingLabel: string;
  salesUnitLabel: string;
  /** The tariff code the invoice prints against this line. */
  hsnCode: string;
  /**
   * The largest discount that still leaves the line above cost. Null when cost
   * is hidden from this role - in which case the operator's policy cap is the
   * only limit shown, and the backend enforces the rest.
   */
  maxSafeDiscount: number | null;
  /**
   * Sellable batches of this medicine expiring sooner, counted when the batch
   * was picked. Above zero the pick is a FEFO override, and the API takes the
   * line only with a reason for it.
   */
  skipsSoonerExpiring?: number;
  /**
   * Loose units in the pack this item must leave in, when it is not sold
   * loose (a sealed bottle of 100); absent or 1 when any quantity may go.
   */
  wholePack?: number;
  /** The pack's name ("Bottle"), for the whole-pack message. */
  packLabel?: string;
  /**
   * Loose units in one pack when the item is bought in packs of several (a
   * strip of 10), so a quantity can be typed as strips and tablets. 1 or
   * absent for an item sold as bought.
   */
  unitsPerPack?: number;
}

/** The quantity steps a line moves in: one whole pack, or one unit. */
export function packStep(batch: Pick<SellableBatch, 'wholePack'>): number {
  return Math.max(1, Math.trunc(batch.wholePack ?? 1) || 1);
}

/** A typed quantity rounded up to whole packs where the item needs them. */
export function wholePackQty(batch: Pick<SellableBatch, 'wholePack'>, qty: number): number {
  const step = packStep(batch);
  const wanted = Math.max(1, Math.trunc(qty) || 1);
  return Math.ceil(wanted / step) * step;
}

/**
 * Loose units per pack a line's quantity can be typed in. A whole-pack item
 * always has its pack; a line saved before `unitsPerPack` existed falls back
 * to that.
 */
export function lineUnitsPerPack(batch: Pick<SellableBatch, 'unitsPerPack' | 'wholePack'>): number {
  return Math.max(1, Math.trunc(batch.unitsPerPack ?? 1) || 1, packStep(batch));
}

/** What a batch on the bill is counted in, for `showQty`. */
export function batchQtyUnits(
  batch: Pick<SellableBatch, 'unitsPerPack' | 'wholePack' | 'packLabel' | 'salesUnitLabel'>,
): QtyUnits {
  return { unitsPerPack: lineUnitsPerPack(batch), packLabel: batch.packLabel, unitLabel: batch.salesUnitLabel };
}

/** A quantity in loose units as whole packs and the loose rest: 25 tablets in strips of 10 is 2 + 5. */
export function splitQty(qty: number, perPack: number): { packs: number; loose: number } {
  const per = Math.max(1, Math.trunc(perPack) || 1);
  const whole = Math.max(0, Math.trunc(qty) || 0);
  if (per === 1) return { packs: 0, loose: whole };
  return { packs: Math.floor(whole / per), loose: whole % per };
}

/** Packs and loose units back to loose units; blanks and junk count as nothing. */
export function qtyFromParts(packs: string | number, loose: string | number, perPack: number): number {
  const whole = (value: string | number) => Math.max(0, Math.trunc(Number(value)) || 0);
  return whole(packs) * Math.max(1, Math.trunc(perPack) || 1) + whole(loose);
}

export interface BilledItem {
  /** Stable within the cart; not a server id. */
  key: string;
  batch: SellableBatch;
  quantity: number;
  discountPercent: number;
  unitPrice: number;
  mrpTotal: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  netAmount: number;
}

export interface CustomerInfo {
  patientId: string | null;
  name: string;
  phone: string;
  doctorName: string;
  patientAge?: string;
}

export const EMPTY_CUSTOMER: CustomerInfo = {
  patientId: null,
  name: '',
  phone: '',
  doctorName: '',
};

export interface PatientOption {
  id: string;
  patientNumber: string;
  fullName: string;
  phone: string | null;
  gender: string | null;
  age: number | null;
  primaryDoctor: string | null;
}

// ---------------------------------------------------------------------------
// Adapters
// ---------------------------------------------------------------------------

/**
 * Normalises whatever the drug master calls the schedule into the four buckets
 * the counter treats differently. Anything unrecognised is `General`, which is
 * the safe default: it triggers no statutory register on its own, and the
 * backend writes the H1 register from its own copy of the schedule regardless.
 */
/**
 * Whether an item may only be sold on a prescription, as the server decides it
 * (`pharmacy.compliance.ts`): flagged so, or in Schedule G, H, H1 or X.
 */
/**
 * Why the bill cannot be paid yet: a prescription-only line with no doctor and
 * no linked prescription. The server's `prescriberMissingFor`, word for word.
 */
export function prescriberMissingMessage(
  items: readonly { batch: Pick<SellableBatch, 'medicineName' | 'rxOnly'> }[],
  hasPrescriber: boolean,
): string | null {
  if (hasPrescriber) return null;
  const names = [...new Set(items.filter((item) => item.batch.rxOnly).map((item) => item.batch.medicineName))];
  if (!names.length) return null;
  return `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} sold only on a prescription. Pick the prescribing doctor.`;
}

export function isPrescriptionOnlyItem(schedule: string | null | undefined, prescriptionRequired: unknown): boolean {
  const value = (schedule ?? '').trim().toUpperCase().replace(/^SCHEDULE\s+/, '');
  return Boolean(prescriptionRequired) || ['G', 'H', 'H1', 'X'].includes(value);
}


export function toScheduleCategory(schedule: string | null | undefined): ScheduleCategory {
  const value = (schedule ?? '').trim().toUpperCase();
  if (!value) return 'General';
  if (value.includes('H1')) return 'Schedule H1';
  if (value.includes('NARCOTIC') || value === 'X' || value.includes('SCHEDULE X')) return 'Narcotics';
  if (value.includes('H')) return 'Schedule H';
  return 'General';
}

/**
 * The discount at which a line stops making money.
 *
 * Compared on the selling price, because that is what the bill charges, and
 * with tax taken out of it when the clinic prices GST-inclusive - a margin
 * measured against money that belongs to the government is not a margin. Two
 * points of headroom are kept back: selling at exactly cost is not something
 * the counter should be nudged toward.
 */
export function computeMaxSafeDiscount(
  sellingPrice: number,
  purchasePrice: number | null | undefined,
  gstPercent: number,
  priceIncludesGst = false,
): number | null {
  if (purchasePrice === null || purchasePrice === undefined) return null;
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) return null;
  if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) return 100;

  const exGst = priceIncludesGst
    ? sellingPrice / (1 + toNumber(gstPercent) / 100)
    : sellingPrice;
  if (exGst <= 0) return 0;

  const headroom = ((exGst - purchasePrice) / exGst) * 100;
  return Math.max(0, Math.min(100, Math.floor(headroom) - 2));
}

export function toSellableBatch(
  medicine: PosProduct,
  batch: MedicineBatch | null,
  priceIncludesGst = false,
): SellableBatch {
  const mrp = toNumber(batch?.mrp ?? medicine.mrp);
  // The backend prices a line at its batch's selling price (the item's when
  // the batch has none), so that is what the preview has to use. MRP is what
  // is printed on the box. No fallback to MRP: an item with no selling price
  // is billed at nothing, and the counter has to show that rather than a
  // price the invoice will not carry.
  const batchSellingPrice = toNumber(batch?.sellingPrice);
  const sellingPrice = batchSellingPrice > 0 ? batchSellingPrice : toNumber(medicine.sellingPrice);
  const purchasePrice = batch?.purchasePrice ?? medicine.purchasePrice ?? null;
  const gstPercent = toNumber(medicine.gstPercent);

  const displayName = nameWithStrength(medicine.name, medicine.strength);

  return {
    id: batch ? `${medicine.id}:${batch.id}` : medicine.id,
    medicineId: medicine.id,
    batchId: batch?.id ?? null,
    medicineName: displayName,
    medicineCode: medicine.code,
    saltComposition: medicine.genericName || medicine.composition || '—',
    manufacturer: medicine.manufacturer || '—',
    batchNumber: batch?.batchNo ?? medicine.batchNo ?? '—',
    expiryDate: formatExpiry(batch?.expiryDate ?? medicine.expiryDate),
    expiryDateIso: batch?.expiryDate ?? medicine.expiryDate ?? null,
    daysToExpiry: batch ? toNumber(batch.daysToExpiry) : null,
    isExpired: batch ? Boolean(batch.isExpired) : false,
    rackLocation: medicine.rackLocation || '—',
    stockQuantity: batch ? toNumber(batch.availableQty) : toNumber(medicine.stockQty),
    mrp,
    sellingPrice,
    unitMrp: toNumber(medicine.mrp),
    taxInclusive: (medicine.taxType ?? '').trim().toLowerCase() === 'inclusive',
    ptr: purchasePrice === null || purchasePrice === undefined ? null : toNumber(purchasePrice),
    gstPercent,
    scheduleCategory: toScheduleCategory(medicine.schedule),
    prescriptionRequired: Boolean(medicine.prescriptionRequired),
    rxOnly: isPrescriptionOnlyItem(medicine.schedule, medicine.prescriptionRequired),
    packingLabel: medicine.packSize || medicine.salesUnitLabel || 'Unit',
    salesUnitLabel: medicine.salesUnitLabel || 'Unit',
    hsnCode: medicine.hsnCode || '',
    // Mirrors the server's whole-pack rule (`pharmacy.loose-sale.ts`).
    wholePack:
      batch?.looseSaleAllowed === false && toNumber(batch.unitsPerPurchaseUnit) > 1
        ? Math.trunc(toNumber(batch.unitsPerPurchaseUnit))
        : 1,
    packLabel: batch?.purchaseUnitLabel || 'pack',
    unitsPerPack:
      toNumber(batch?.unitsPerPurchaseUnit) > 1 && Boolean(batch?.purchaseUnitLabel?.trim())
        ? Math.trunc(toNumber(batch?.unitsPerPurchaseUnit))
        : 1,
    maxSafeDiscount: computeMaxSafeDiscount(
      sellingPrice,
      purchasePrice,
      gstPercent,
      priceIncludesGst,
    ),
  };
}

/**
 * What one unit is billed at, never above its MRP - the server's
 * `resolveMrpSafePricing`. A tax-exclusive price whose price + GST would cross
 * MRP is billed at MRP with the tax inside it; an inclusive price above MRP is
 * cut to MRP.
 */
export function mrpSafeUnitPrice(
  batch: Pick<SellableBatch, 'sellingPrice' | 'unitMrp' | 'taxInclusive' | 'gstPercent'>,
  priceIncludesGst = false,
): { unitPrice: number; priceIncludesGst: boolean; cappedAtMrp: boolean } {
  const sellingPrice = Math.max(0, batch.sellingPrice || 0);
  const mrp = Math.max(0, batch.unitMrp || 0);
  if (priceIncludesGst || batch.taxInclusive) {
    const capped = mrp > 0 && sellingPrice > mrp;
    return { unitPrice: capped ? mrp : sellingPrice, priceIncludesGst: true, cappedAtMrp: capped };
  }
  const withTax = Math.round(sellingPrice * (1 + Math.max(0, batch.gstPercent) / 100) * 100) / 100;
  if (mrp > 0 && withTax > mrp) {
    return { unitPrice: mrp, priceIncludesGst: true, cappedAtMrp: true };
  }
  return { unitPrice: sellingPrice, priceIncludesGst: false, cappedAtMrp: false };
}

/** What one unit of a catalogue medicine is billed at, before any batch is picked. */
export function medicineBilledUnitPrice(medicine: PosProduct, priceIncludesGst = false): number {
  return mrpSafeUnitPrice(
    {
      sellingPrice: toNumber(medicine.sellingPrice),
      unitMrp: toNumber(medicine.mrp),
      taxInclusive: (medicine.taxType ?? '').trim().toLowerCase() === 'inclusive',
      gstPercent: toNumber(medicine.gstPercent),
    },
    priceIncludesGst,
  ).unitPrice;
}

/**
 * Prices one cart line, the same way the server will.
 *
 * The line is charged at the selling price, the discount comes off that, and
 * whether tax is then extracted or added depends on how the clinic prices -
 * `priceIncludesGst` on its GST profile. Getting this wrong is not cosmetic:
 * the operator quotes the preview out loud before the bill exists.
 *
 * CGST and SGST split evenly. An inter-state B2B bill is settled by the
 * backend, which knows the buyer GSTIN; the counter's default is a local
 * supply.
 */
export function priceLine(
  batch: SellableBatch,
  quantity: number,
  discountPercent: number,
  key?: string,
  priceIncludesGst = false,
): BilledItem {
  const qty = Math.max(0, Math.floor(quantity));
  const discount = Math.max(0, Math.min(100, discountPercent));
  const pricing = mrpSafeUnitPrice(batch, priceIncludesGst);
  const unitPrice = pricing.unitPrice;
  const grossAmount = unitPrice * qty;
  const afterDiscount = grossAmount * (1 - discount / 100);

  const gstRate = batch.gstPercent / 100;
  const taxableValue =
    pricing.priceIncludesGst && gstRate > 0 ? afterDiscount / (1 + gstRate) : afterDiscount;
  const totalGst = taxableValue * gstRate;

  return {
    key: key ?? `${batch.id}#${Date.now()}`,
    batch,
    quantity: qty,
    discountPercent: discount,
    unitPrice,
    mrpTotal: grossAmount,
    taxableValue,
    cgstAmount: totalGst / 2,
    sgstAmount: totalGst / 2,
    netAmount: taxableValue + totalGst,
  };
}

export interface CartTotals {
  grossMrpTotal: number;
  discountTotal: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  netBeforeRound: number;
  netPayableTotal: number;
  roundOff: number;
  totalUnits: number;
  lineCount: number;
}

export function totalsFor(items: BilledItem[], roundToRupee = true): CartTotals {
  const grossMrpTotal = items.reduce((sum, item) => sum + item.mrpTotal, 0);
  const discountTotal = items.reduce(
    (sum, item) => sum + item.mrpTotal * (item.discountPercent / 100),
    0,
  );
  const taxableValue = items.reduce((sum, item) => sum + item.taxableValue, 0);
  const cgstTotal = items.reduce((sum, item) => sum + item.cgstAmount, 0);
  const sgstTotal = items.reduce((sum, item) => sum + item.sgstAmount, 0);
  const netBeforeRound = items.reduce((sum, item) => sum + item.netAmount, 0);
  const netPayableTotal = roundToRupee
    ? Math.round(netBeforeRound)
    : Math.round(netBeforeRound * 100) / 100;

  return {
    grossMrpTotal,
    discountTotal,
    taxableValue,
    cgstTotal,
    sgstTotal,
    netBeforeRound,
    netPayableTotal,
    roundOff: netPayableTotal - netBeforeRound,
    totalUnits: items.reduce((sum, item) => sum + item.quantity, 0),
    lineCount: items.length,
  };
}

// ---------------------------------------------------------------------------
// Patient lookup
// ---------------------------------------------------------------------------

/**
 * Registers a walk-in as a patient from the counter: name and mobile, the rest
 * filled in at the clinic later. Without it a new customer could only ever be
 * billed as a walk-in, so their bills built no history, refill or credit.
 */
export async function registerCounterPatient(input: {
  fullName: string;
  phone: string;
}): Promise<{ id: string; fullName: string; phone: string | null }> {
  return apiPost<{ id: string; fullName: string; phone: string | null }>('/patients', {
    fullName: input.fullName.trim(),
    phone: input.phone.trim(),
  });
}

/** A mobile number the clinic can register a patient against. */
export function isRegistrableMobile(phone: string): boolean {
  return /^[6-9]\d{9}$/.test(phone.trim());
}

/**
 * Finds a registered patient by name, number or mobile.
 *
 * Degrades to an empty list rather than throwing: a counter operator without
 * patient-search rights can still bill a walk-in, and losing the typeahead
 * should not stop them.
 */
export async function searchPatients(term: string, limit = 10): Promise<PatientOption[]> {
  const search = term.trim();
  if (search.length < 2) return [];

  const response = await apiGetSafe<{ data?: PatientOption[] } | PatientOption[]>(
    `/patients${toQueryString({ search, limit, sortBy: 'fullName:ASC' })}`,
    [],
  );

  const rows = Array.isArray(response) ? response : (response?.data ?? []);
  return rows;
}
