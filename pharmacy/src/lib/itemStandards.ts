/**
 * Standard values for the item master, offered beside the clinic's own masters.
 *
 * A new clinic's masters are empty, so every dropdown on the item form used to
 * be an empty text box and each person typed their own spelling ("Tab",
 * "tablet", "TAB."). These are the names Indian pharmacy software and the
 * pack labels themselves use. They are suggestions, not a closed list: the
 * clinic's own master entries come first, anything else can still be typed,
 * and a value picked or typed here is filed into the master by the server.
 *
 * Nothing here carries a tax rate. GST comes from the clinic's own dated tax
 * master (Sept-2025 rationalisation is exactly why): an HSN listed below only
 * describes the goods.
 */

// What kind of product it is - the shelf and the report group. What it does
// in the body is the therapeutic class, and its form (tablet, injection) is
// the dosage form, so neither is repeated here.
export const STANDARD_CATEGORIES = [
  'Allopathic Medicine',
  'Ayurvedic',
  'Homeopathic',
  'Unani / Siddha',
  'Cosmeceutical',
  'Nutraceutical / Supplement',
  'Surgical & Consumables',
  'Medical Device',
  'Personal Care',
  'Baby Care',
  'General',
] as const;

/** Categories that are not medicines, so they have no therapeutic class. */
export const NON_MEDICINE_CATEGORIES: readonly string[] = [
  'Surgical & Consumables',
  'Medical Device',
  'Personal Care',
  'Baby Care',
];

/** Whether an item of this category is a medicine: not a bandage, device or soap. */
export function isMedicineCategory(category: string): boolean {
  const value = category.trim().toLowerCase();
  return !NON_MEDICINE_CATEGORIES.some((entry) => entry.toLowerCase() === value);
}

/** Whether an item of this category needs a therapeutic class. */
export function needsTherapeuticClass(category: string): boolean {
  return isMedicineCategory(category);
}

/** Dosage forms, with what each is normally sold and bought as. */
export interface DosageProfile {
  form: string;
  /** Sales (base) unit: what one unit of stock is. */
  salesUnit: string;
  /** Purchase unit and how many sales units it holds. */
  purchaseUnit: string;
  unitsPerPurchaseUnit: number;
  /** Typical pack-size labels, most common first. */
  packSizes: string[];
  /** Whether loose (single-unit) sale is normal for this form. */
  looseSale: boolean;
}

