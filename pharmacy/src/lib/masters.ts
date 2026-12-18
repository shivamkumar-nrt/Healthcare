import { GST_STATES } from './invoiceLayout';
import {
  STANDARD_CATEGORIES,
  STANDARD_DOSAGE_FORMS,
  STANDARD_THERAPEUTIC_CLASSES,
} from './itemStandards';
import type { MasterDetails, MasterKind, MasterRecord } from './pharmacyApi';

/**
 * What the masters screen needs to know that has nothing to do with React.
 *
 * Which lists exist and what each is called, whether a row can be retired,
 * and which other rows are plausible merge targets for it. Kept here so the
 * screen is arrangement and these are decisions, each testable on its own.
 */

export interface MasterKindMeta {
  kind: MasterKind;
  /** The tab label. */
  title: string;
  /** Singular, for buttons and messages: Add a manufacturer. */
  singular: string;
  /** One line under the tab saying what the list is for. */
  blurb: string;
  /** Whether rows nest, which decides if the screen offers a parent. */
  nests: boolean;
}

export const MASTER_KIND_META: readonly MasterKindMeta[] = [
  {
    kind: 'category',
    title: 'Categories',
    singular: 'category',
    blurb:
      'How the shelf is organised — Dermatology, Surgical & Consumables. Use + Add sub-category on a row to go one level deeper.',
    nests: true,
  },
  {
    kind: 'brand',
    title: 'Brands',
    singular: 'brand',
    blurb:
      'The name on the pack, across every strength and pack size of it. A brand sits under its division, or straight under its manufacturer.',
    nests: true,
  },
  {
    kind: 'division',
    title: 'Divisions',
    singular: 'division',
    blurb:
      "A manufacturer's division, between the company and its brands. Optional — a brand with no division is still a brand.",
    nests: true,
  },
  {
    kind: 'manufacturer',
    title: 'Manufacturers',
    singular: 'manufacturer',
    blurb: 'Who makes it. One row per company, however many ways it gets typed.',
    nests: false,
  },
  {
    kind: 'salt',
    title: 'Salts',
    singular: 'salt',
    blurb:
      'The generic name on the pack, which a pharmacist substitutes on — Paracetamol, Amoxicillin. The strength (500 mg) belongs on the item, not here.',
    nests: false,
  },
  {
    kind: 'salt-group',
    title: 'Salt groups',
    singular: 'salt group',
    blurb: 'Salts that may stand in for one another.',
    nests: true,
  },
  {
    kind: 'dosage-form',
    title: 'Dosage forms',
    singular: 'dosage form',
    blurb: 'The form a medicine comes in — Tablet, Syrup, Cream, Injection.',
    nests: false,
  },
  {
    kind: 'therapeutic-class',
    title: 'Therapeutic classes',
    singular: 'therapeutic class',
    blurb:
      'What a medicine treats — Antibiotic, Antihistamine, Sunscreen. Use + Add sub-class on a row to go one level deeper.',
    nests: true,
  },
  {
    kind: 'unit',
    title: 'Units',
    singular: 'unit',
    blurb:
      'Tab, cap, ml, gm, pc, vial, sachet and unit come with the module. Add pack units such as strip or box, and say what each holds.',
    nests: false,
  },
  {
    kind: 'substitute-group',
    title: 'Substitute groups',
    singular: 'substitute group',
    blurb: 'Items that may be offered in place of one another at the counter.',
    nests: false,
  },
];

export function masterKindMeta(kind: MasterKind): MasterKindMeta {
  return (
    MASTER_KIND_META.find((meta) => meta.kind === kind) ?? MASTER_KIND_META[0]
  );
}

/**
 * Whether a row may be switched off, and why not when it may not.
 *
 * A seeded unit is refused because items count in it. A row in use is not
 * refused — switching it off hides it from new items while leaving the ones
 * already filed alone, which is exactly what retiring a discontinued brand
 * should do.
 */
export function retireRefusal(record: MasterRecord): string | null {
  if (record.isSystem) {
    return 'This unit comes with the module and items count in it. Rename it instead of switching it off.';
  }
  if (record.mergedIntoId) {
    return `Already merged into ${record.mergedIntoName ?? 'another record'}.`;
  }
  return null;
}

