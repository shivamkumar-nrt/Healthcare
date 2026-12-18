/**
 * Choices and value rules for the consultation's medicine table.
 *
 * Pure, so the stored strings are tested rather than eyeballed: the frequency a
 * doctor picks is what the pharmacy's refill estimate reads and what the
 * prescription prints, so it must stay one predictable string per choice.
 */

export interface PrescriptionChoice {
  value: string;
  label: string;
}

export interface PrescriptionChoiceGroup {
  label: string;
  options: PrescriptionChoice[];
}

/**
 * Stored values are the short form a pharmacist reads: slot patterns as
 * written, and the usual Latin codes (OD, BD…) the server prints in full.
 */
export const FREQUENCY_GROUPS: PrescriptionChoiceGroup[] = [
  {
    label: "Standard",
    options: ["1-0-1", "1-1-1", "1-0-0", "0-0-1", "1-1-0", "0-1-1", "0-1-0", "1-0-0-1"].map(
      (value) => ({ value, label: value }),
    ),
  },
  {
    label: "Four doses",
    options: [
      "1-1-1-1",
      "1-1-1-0",
      "1-1-1-1/2",
      "1-1-1-1/4",
      "1-1-1-3/4",
      "1-1-1-1/3",
      "1-1-1-2/3",
      "1-1-1-2",
    ].map((value) => ({ value, label: value })),
  },
  {
    label: "Half & double doses",
    options: [
      "1/2-0-1/2",
      "1/2-1/2-1/2",
      "1/2-0-0",
      "0-0-1/2",
      "2-0-2",
      "1-0-2",
      "2-2-2",
    ].map((value) => ({ value, label: value })),
  },
  {
    label: "Per day",
    options: [
      { value: "OD", label: "Once daily (OD)" },
      { value: "BD", label: "Twice daily (BD/BID)" },
      { value: "TDS", label: "Thrice daily (TDS/TID)" },
      { value: "QID", label: "Four times daily (QID)" },
    ],
  },
  {
    label: "Conditional & periodic",
    options: [
      { value: "SOS", label: "SOS (As needed)" },
      { value: "Q4H", label: "Every 4 hours" },
      { value: "Q6H", label: "Every 6 hours" },
      { value: "Q8H", label: "Every 8 hours" },
      { value: "Alternate day", label: "Alternate day" },
      { value: "Twice a week", label: "Twice a week" },
      { value: "Once a week", label: "Once a week" },
      { value: "HS", label: "At bedtime (HS)" },
      { value: "STAT", label: "Stat (Immediately)" },
    ],
  },
];

export const TIMING_OPTIONS = [
  "After Meal",
  "Before Meal",
  "Empty Stomach",
  "With Food",
  "At Bedtime",
] as const;

export const DURATION_UNITS = ["Days", "Weeks", "Months"] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

/** 5 + Days → "5 Days"; 1 + Weeks → "1 Week"; no amount → "". */
export function formatDuration(amount: string, unit: DurationUnit): string {
  const trimmed = amount.trim();
  if (!trimmed) return "";
  const singular = Number(trimmed) === 1 ? unit.replace(/s$/, "") : unit;
  return `${trimmed} ${singular}`;
}

/**
 * The badge beside the brand name: "Tablet" → "tablet". Free text from older
 * lines is shown as it is, lower-cased and kept short.
 */
export function medicineFormBadge(type: string | null | undefined): string {
  const text = (type ?? "").trim().toLowerCase();
  return text.length > 12 ? `${text.slice(0, 12)}…` : text;
}

/** A dose unit, singular and plural: "1 tablet", "10 tablets". */
interface DoseUnit {
  one: string;
  many: string;
}

const UNIT: Record<string, DoseUnit> = {
  tablet: { one: "tablet", many: "tablets" },
  capsule: { one: "capsule", many: "capsules" },
  ml: { one: "ml", many: "ml" },
  drop: { one: "drop", many: "drops" },
  puff: { one: "puff", many: "puffs" },
  sachet: { one: "sachet", many: "sachets" },
  application: { one: "application", many: "applications" },
  injection: { one: "injection", many: "injections" },
  unit: { one: "unit", many: "units" },
  dose: { one: "dose", many: "doses" },
};

/**
 * The unit a medicine's form is dosed in, matched on the form's words so
 * "Tablet", "Tab", "Chewable tablet" and "Syrup 100ml" all land somewhere.
 */
const FORM_UNITS: Array<[RegExp, keyof typeof UNIT]> = [
  [/\b(tab|tablet)s?\b/i, "tablet"],
  [/\b(cap|capsule|softgel)s?\b/i, "capsule"],
  [/\b(syrup|syp|suspension|susp|solution|liquid|elixir|oral\s*drops?)\b/i, "ml"],
  [/\b(drop|drops|eye|ear|nasal)\b/i, "drop"],
  [/\b(inhaler|rotacap|spray|puff)s?\b/i, "puff"],
  [/\b(sachet|powder|granule)s?\b/i, "sachet"],
  [/\b(cream|gel|ointment|oint|lotion|shampoo|soap|face\s*wash|serum|paste)\b/i, "application"],
  [/\b(inj|injection|vial|ampoule)s?\b/i, "injection"],
  [/\binsulin\b/i, "unit"],
];