export const DOSAGE_PROFILES: readonly DosageProfile[] = [
  { form: 'Tablet', salesUnit: 'Tablet', purchaseUnit: 'Strip', unitsPerPurchaseUnit: 10, packSizes: ['1x10', '1x15', '1x6', '1x30'], looseSale: true },
  { form: 'Capsule', salesUnit: 'Capsule', purchaseUnit: 'Strip', unitsPerPurchaseUnit: 10, packSizes: ['1x10', '1x15', '1x6'], looseSale: true },
  { form: 'Syrup', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['100 ml', '60 ml', '200 ml'], looseSale: false },
  { form: 'Suspension', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['60 ml', '100 ml', '30 ml'], looseSale: false },
  { form: 'Drops', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['10 ml', '5 ml', '15 ml'], looseSale: false },
  { form: 'Injection', salesUnit: 'Vial', purchaseUnit: 'Vial', unitsPerPurchaseUnit: 1, packSizes: ['1 vial', '1 ml', '2 ml', '10 ml'], looseSale: false },
  { form: 'Ampoule', salesUnit: 'Ampoule', purchaseUnit: 'Box', unitsPerPurchaseUnit: 5, packSizes: ['1x5', '1x10', '1 ml'], looseSale: true },
  { form: 'Cream', salesUnit: 'Tube', purchaseUnit: 'Tube', unitsPerPurchaseUnit: 1, packSizes: ['15 g', '30 g', '20 g', '50 g'], looseSale: false },
  { form: 'Ointment', salesUnit: 'Tube', purchaseUnit: 'Tube', unitsPerPurchaseUnit: 1, packSizes: ['15 g', '10 g', '20 g', '30 g'], looseSale: false },
  { form: 'Gel', salesUnit: 'Tube', purchaseUnit: 'Tube', unitsPerPurchaseUnit: 1, packSizes: ['15 g', '20 g', '30 g', '50 g'], looseSale: false },
  { form: 'Lotion', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['50 ml', '100 ml', '30 ml', '200 ml'], looseSale: false },
  { form: 'Solution', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['30 ml', '60 ml', '100 ml'], looseSale: false },
  { form: 'Serum', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['30 ml', '15 ml', '50 ml'], looseSale: false },
  { form: 'Face Wash', salesUnit: 'Tube', purchaseUnit: 'Tube', unitsPerPurchaseUnit: 1, packSizes: ['50 g', '100 g', '70 g', '100 ml'], looseSale: false },
  { form: 'Sunscreen', salesUnit: 'Tube', purchaseUnit: 'Tube', unitsPerPurchaseUnit: 1, packSizes: ['50 g', '30 g', '75 g', '50 ml'], looseSale: false },
  { form: 'Shampoo', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['100 ml', '75 ml', '200 ml'], looseSale: false },
  { form: 'Soap', salesUnit: 'Piece', purchaseUnit: 'Piece', unitsPerPurchaseUnit: 1, packSizes: ['75 g', '100 g', '125 g'], looseSale: false },
  { form: 'Foam', salesUnit: 'Can', purchaseUnit: 'Can', unitsPerPurchaseUnit: 1, packSizes: ['50 g', '100 g'], looseSale: false },
  { form: 'Powder', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['100 g', '50 g', '200 g'], looseSale: false },
  { form: 'Dusting Powder', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['50 g', '75 g', '100 g'], looseSale: false },
  { form: 'Sachet', salesUnit: 'Sachet', purchaseUnit: 'Box', unitsPerPurchaseUnit: 10, packSizes: ['1x10', '1 g', '5 g'], looseSale: true },
  { form: 'Spray', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['30 ml', '50 ml', '100 ml'], looseSale: false },
  { form: 'Inhaler', salesUnit: 'Inhaler', purchaseUnit: 'Inhaler', unitsPerPurchaseUnit: 1, packSizes: ['200 MDI', '120 MDI'], looseSale: false },
  { form: 'Eye Drops', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['5 ml', '10 ml'], looseSale: false },
  { form: 'Ear Drops', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['10 ml', '5 ml'], looseSale: false },
  { form: 'Nasal Spray', salesUnit: 'Bottle', purchaseUnit: 'Bottle', unitsPerPurchaseUnit: 1, packSizes: ['10 ml', '15 ml'], looseSale: false },
  { form: 'Suppository', salesUnit: 'Suppository', purchaseUnit: 'Strip', unitsPerPurchaseUnit: 5, packSizes: ['1x5', '1x10'], looseSale: true },
  { form: 'Patch', salesUnit: 'Patch', purchaseUnit: 'Box', unitsPerPurchaseUnit: 5, packSizes: ['1x5', '1x10'], looseSale: true },
  { form: 'Shampoo Sachet', salesUnit: 'Sachet', purchaseUnit: 'Strip', unitsPerPurchaseUnit: 10, packSizes: ['1x10'], looseSale: true },
  { form: 'Device', salesUnit: 'Piece', purchaseUnit: 'Piece', unitsPerPurchaseUnit: 1, packSizes: ['1 piece'], looseSale: false },
  { form: 'Consumable', salesUnit: 'Piece', purchaseUnit: 'Box', unitsPerPurchaseUnit: 100, packSizes: ['1x100', '1x50', '1 piece'], looseSale: true },
];

export const STANDARD_DOSAGE_FORMS: readonly string[] = DOSAGE_PROFILES.map((profile) => profile.form);

/** Units a stock line is counted, bought or boxed in. */
export const STANDARD_UNITS = [
  'Tablet',
  'Capsule',
  'Strip',
  'Blister',
  'Bottle',
  'Tube',
  'Jar',
  'Vial',
  'Ampoule',
  'Sachet',
  'Piece',
  'Pair',
  'Can',
  'Inhaler',
  'Syringe',
  'Suppository',
  'Patch',
  'Kit',
  'Pack',
  'Box',
  'Carton',
  'Case',
] as const;

/** Units that box other units: the case / outer pack. */
export const STANDARD_CASE_UNITS = ['Box', 'Carton', 'Case', 'Pack'] as const;