/**
 * The rows somebody might mean to merge this one into.
 *
 * Same list, still live, not itself. Sorted by what they are used by, most
 * first, because the row with 40 items behind it is almost always the one
 * that should survive.
 */
export function mergeTargets(
  record: MasterRecord,
  all: readonly MasterRecord[],
): MasterRecord[] {
  return all
    .filter(
      (candidate) =>
        candidate.id !== record.id &&
        candidate.kind === record.kind &&
        !candidate.mergedIntoId,
    )
    .sort((left, right) => right.itemCount - left.itemCount);
}

/**
 * Names in this list that differ only by case, spacing or a trailing dot.
 *
 * A hint, not a verdict: the screen shows "these two look alike" and a person
 * decides. Deliberately looser than the server's uniqueness check, which
 * compares case and spacing only — the point here is to surface the pairs
 * worth looking at, and "Sun Pharma" beside "Sun Pharma." is one of them.
 */
export function likelyDuplicates(
  records: readonly MasterRecord[],
): Array<[MasterRecord, MasterRecord]> {
  const loosen = (name: string) =>
    name
      .toLowerCase()
      .replace(/[.,'"()-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const byKey = new Map<string, MasterRecord[]>();
  for (const record of records) {
    if (record.mergedIntoId) continue;
    const key = loosen(record.name);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(record);
    else byKey.set(key, [record]);
  }

  const pairs: Array<[MasterRecord, MasterRecord]> = [];
  for (const bucket of byKey.values()) {
    for (let index = 1; index < bucket.length; index += 1) {
      pairs.push([bucket[0], bucket[index]]);
    }
  }
  return pairs;
}

/**
 * How a unit reads in a list: "Strip — 10 Tablet", or just its name.
 *
 * The factor is the clinic's default rather than any item's truth, so it is
 * shown as what it is and never presented as the pack size of anything.
 */
export function describeUnit(record: MasterRecord): string {
  if (!record.baseUnitName || !record.factorToBase) return record.name;
  return `${record.name} — ${record.factorToBase} ${record.baseUnitName}`;
}

/** A pack is a unit defined against another: a strip holds tablets. */
export function isPackUnit(record: MasterRecord): boolean {
  return Boolean(record.baseUnitId && record.factorToBase);
}

const tidyNumber = (value: number) => String(Number(value.toFixed(4)));

/**
 * How many basic units one of this unit is: Box → 10 Strip → 100 Tablet.
 * Null for a basic unit, or when the chain is broken or loops.
 */
export function unitInBasic(
  record: MasterRecord,
  all: readonly MasterRecord[],
): { quantity: number; unitName: string } | null {
  if (!isPackUnit(record)) return null;
  const byId = new Map(all.map((unit) => [unit.id, unit]));
  let quantity = 1;
  let cursor: MasterRecord | undefined = record;
  const seen = new Set<string>();
  while (cursor && isPackUnit(cursor)) {
    if (seen.has(cursor.id)) return null;
    seen.add(cursor.id);
    quantity *= Number(cursor.factorToBase);
    cursor = byId.get(cursor.baseUnitId as string);
  }
  return cursor ? { quantity, unitName: cursor.name } : null;
}

/**
 * The pack as one line: "1 Strip = 10 Tablet", and "1 Box = 10 Strip
 * (100 Tablet)" when it is a pack of packs. Null for a basic unit.
 */
export function packSentence(record: MasterRecord, all: readonly MasterRecord[]): string | null {
  if (!isPackUnit(record)) return null;
  const direct = `1 ${record.name} = ${tidyNumber(Number(record.factorToBase))} ${record.baseUnitName ?? '?'}`;
  const basic = unitInBasic(record, all);
  const base = all.find((unit) => unit.id === record.baseUnitId);
  return basic && base && isPackUnit(base)
    ? `${direct} (${tidyNumber(basic.quantity)} ${basic.unitName})`
    : direct;
}

/**
 * The units a pack may be defined against: any but itself and the packs
 * built on it, since "Strip = 10 Box" with "Box = 10 Strip" never ends.
 */
export function packBaseChoices(
  selfId: string | null,
  all: readonly MasterRecord[],
): MasterRecord[] {
  if (!selfId) return all.filter((unit) => !unit.mergedIntoId);
  const byId = new Map(all.map((unit) => [unit.id, unit]));
  const restsOnSelf = (unit: MasterRecord): boolean => {
    const seen = new Set<string>();
    let cursor: MasterRecord | undefined = unit;
    while (cursor && !seen.has(cursor.id)) {
      if (cursor.id === selfId) return true;
      seen.add(cursor.id);
      cursor = cursor.baseUnitId ? byId.get(cursor.baseUnitId) : undefined;
    }
    return false;
  };
  return all.filter((unit) => !unit.mergedIntoId && !restsOnSelf(unit));
}

// ---------------------------------------------------------------------------
// Families: which lists share one menu entry
// ---------------------------------------------------------------------------

export interface MasterFamily {
  /** The list the menu entry opens, and the family's name. */
  lead: MasterKind;
  /** The screen heading. */
  title: string;
  /** Every list shown as a tab under this entry, the lead first. */
  kinds: readonly MasterKind[];
}

/**
 * The Master menu names two catalogue lists (categories, manufacturers). The other five are smaller lists that belong
 * with one of them, so they are tabs beside it rather than menu entries of
 * their own: a division is a tier of a manufacturer and a brand sits under
 * one, a salt group a set of
 * salts, and dosage forms, therapeutic classes and substitute groups are other
 * ways of classifying the same shelf.
 */
export const MASTER_FAMILIES: readonly MasterFamily[] = [
  {
    lead: 'category',
    title: 'Categories & Salt',
    // Salt and units are filed under the item too, so they sit beside them.
    kinds: ['category', 'dosage-form', 'therapeutic-class', 'salt', 'unit'],
  },
  // A brand belongs to a manufacturer (through its division), so the three
  // are tabs of one screen.
  { lead: 'manufacturer', title: 'Manufacturers', kinds: ['manufacturer', 'division', 'brand'] },
];

/** The family a list belongs to; an unknown value opens Categories. */
export function familyOf(kind: string | null | undefined): MasterFamily {
  return (
    MASTER_FAMILIES.find((family) => (family.kinds as readonly string[]).includes(kind ?? '')) ??
    MASTER_FAMILIES[0]
  );
}

/** A `?kind=` value, trusted only when it names a real list. */
/**
 * Lists kept in the database but no longer offered as a screen, and the list
 * an old link to them opens instead. Salt groups were never linked to a salt,
 * an item or a substitution, so the tab only raised the question of what it
 * was for.
 */
export const RETIRED_KINDS: Readonly<Partial<Record<MasterKind, MasterKind>>> = {
  'salt-group': 'salt',
  // Never offered on the item form, and substitution works on composition.
  'substitute-group': 'category',
};

export function kindFromQuery(raw: string | null | undefined): MasterKind {
  const match = MASTER_KIND_META.find((meta) => meta.kind === raw);
  if (!match) return 'category';
  return RETIRED_KINDS[match.kind] ?? match.kind;
}

/**
 * Which list a record's "Under" picker draws from, or null when the list does
 * not nest.
 *
 * Mostly the list itself (a sub-category sits under a category), but §10's
 * chain crosses lists: a division sits under a manufacturer, and a brand under
 * a division. A brand also names its manufacturer directly, which is a
 * separate field and not this one.
 */
export function parentKindOf(kind: MasterKind): MasterKind | null {
  switch (kind) {
    case 'division':
      return 'manufacturer';
    case 'brand':
      return 'division';
    case 'category':
    case 'therapeutic-class':
    case 'salt-group':
      return kind;
    default:
      return null;
  }
}

/**
 * Whether a unit form is complete enough to send.
 *
 * A base unit (tablet, ml) holds nothing and needs neither field. A pack unit
 * must say both what it is counted in and how many: "Strip" alone cannot be
 * converted, and a factor with no unit behind it means nothing.
 */
export function unitConversionProblem(
  baseUnitId: string,
  factor: string,
): string | null {
  const hasBase = baseUnitId.trim() !== '';
  const hasFactor = factor.trim() !== '';
  if (!hasBase && !hasFactor) return null;
  if (!hasBase) return 'Choose the unit this one holds.';
  const value = Number(factor);
  if (!hasFactor || !Number.isFinite(value) || value <= 0) {
    return 'Say how many it holds — a number above zero.';
  }
  if (Math.round(value * 10000) !== value * 10000) {
    return 'Use at most four decimal places.';
  }
  return null;
}

/** The lists whose records carry company particulars. */
export function kindHasDetails(kind: MasterKind): boolean {
  return kind === 'manufacturer';
}

export type MasterDetailsField = keyof MasterDetails;

/** The particulars as the form holds them: every field a string, blank for unknown. */
export type MasterDetailsForm = Record<MasterDetailsField, string>;

const DETAIL_FIELDS: readonly MasterDetailsField[] = [
  'legalName',
  'gstin',
  'pan',
  'tin',
  'cin',
  'drugLicense',
  'contactPerson',
  'phone',
  'email',
  'website',
  'address',
  'city',
  'stateCode',
  'pincode',
];

/** Ids printed in capitals, whatever case they were typed in. */
const UPPER_CASE_FIELDS = new Set<MasterDetailsField>(['gstin', 'pan', 'tin', 'cin']);

/* Kept in step with the backend DTO, which has the final say. */
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;
const CIN_PATTERN = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** GST states for a picker, in code order. */
export const GST_STATE_OPTIONS: ReadonlyArray<{ code: string; name: string }> = Object.entries(
  GST_STATES,
)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.code.localeCompare(b.code));

export function detailsForm(details: MasterDetails | null | undefined): MasterDetailsForm {
  const form = {} as MasterDetailsForm;
  for (const field of DETAIL_FIELDS) form[field] = details?.[field] ?? '';
  return form;
}

function tidy(field: MasterDetailsField, value: string): string {
  const trimmed = value.trim();
  return UPPER_CASE_FIELDS.has(field) ? trimmed.toUpperCase() : trimmed;
}

/**
 * What is wrong with each field, if anything. Every field is optional, so
 * only a value that is present and malformed is a problem.
 */
export function detailsProblems(
  form: MasterDetailsForm,
): Partial<Record<MasterDetailsField, string>> {
  const value = (field: MasterDetailsField) => tidy(field, form[field]);
  const problems: Partial<Record<MasterDetailsField, string>> = {};
  const gstin = value('gstin');
  const pan = value('pan');

  if (gstin && !GSTIN_PATTERN.test(gstin)) {
    problems.gstin = '15 characters, like 24AADCS3124K1ZN.';
  }
  if (pan && !PAN_PATTERN.test(pan)) {
    problems.pan = '10 characters, like AADCS3124K.';
  } else if (pan && gstin && !problems.gstin && gstin.slice(2, 12) !== pan) {
    problems.pan = `Does not match the GSTIN, which carries ${gstin.slice(2, 12)}.`;
  }
  if (value('tin') && !/^[A-Z\d]{1,20}$/.test(value('tin'))) {
    problems.tin = 'Letters and digits only, up to 20.';
  }
  if (value('cin') && !CIN_PATTERN.test(value('cin'))) {
    problems.cin = '21 characters, like L24230GJ1993PLC019050.';
  }
  if (value('phone') && !/^\+?[\d\s()-]{6,20}$/.test(value('phone'))) {
    problems.phone = 'Digits, spaces, brackets and - only.';
  }
  if (value('email') && !EMAIL_PATTERN.test(value('email'))) {
    problems.email = 'Not an e-mail address.';
  }
  if (value('pincode') && !/^[1-9]\d{5}$/.test(value('pincode'))) {
    problems.pincode = '6 digits.';
  }
  return problems;
}

/**
 * The particulars to send: trimmed, ids upper-cased, blanks left out. Null
 * when nothing is filled in, which on an edit clears what was on file.
 */
export function detailsBody(form: MasterDetailsForm): MasterDetails | null {
  const body: MasterDetails = {};
  for (const field of DETAIL_FIELDS) {
    const value = tidy(field, form[field]);
    if (value) body[field] = value;
  }
  return Object.keys(body).length ? body : null;
}

/**
 * Fill what a GSTIN already says. Its first two digits are the state and
 * characters 3–12 are the PAN; a field somebody has already filled is left
 * alone.
 */
export function fillFromGstin(form: MasterDetailsForm): MasterDetailsForm {
  const gstin = tidy('gstin', form.gstin);
  if (!GSTIN_PATTERN.test(gstin)) return form;
  const stateCode = gstin.slice(0, 2);
  return {
    ...form,
    pan: form.pan.trim() ? form.pan : gstin.slice(2, 12),
    stateCode: form.stateCode.trim() || !GST_STATES[stateCode] ? form.stateCode : stateCode,
  };
}

// ---------------------------------------------------------------------------
// Lists that nest inside themselves, shown as a tree
// ---------------------------------------------------------------------------

/** A list whose records nest inside records of the same list. */
export function selfNests(kind: MasterKind): boolean {
  return parentKindOf(kind) === kind && !(kind in RETIRED_KINDS);
}

/** What one level down is called on the "+ Add …" button. */
export function childLabel(kind: MasterKind): string {
  return kind === 'therapeutic-class' ? 'sub-class' : `sub-${masterKindMeta(kind).singular}`;
}

export interface MasterTreeRow {
  record: MasterRecord;
  depth: number;
  hasChildren: boolean;
  isOpen: boolean;
}

/**
 * A nesting list as tree rows: each child under its parent, siblings in the
 * order given. Children of a collapsed row are hidden; while a search is
 * typed every match shows with its parents, whatever is collapsed. A row
 * whose parent is not in the list (retired or merged) shows at the top.
 */
export function masterTreeRows(
  rows: readonly MasterRecord[],
  collapsed: ReadonlySet<string>,
  search: string,
): MasterTreeRow[] {
  const ids = new Set(rows.map((row) => row.id));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const children = new Map<string | null, MasterRecord[]>();
  for (const row of rows) {
    const key = row.parentId && ids.has(row.parentId) ? row.parentId : null;
    children.set(key, [...(children.get(key) ?? []), row]);
  }

  const term = search.trim().toLowerCase();
  const shown = new Set<string>();
  if (term) {
    for (const row of rows) {
      if (!row.name.toLowerCase().includes(term) && !(row.code ?? '').toLowerCase().includes(term)) {
        continue;
      }
      const seen = new Set<string>();
      let cursor: MasterRecord | undefined = row;
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        shown.add(cursor.id);
        cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      }
    }
  }

  const out: MasterTreeRow[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number, hidden: boolean) => {
    for (const record of children.get(parentId) ?? []) {
      if (visited.has(record.id)) continue;
      visited.add(record.id);
      const isOpen = term ? true : !collapsed.has(record.id);
      const visible = term ? shown.has(record.id) : !hidden;
      if (visible) {
        out.push({ record, depth, hasChildren: (children.get(record.id)?.length ?? 0) > 0, isOpen });
      }
      walk(record.id, depth + 1, hidden || !isOpen);
    }
  };
  walk(null, 0, false);
  return out;
}

