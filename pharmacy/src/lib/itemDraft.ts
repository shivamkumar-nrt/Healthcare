import type { Medicine } from './pharmacyApi';
import { packLadderProblem } from './itemForm';
import {
  dosageProfile,
  isColdChainStorage,
  isMedicineCategory,
  needsTherapeuticClass,
  scheduleNeedsRx,
} from './itemStandards';

/**
 * The item form's rules, with no React in sight.
 *
 * The form is a draft of strings — what the fields show — and every rule
 * that ties one field to another lives here: what a dosage form, a schedule,
 * a class or a storage condition switches on; which combinations cannot be
 * saved; how a price typed per pack becomes the per-unit price the server
 * keeps. Kept pure so each rule is tested by passing values in.
 *
 * The item itself has no price: prices arrive on batches, and each goods
 * receipt writes its batch's prices onto the item. The only price this form
 * takes is the opening batch's, when the item comes with stock.
 */

export interface ItemDraft {
  // What it is
  name: string;
  genericName: string;
  manufacturer: string;
  marketer: string;
  category: string;
  dosageForm: string;
  strength: string;
  composition: string;
  barcode: string;
  // Pack
  packSize: string;
  purchaseUnitLabel: string;
  unitsPerPurchaseUnit: string;
  salesUnitLabel: string;
  caseUnitLabel: string;
  purchaseUnitsPerCase: string;
  // Tax and selling rules
  discountCapPercent: string;
  gstPercent: string;
  hsnCode: string;
  // Rules
  schedule: string;
  itemCategory: string;
  prescriptionRequired: boolean;
  isAntibiotic: boolean;
  isNarcotic: boolean;
  isRefrigerated: boolean;
  isHighRisk: boolean;
  looseSaleAllowed: boolean;
  // Stock levels, in sales units: the low-stock alert, when a reorder is
  // suggested and how much, and the most to hold
  minStockLevel: string;
  reorderLevel: string;
  reorderQuantity: string;
  maxStockLevel: string;
  supplierId: string;
  // Storage
  therapeuticClass: string;
  storageCondition: string;
  rackLocation: string;
  // Opening stock (new items only), priced per pack as printed
  stockQty: string;
  mrpPack: string;
  costPack: string;
  batchNo: string;
  expiryDate: string;
  mfgDate: string;
  /** Where opening stock goes: `warehouse:<id>`, `pharmacy:<id>` or '' (the clinic default). */
  receiveInto: string;
}

export type ItemField = keyof ItemDraft;

/** Flags a rule switched on rather than a person, so the rule may switch them off. */
export type AutoFlag = 'prescriptionRequired' | 'isNarcotic' | 'isAntibiotic' | 'isRefrigerated';

/** Pack fields typed by hand, which a dosage form then leaves alone. */
export type PackField = 'packSize' | 'purchaseUnitLabel' | 'unitsPerPurchaseUnit' | 'salesUnitLabel' | 'looseSaleAllowed';

export interface DraftState {
  draft: ItemDraft;
  auto: ReadonlySet<AutoFlag>;
  touched: ReadonlySet<PackField>;
}

export const ITEM_KINDS = ['Rx medicine', 'OTC', 'Cosmeceutical', 'Consumable'] as const;
export const GST_RATES = [0, 5, 12, 18, 28] as const;

export function emptyDraft(): ItemDraft {
  return {
    name: '',
    genericName: '',
    manufacturer: '',
    marketer: '',
    category: 'General',
    dosageForm: '',
    strength: '',
    composition: '',
    barcode: '',
    packSize: '',
    purchaseUnitLabel: 'Strip',
    unitsPerPurchaseUnit: '1',
    salesUnitLabel: 'Strip',
    caseUnitLabel: '',
    purchaseUnitsPerCase: '1',
    discountCapPercent: '',
    gstPercent: '12',
    hsnCode: '',
    schedule: '',
    itemCategory: 'Rx medicine',
    prescriptionRequired: false,
    isAntibiotic: false,
    isNarcotic: false,
    isRefrigerated: false,
    isHighRisk: false,
    looseSaleAllowed: false,
    // One pack: stock levels are typed in the pack the item is ordered in.
    minStockLevel: '1',
    reorderLevel: '',
    reorderQuantity: '',
    maxStockLevel: '',
    supplierId: '',
    therapeuticClass: '',
    storageCondition: '',
    rackLocation: '',
    stockQty: '',
    mrpPack: '',
    costPack: '',
    batchNo: '',
    expiryDate: '',
    mfgDate: '',
    receiveInto: '',
  };
}