export const STANDARD_THERAPEUTIC_CLASSES = [
  'Antibiotic',
  'Antifungal',
  'Antiviral',
  'Antihistamine',
  'Topical Corticosteroid',
  'Systemic Corticosteroid',
  'Retinoid',
  'Anti-acne',
  'Depigmenting / Skin Lightening',
  'Keratolytic',
  'Emollient / Moisturiser',
  'Sunscreen',
  'Hair Growth / Anti-hair-fall',
  'Immunosuppressant',
  'Antiseptic / Disinfectant',
  'Scabicide / Pediculicide',
  'Analgesic / NSAID',
  'Antacid / PPI',
  'Antiemetic',
  'Anthelmintic',
  'Antidiabetic',
  'Antihypertensive',
  'Vitamin & Mineral',
  'Antioxidant',
  'Local Anaesthetic',
  'Vaccine / Immunological',
] as const;

/** Pharmacopoeial storage statements, as printed on packs. */
export const STANDARD_STORAGE_CONDITIONS = [
  'Store below 25°C',
  'Store below 30°C',
  'Store at 2–8°C (refrigerate). Do not freeze',
  'Store in a cool, dry place',
  'Protect from light and moisture',
  'Store below 25°C. Protect from light',
] as const;

/** Whether a storage statement means the cold chain. */
export function isColdChainStorage(condition: string): boolean {
  return /2\s*[-–]\s*8\s*°?\s*c|refrigerat/i.test(condition);
}

/**
 * HSN headings a pharmacy stocks, with what they cover. Descriptions only —
 * the rate is the clinic's tax master's.
 */
export const STANDARD_HSN: ReadonlyArray<{ code: string; description: string }> = [
  { code: '3004', description: 'Medicaments in measured doses (tablets, capsules, creams, syrups, injections)' },
  { code: '3003', description: 'Medicaments not in measured doses (bulk)' },
  { code: '3002', description: 'Vaccines, sera, blood products' },
  { code: '3005', description: 'Wadding, gauze, bandages, dressings' },
  { code: '3006', description: 'Pharmaceutical goods: sutures, first-aid kits, gels for medical use' },
  { code: '3304', description: 'Beauty and skin-care preparations, sunscreens' },
  { code: '3305', description: 'Hair preparations (shampoo, hair oil)' },
  { code: '3401', description: 'Soap and cleansing bars' },
  { code: '2106', description: 'Food supplements / nutraceuticals' },
  { code: '4015', description: 'Rubber gloves' },
  { code: '6307', description: 'Face masks and other made-up textile articles' },
  { code: '9018', description: 'Medical instruments: syringes, needles, cannulas' },
  { code: '9025', description: 'Thermometers' },
];

/** Drug schedules under the Drugs and Cosmetics Rules, 1945. */
export const SCHEDULE_OPTIONS = [
  { value: '', label: 'General / OTC', rx: false },
  { value: 'G', label: 'Schedule G — under medical supervision', rx: true },
  { value: 'H', label: 'Schedule H — Rx only', rx: true },
  { value: 'H1', label: 'Schedule H1 — Rx only, register kept', rx: true },
  { value: 'X', label: 'Schedule X — narcotic / psychotropic, Rx in duplicate', rx: true },
] as const;

/** Whether a schedule can only be sold on a prescription. */
export function scheduleNeedsRx(schedule: string): boolean {
  return SCHEDULE_OPTIONS.some((option) => option.value === schedule.trim().toUpperCase() && option.rx);
}

/** The standard profile for a dosage form, matched case- and space-insensitively. */
export function dosageProfile(form: string): DosageProfile | null {
  const key = form.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return null;
  return DOSAGE_PROFILES.find((profile) => profile.form.toLowerCase() === key) ?? null;
}

/**
 * The clinic's own entries first, then the standards they do not already
 * have, de-duplicated without regard to case.
 */
export function mergeOptions(
  own: ReadonlyArray<string>,
  standard: ReadonlyArray<string>,
): { own: string[]; standard: string[] } {
  const seen = new Set<string>();
  const ownOut: string[] = [];
  for (const name of own) {
    const key = name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    ownOut.push(name.trim());
  }
  const standardOut = standard.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { own: ownOut, standard: standardOut };
}