/** "10", "1/2", "0.5", "1.5 " — the start of a dose with no unit yet. */
const DOSE_AMOUNT = /^\s*(\d+(?:\.\d+)?(?:\/\d+)?)\s*$/;

/**
 * What to offer under the dose box once a number is typed: the unit the
 * medicine's form is taken in first, then the other common ones. "10" for a
 * tablet gives "10 tablets", "10 capsules", "10 ml", "10 doses".
 */
export function doseSuggestions(
  value: string,
  form: string | null | undefined,
  limit = 5,
): string[] {
  const match = value.match(DOSE_AMOUNT);
  if (!match) return [];
  const amount = match[1];
  const single = amount === "1" || amount.includes("/") || Number(amount) < 1;

  const primary = FORM_UNITS.find(([pattern]) => pattern.test(form ?? ""))?.[1];
  const order: Array<keyof typeof UNIT> = [
    ...(primary ? [primary] : []),
    "tablet",
    "capsule",
    "ml",
    "dose",
  ];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const key of order) {
    if (seen.has(key)) continue;
    seen.add(key);
    const unit = UNIT[key];
    result.push(`${amount} ${single ? unit.one : unit.many}`);
    if (result.length >= limit) break;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Every cell is typed into and picked from. What each one offers:
// ---------------------------------------------------------------------------

/** A suggestion: what is stored, and what the list shows. */
export interface SuggestOption {
  value: string;
  label: string;
}

const asOptions = (values: readonly string[]): SuggestOption[] =>
  values.map((value) => ({ value, label: value }));

/** Options whose value or label contains the text; all of them when it is blank. */
export function filterSuggestOptions(
  options: readonly SuggestOption[],
  query: string,
): SuggestOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...options];
  const starts: SuggestOption[] = [];
  const contains: SuggestOption[] = [];
  for (const option of options) {
    const value = option.value.toLowerCase();
    const label = option.label.toLowerCase();
    if (value.startsWith(needle) || label.startsWith(needle)) starts.push(option);
    else if (value.includes(needle) || label.includes(needle)) contains.push(option);
  }
  return [...starts, ...contains];
}

export const FREQUENCY_OPTIONS: SuggestOption[] = FREQUENCY_GROUPS.flatMap(
  (group) => group.options,
);

export function frequencySuggestions(query: string): SuggestOption[] {
  return filterSuggestOptions(FREQUENCY_OPTIONS, query);
}

export function timingSuggestions(query: string): SuggestOption[] {
  return filterSuggestOptions(asOptions(TIMING_OPTIONS), query);
}

const DURATION_PRESETS = [
  "1 Day",
  "3 Days",
  "5 Days",
  "7 Days",
  "10 Days",
  "15 Days",
  "1 Month",
  "2 Months",
  "3 Months",
  "Till review",
  "Continue",
];

/** "5" → 5 Days / 5 Weeks / 5 Months; blank → the usual courses. */
export function durationSuggestions(query: string): SuggestOption[] {
  const amount = query.trim().match(/^(\d+)$/)?.[1];
  if (amount) {
    return asOptions(DURATION_UNITS.map((unit) => formatDuration(amount, unit)));
  }
  return filterSuggestOptions(asOptions(DURATION_PRESETS), query);
}

const START_PRESETS = ["Day 1", "Day 2", "Day 3", "Day 5", "Day 7", "After 1 week"];

/** "3" → Day 3 / After 3 days; blank → the usual delays. */
export function startFromSuggestions(query: string): SuggestOption[] {
  const amount = query.trim().match(/^(\d+)$/)?.[1];
  if (amount) {
    return asOptions([
      `Day ${amount}`,
      `After ${amount} ${amount === "1" ? "day" : "days"}`,
    ]);
  }
  return filterSuggestOptions(asOptions(START_PRESETS), query);
}

const INSTRUCTION_PRESETS = [
  "Take with warm water",
  "Take with milk",
  "Do not crush or chew",
  "Dissolve in water",
  "Shake well before use",
  "Apply a thin layer",
  "Apply on affected area only",
  "Avoid sun exposure",
  "Use sunscreen during the day",
  "Wash off after 20 minutes",
  "Avoid alcohol",
  "Complete the full course",
  "Stop if irritation occurs",
];

export function instructionSuggestions(query: string): SuggestOption[] {
  return filterSuggestOptions(asOptions(INSTRUCTION_PRESETS), query);
}