// ---------------------------------------------------------------------------
// Numbers and prices
// ---------------------------------------------------------------------------

const num = (value: string): number => (value.trim() === '' ? NaN : Number(value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Sales units in one purchase unit: 10 tablets in a strip. At least 1. */
export function unitsPerPack(draft: Pick<ItemDraft, 'unitsPerPurchaseUnit'>): number {
  const value = Math.trunc(Number(draft.unitsPerPurchaseUnit));
  return Number.isFinite(value) && value >= 1 ? value : 1;
}

/**
 * Sales units in one of the units the stock levels are typed in.
 *
 * The pharmacy orders in packs, so it sets its min alert, reorder point,
 * reorder quantity and maximum in packs too (2 strips, not 40 tablets). They
 * are stored in sales units, as stock is counted. An item with no pack of
 * several keeps its sales unit (factor 1).
 */
export function levelUnitsPerPack(draft: Pick<ItemDraft, 'unitsPerPurchaseUnit' | 'purchaseUnitLabel'>): number {
  return draft.purchaseUnitLabel.trim() ? unitsPerPack(draft) : 1;
}

/** A stored level (sales units) as typed in the form (packs): 40 tablets at 20 a strip is "2". */
export function levelInPacks(value: number | null | undefined, perPack: number): string {
  if (value == null) return '';
  return String(Math.round((Number(value) / Math.max(1, perPack)) * 100) / 100);
}

/** The per-unit price the server keeps for a price typed per pack. */
export function unitPriceFromPack(packPrice: number, units: number): number {
  return round2(packPrice / Math.max(1, units));
}

/** What a stored per-unit price comes to per pack, for showing it again. */
export function packPriceFromUnit(unitPrice: number, units: number): number {
  return round2(unitPrice * Math.max(1, units));
}

/**
 * Said when a pack price does not divide into whole paise per unit: ₹25 for 3
 * tablets is kept as ₹8.33 each, which bills ₹24.99 for the strip.
 */
export function packRoundingNote(packPrice: number, units: number, label: string): string | null {
  if (!(packPrice > 0) || units <= 1) return null;
  const perUnit = unitPriceFromPack(packPrice, units);
  const back = packPriceFromUnit(perUnit, units);
  if (Math.abs(back - packPrice) < 0.005) return null;
  return `Kept as ₹${perUnit.toFixed(2)} each, so a full ${label.toLowerCase() || 'pack'} bills ₹${back.toFixed(2)}.`;
}

// ---------------------------------------------------------------------------
// One field changes, and what follows from it
// ---------------------------------------------------------------------------

export interface ChangeContext {
  /** The clinic's current GST rate for an HSN, when its tax master has one. */
  gstForHsn?: (hsn: string) => number | null;
  /** The manufacturer a brand belongs to, when the brand master says. */
  manufacturerOfBrand?: (brand: string) => string | null;
}

/** A pack label that states a count: "1x10", "1 x 15". */
const PACK_COUNT_LABEL = /^\s*1\s*[x×]\s*(\d+)\s*$/i;

const isAntibioticClass = (value: string) => /^antibiotic/i.test(value.trim());

/**
 * Set one field, and apply what it implies. A flag a rule switched on is
 * remembered as automatic, so undoing the cause switches it off again; a flag
 * a person switched is theirs and no rule touches it afterwards.
 */
export function applyChange<K extends ItemField>(
  state: DraftState,
  key: K,
  value: ItemDraft[K],
  context: ChangeContext = {},
): DraftState {
  const draft: ItemDraft = { ...state.draft, [key]: value };
  const auto = new Set(state.auto);
  const touched = new Set(state.touched);

  const setAuto = (flag: AutoFlag, on: boolean) => {
    if (on) {
      if (!draft[flag]) {
        draft[flag] = true;
        auto.add(flag);
      }
    } else if (auto.has(flag)) {
      draft[flag] = false;
      auto.delete(flag);
    }
  };

  if ((['prescriptionRequired', 'isNarcotic', 'isAntibiotic', 'isRefrigerated'] as ItemField[]).includes(key)) {
    auto.delete(key as AutoFlag);
  }
  if ((['packSize', 'purchaseUnitLabel', 'unitsPerPurchaseUnit', 'salesUnitLabel', 'looseSaleAllowed'] as ItemField[]).includes(key)) {
    touched.add(key as PackField);
  }

  switch (key) {
    case 'dosageForm': {
      const profile = dosageProfile(String(value));
      if (profile) {
        if (!touched.has('salesUnitLabel')) draft.salesUnitLabel = profile.salesUnit;
        if (!touched.has('purchaseUnitLabel')) draft.purchaseUnitLabel = profile.purchaseUnit;
        if (!touched.has('unitsPerPurchaseUnit')) draft.unitsPerPurchaseUnit = String(profile.unitsPerPurchaseUnit);
        // Only a count ("1x10") can be worked out; a weight or volume ("15 g",
        // "100 ml") is a guess the form does not show, so it is left empty
        // rather than printed on a 60 ml bottle.
        const countLabel = profile.packSizes.find((size) => PACK_COUNT_LABEL.test(size));
        if (!touched.has('packSize') && !draft.packSize.trim() && countLabel) {
          draft.packSize = `1x${unitsPerPack(draft)}`;
        }
        if (!touched.has('looseSaleAllowed')) draft.looseSaleAllowed = profile.looseSale && unitsPerPack(draft) > 1;
      }
      break;
    }
    case 'schedule': {
      const rx = scheduleNeedsRx(String(value));
      setAuto('isNarcotic', String(value).trim().toUpperCase() === 'X');
      setAuto('prescriptionRequired', rx || draft.isNarcotic);
      if (rx && draft.itemCategory === 'OTC') draft.itemCategory = 'Rx medicine';
      break;
    }
    case 'isNarcotic': {
      // A narcotic is only ever sold on a prescription.
      if (value) setAuto('prescriptionRequired', true);
      else setAuto('prescriptionRequired', scheduleNeedsRx(draft.schedule));
      break;
    }
    case 'therapeuticClass':
      setAuto('isAntibiotic', isAntibioticClass(String(value)));
      break;
    case 'storageCondition':
      setAuto('isRefrigerated', isColdChainStorage(String(value)));
      break;
    case 'hsnCode': {
      const code = String(value).trim().split(/\s/)[0] ?? '';
      draft.hsnCode = code;
      const rate = context.gstForHsn?.(code);
      if (rate != null) draft.gstPercent = String(rate);
      break;
    }
    case 'marketer': {
      const maker = context.manufacturerOfBrand?.(String(value));
      if (maker && !draft.manufacturer.trim()) draft.manufacturer = maker;
      break;
    }
    case 'unitsPerPurchaseUnit':
      // Loose sale means selling part of a pack; a pack of one has no part.
      if (unitsPerPack(draft) <= 1) draft.looseSaleAllowed = false;
      // A "1x10" label the form filled in follows the count it describes.
      if (!touched.has('packSize') && PACK_COUNT_LABEL.test(draft.packSize)) {
        draft.packSize = `1x${unitsPerPack(draft)}`;
      }
      break;
    default:
      break;
  }

  return { draft, auto, touched };
}

// ---------------------------------------------------------------------------
// What stops the item being saved
// ---------------------------------------------------------------------------

export type DraftErrors = Partial<Record<ItemField, string>>;

export interface ValidateOptions {
  today: string;
  isEdit: boolean;
  manufacturerOfBrand?: (brand: string) => string | null;
}

export function validateDraft(draft: ItemDraft, options: ValidateOptions): DraftErrors {
  const errors: DraftErrors = {};
  const need = (key: ItemField, message: string) => {
    if (!String(draft[key] ?? '').trim()) errors[key] = message;
  };
  need('name', 'Give the item its name as on the pack.');
  // Salt, form, category and therapeutic class are optional.
  need('manufacturer', 'Pick the company that makes it.');

  if (draft.name.trim().length > 200) errors.name = 'Keep the name under 200 characters.';
  if (draft.barcode.trim() && !/^[0-9A-Za-z-]{4,32}$/.test(draft.barcode.trim())) {
    errors.barcode = 'A barcode is 4–32 letters or digits.';
  }

  const brandMaker = options.manufacturerOfBrand?.(draft.marketer);
  if (
    brandMaker &&
    draft.manufacturer.trim() &&
    brandMaker.trim().toLowerCase() !== draft.manufacturer.trim().toLowerCase()
  ) {
    errors.marketer = `${draft.marketer.trim()} is a ${brandMaker} brand — pick ${brandMaker} as the company, or another brand.`;
  }

  // Pack
  for (const key of ['unitsPerPurchaseUnit', 'purchaseUnitsPerCase'] as const) {
    const value = num(draft[key]);
    if (!Number.isInteger(value) || value < 1) errors[key] = 'A whole number, 1 or more.';
  }
  const ladder = packLadderProblem({
    caseLabel: draft.caseUnitLabel,
    purchaseUnitsPerCase: Number(draft.purchaseUnitsPerCase) || 1,
    purchaseLabel: draft.purchaseUnitLabel,
    unitsPerPurchaseUnit: Number(draft.unitsPerPurchaseUnit) || 1,
    salesLabel: draft.salesUnitLabel,
  });
  if (ladder && !errors.unitsPerPurchaseUnit) errors.unitsPerPurchaseUnit = ladder;
  // The pack size label is not on the form; a "1x10" one follows the count
  // by itself (see `applyChange`), so there is nothing here to disagree.

  // Tax and selling rules
  if (draft.discountCapPercent.trim()) {
    const cap = num(draft.discountCapPercent);
    if (!(cap >= 0 && cap <= 100)) errors.discountCapPercent = 'Between 0 and 100.';
  }
  if (!(GST_RATES as readonly number[]).includes(Number(draft.gstPercent))) {
    errors.gstPercent = 'Pick a GST rate.';
  }
  if (draft.hsnCode.trim() && !/^(\d{4}|\d{6}|\d{8})$/.test(draft.hsnCode.trim())) {
    errors.hsnCode = 'HSN is 4, 6 or 8 digits.';
  }

  // Rules
  const rx = scheduleNeedsRx(draft.schedule);
  if (rx && !draft.prescriptionRequired) {
    errors.prescriptionRequired = `Schedule ${draft.schedule.toUpperCase()} is sold only on a prescription — keep "Prescription required" on.`;
  }
  if (draft.isNarcotic && !draft.prescriptionRequired) {
    errors.prescriptionRequired = 'A narcotic is sold only on a prescription — keep "Prescription required" on.';
  }
  if (draft.schedule.trim().toUpperCase() === 'X' && !draft.isNarcotic) {
    errors.isNarcotic = 'Schedule X is the narcotic and psychotropic schedule — keep "Narcotic" on.';
  }
  if (rx && draft.itemCategory === 'OTC') {
    errors.itemCategory = `Schedule ${draft.schedule.toUpperCase()} cannot be sold over the counter.`;
  }
  if (draft.looseSaleAllowed && unitsPerPack(draft) <= 1) {
    errors.looseSaleAllowed = 'Loose sale needs a pack of more than one unit.';
  }

  // Stock levels, typed in packs (see levelUnitsPerPack) and kept in sales units.
  const perPack = levelUnitsPerPack(draft);
  const levels = {
    min: num(draft.minStockLevel),
    reorder: num(draft.reorderLevel),
    max: num(draft.maxStockLevel),
  };
  for (const [key, value] of [
    ['minStockLevel', levels.min],
    ['reorderLevel', levels.reorder],
    ['reorderQuantity', num(draft.reorderQuantity)],
    ['maxStockLevel', levels.max],
  ] as const) {
    // In packs, part of a pack is fine (half a strip of 20 is 10 tablets); it
    // is rounded to the nearest sales unit when saved. In sales units, whole.
    const ok = Number.isFinite(value) && value >= 0 && (perPack > 1 || Number.isInteger(value));
    if (draft[key].trim() && !ok) {
      errors[key] = perPack > 1 ? '0 or more.' : 'A whole number, 0 or more.';
    }
  }
  if (!errors.maxStockLevel && levels.max > 0 && levels.min > levels.max) {
    errors.maxStockLevel = 'Maximum is below the min alert.';
  }
  if (!errors.reorderLevel && draft.reorderLevel.trim() && levels.reorder < levels.min) {
    errors.reorderLevel = 'Reorder before stock falls below the min alert — set it at or above it.';
  }
  if (!errors.reorderLevel && levels.max > 0 && levels.reorder > levels.max) {
    errors.reorderLevel = 'Reorder level is above the maximum.';
  }

  // Opening stock: optional, but stock always sits in a dated batch
  if (!options.isEdit) {
    const qty = num(draft.stockQty);
    const hasQty = draft.stockQty.trim() !== '' && qty > 0;
    if (draft.stockQty.trim() && !(Number.isInteger(qty) && qty >= 0)) {
      errors.stockQty = 'A whole number, 0 or more.';
    }
    if (hasQty && !draft.batchNo.trim()) errors.batchNo = 'Stock sits in a batch — enter its batch number.';
    // The opening batch is the only price the item starts with.
    if (hasQty) {
      const mrp = num(draft.mrpPack);
      const cost = num(draft.costPack);
      if (!(mrp > 0)) errors.mrpPack = 'Enter the MRP printed on this batch.';
      if (!(cost > 0)) errors.costPack = 'Enter what one pack of this batch cost you.';
      else if (mrp > 0 && cost > mrp) errors.costPack = 'Costs more than its MRP — check both figures.';
    }
    if (!hasQty && !errors.stockQty && draft.batchNo.trim()) {
      errors.stockQty = 'Enter how many are in this batch, or clear the batch to add the item without stock.';
    }
    if ((hasQty || draft.batchNo.trim()) && !draft.expiryDate) errors.expiryDate = 'Enter the batch expiry.';
    if (draft.expiryDate && !draft.batchNo.trim()) errors.batchNo = 'Enter the batch this expiry belongs to.';
    if (draft.expiryDate && draft.expiryDate <= options.today) errors.expiryDate = 'This batch has already expired.';
    if (draft.mfgDate) {
      if (draft.mfgDate > options.today) errors.mfgDate = 'Manufacture date is in the future.';
      else if (draft.expiryDate && draft.mfgDate >= draft.expiryDate) {
        errors.mfgDate = 'Manufacture date must be before expiry.';
      }
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Draft to request, and back
// ---------------------------------------------------------------------------

export interface PayloadOptions {
  isEdit: boolean;
}

const text = (value: string) => value.trim() || undefined;
const whole = (value: string, fallback: number) => {
  const parsed = Math.trunc(Number(value));
  return value.trim() && Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * What the API is sent. No price is sent for the item itself — it takes the
 * prices of the stock it receives. Opening stock carries its batch's prices,
 * per sales unit as the server keeps them. An edit sends neither, and the
 * server keeps what is stored for anything left out.
 */
export function draftPayload(draft: ItemDraft, options: PayloadOptions): Record<string, unknown> {
  const units = unitsPerPack(draft);
  const perUnit = (value: string) => (value.trim() ? unitPriceFromPack(Number(value), units) : undefined);
  const levelPack = levelUnitsPerPack(draft);
  const inSales = (value: string) => {
    const parsed = Number(value);
    return value.trim() && Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * levelPack)) : 0;
  };

  const payload: Record<string, unknown> = {
    name: draft.name.trim(),
    genericName: draft.genericName.trim(),
    manufacturer: draft.manufacturer.trim(),
    marketer: text(draft.marketer),
    category: draft.category.trim() || 'General',
    dosageForm: text(draft.dosageForm),
    strength: text(draft.strength),
    composition: text(draft.composition),
    barcode: text(draft.barcode),
    packSize: text(draft.packSize),
    purchaseUnitLabel: text(draft.purchaseUnitLabel),
    unitsPerPurchaseUnit: units,
    salesUnitLabel: text(draft.salesUnitLabel),
    caseUnitLabel: text(draft.caseUnitLabel),
    purchaseUnitsPerCase: Math.max(1, whole(draft.purchaseUnitsPerCase, 1)),
    discountCapPercent: draft.discountCapPercent.trim() ? Number(draft.discountCapPercent) : undefined,
    gstPercent: Number(draft.gstPercent),
    hsnCode: text(draft.hsnCode),
    schedule: draft.schedule.trim(),
    itemCategory: draft.itemCategory,
    prescriptionRequired: draft.prescriptionRequired,
    isAntibiotic: draft.isAntibiotic,
    isNarcotic: draft.isNarcotic,
    isRefrigerated: draft.isRefrigerated,
    isHighRisk: draft.isHighRisk,
    looseSaleAllowed: draft.looseSaleAllowed,
    // A blank reorder level suggests the reorder at the min alert; a blank
    // quantity or maximum lets the suggestion size the order from sales.
    // Typed in packs, stored in sales units.
    minStockLevel: inSales(draft.minStockLevel),
    reorderLevel: draft.reorderLevel.trim() ? inSales(draft.reorderLevel) : inSales(draft.minStockLevel),
    reorderQuantity: inSales(draft.reorderQuantity),
    maxStockLevel: inSales(draft.maxStockLevel),
    supplierId: text(draft.supplierId),
    therapeuticClass: text(draft.therapeuticClass),
    storageCondition: text(draft.storageCondition),
    rackLocation: text(draft.rackLocation),
  };

  if (!options.isEdit) {
    const qty = whole(draft.stockQty, 0);
    payload.stockQty = qty;
    if (qty > 0) {
      const mrp = perUnit(draft.mrpPack);
      payload.mrp = mrp;
      payload.purchasePrice = perUnit(draft.costPack);
      payload.sellingPrice = mrp;
    }
    if (draft.batchNo.trim()) {
      payload.batchNo = draft.batchNo.trim().toUpperCase();
      payload.expiryDate = draft.expiryDate;
      payload.mfgDate = draft.mfgDate || undefined;
      const [placeType, placeId] = draft.receiveInto.split(':');
      payload.warehouseId = placeType === 'warehouse' && placeId ? placeId : undefined;
      payload.pharmacyId = placeType === 'pharmacy' && placeId ? placeId : undefined;
    }
  }
  // Undefined keys are left out: the API reads a missing field as "keep".
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

/** An item as the form shows it. Its prices are its batches', not the form's. */
export function draftFromMedicine(medicine: Medicine): ItemDraft {
  const base = emptyDraft();
  const units = Math.max(1, Number(medicine.unitsPerPurchaseUnit) || 1);
  const count = (value: number | null | undefined) => (value == null ? '' : String(value));
  const levelPack = (medicine.purchaseUnitLabel || 'Strip').trim() ? units : 1;
  return {
    ...base,
    name: medicine.name ?? '',
    genericName: medicine.genericName ?? '',
    manufacturer: medicine.manufacturer ?? '',
    marketer: medicine.marketer ?? '',
    category: medicine.category ?? 'General',
    dosageForm: medicine.dosageForm ?? '',
    strength: medicine.strength ?? '',
    composition: medicine.composition ?? '',
    barcode: medicine.barcode ?? '',
    packSize: medicine.packSize ?? '',
    purchaseUnitLabel: medicine.purchaseUnitLabel || 'Strip',
    unitsPerPurchaseUnit: String(units),
    salesUnitLabel: medicine.salesUnitLabel || 'Strip',
    caseUnitLabel: medicine.caseUnitLabel ?? '',
    purchaseUnitsPerCase: String(medicine.purchaseUnitsPerCase ?? 1),
    discountCapPercent: count(medicine.discountCapPercent),
    gstPercent: String(medicine.gstPercent ?? 12),
    hsnCode: medicine.hsnCode ?? '',
    schedule: medicine.schedule ?? '',
    itemCategory: medicine.itemCategory || 'Rx medicine',
    prescriptionRequired: medicine.prescriptionRequired === true,
    isAntibiotic: medicine.isAntibiotic === true,
    isNarcotic: medicine.isNarcotic === true,
    isRefrigerated: medicine.isRefrigerated === true,
    isHighRisk: medicine.isHighRisk === true,
    looseSaleAllowed: medicine.looseSaleAllowed === true,
    // Kept in sales units, shown in the pack it is bought in.
    minStockLevel: levelInPacks(medicine.minStockLevel, levelPack),
    reorderLevel: levelInPacks(medicine.reorderLevel, levelPack),
    reorderQuantity: levelInPacks(medicine.reorderQuantity, levelPack),
    maxStockLevel: levelInPacks(medicine.maxStockLevel, levelPack),
    supplierId: medicine.supplierId ?? '',
    therapeuticClass: medicine.therapeuticClass ?? '',
    storageCondition: medicine.storageCondition ?? '',
    rackLocation: medicine.rackLocation ?? '',
  };
}

/** The facts the item cannot be saved without, and how many are in. */
export function essentialsProgress(draft: ItemDraft): { done: number; of: number } {
  const checks = [
    draft.name.trim(),
    draft.manufacturer.trim(),
  ];
  return { done: checks.filter(Boolean).length, of: checks.length };
}