// ---------------------------------------------------------------------------
// Quick start: the usual entries, added in one go
// ---------------------------------------------------------------------------

export interface CommonMasters {
  names: readonly string[];
  /** Ticked to begin with: what most clinics keep. */
  preselected: readonly string[];
}

export const COMMON_MASTERS: Partial<Record<MasterKind, CommonMasters>> = {
  category: {
    names: STANDARD_CATEGORIES,
    preselected: ['Allopathic Medicine', 'Cosmeceutical', 'Nutraceutical / Supplement', 'Surgical & Consumables', 'General'],
  },
  'dosage-form': {
    names: STANDARD_DOSAGE_FORMS,
    preselected: ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Cream', 'Ointment', 'Gel', 'Lotion', 'Drops'],
  },
  'therapeutic-class': {
    names: STANDARD_THERAPEUTIC_CLASSES,
    preselected: [
      'Antibiotic',
      'Antifungal',
      'Antihistamine',
      'Topical Corticosteroid',
      'Anti-acne',
      'Emollient / Moisturiser',
      'Sunscreen',
    ],
  },
};

/** The usual entries this list does not have yet, compared on name only. */
export function missingCommon(kind: MasterKind, rows: readonly MasterRecord[]): string[] {
  const common = COMMON_MASTERS[kind];
  if (!common) return [];
  const have = new Set(rows.map((row) => row.name.trim().toLowerCase()));
  return common.names.filter((name) => !have.has(name.trim().toLowerCase()));
}
