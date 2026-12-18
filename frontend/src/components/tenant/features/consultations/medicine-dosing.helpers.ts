/**
 * Dosing suggestions for a medicine just added to the consultation table.
 *
 * Two sources fill the same shape: the form's usual regimen, known here and
 * shown at once, and the AI's suggestion for the actual medicine and patient,
 * which arrives a moment later and refines it. Either only ever fills what the
 * doctor has left alone - a value they typed or picked is never replaced.
 */

export type DosingField =
  "dosage" | "frequency" | "timing" | "duration" | "instructions";

export const DOSING_FIELDS: readonly DosingField[] = [
  "dosage",
  "frequency",
  "timing",
  "duration",
  "instructions",
];

export interface DosingSuggestion {
  dosage: string;
  frequency: string;
  timing: string;
  duration: string;
  instructions: string;
  alternatives: {
    dosage: string[];
    frequency: string[];
    timing: string[];
    duration: string[];
  };
}

/** What a row was filled with, per field, so a later fill knows what is untouched. */
export type DosingFill = Partial<Record<DosingField, string>>;

type FormRegimen = Omit<DosingSuggestion, "alternatives"> & {
  alternatives?: Partial<DosingSuggestion["alternatives"]>;
};

/**
 * Forms in the order they are tried: the specific before the general, so
 * "Ketoconazole Shampoo" is a shampoo and "Minoxidil topical solution" is
 * applied, not swallowed. Injections and insulin are left to the doctor and
 * the AI: a guessed default there is worse than an empty cell.
 */
const PLAIN_SOLUTION: FormRegimen = {
  dosage: "5 ml",
  frequency: "TDS",
  timing: "After Meal",
  duration: "5 Days",
  instructions: "",
  alternatives: { frequency: ["BD"], duration: ["7 Days"] },
};

const FORM_REGIMENS: Array<[RegExp, FormRegimen]> = [
  [
    /\bshampoo\b/i,
    {
      dosage: "1 application",
      frequency: "Twice a week",
      timing: "",
      duration: "4 Weeks",
      instructions: "Leave on scalp for 5 minutes, then rinse",
      alternatives: {
        frequency: ["Alternate day", "Once a week"],
        duration: ["2 Weeks", "2 Months"],
      },
    },
  ],
  [
    /\b(soap|face\s*wash|cleanser|body\s*wash)\b/i,
    {
      dosage: "1 application",
      frequency: "BD",
      timing: "",
      duration: "1 Month",
      instructions: "Lather on wet skin, then rinse",
      alternatives: { frequency: ["OD"], duration: ["2 Weeks"] },
    },
  ],
  [
    /\b(sunscreen|spf)\b/i,
    {
      dosage: "1 application",
      frequency: "Q4H",
      timing: "",
      duration: "3 Months",
      instructions: "Apply 20 minutes before going out",
      alternatives: { frequency: ["OD", "BD"] },
    },
  ],
  // Before the topicals: a nasal spray is sprayed but not on the skin.
  [
    /\bnasal\s*spray\b/i,
    {
      dosage: "2 puffs",
      frequency: "BD",
      timing: "",
      duration: "1 Week",
      instructions: "Each nostril",
      alternatives: { dosage: ["1 puff"], frequency: ["OD"] },
    },
  ],
  [
    /\b(cream|gel|ointment|oint|lotion|serum|foam|spray|paste|liniment|topical|scalp|dusting\s*powder)\b|minoxidil/i,
    {
      dosage: "Thin layer",
      frequency: "BD",
      timing: "",
      duration: "2 Weeks",
      instructions: "Apply on affected area only",
      alternatives: {
        dosage: ["1 application", "Pea-sized amount"],
        frequency: ["OD", "HS", "TDS"],
        duration: ["1 Week", "1 Month"],
      },
    },
  ],
  [
    /\b(inhaler|rotacap|respule|mdi)s?\b/i,
    {
      dosage: "2 puffs",
      frequency: "BD",
      timing: "",
      duration: "1 Month",
      instructions: "Rinse mouth after use",
      alternatives: {
        dosage: ["1 puff"],
        frequency: ["SOS", "TDS"],
        duration: ["2 Weeks", "3 Months"],
      },
    },
  ],
  [
    /\b(syrup|syp|suspension|susp|elixir|liquid|oral\s*solution|oral\s*drops?)\b/i,
    {
      dosage: "5 ml",
      frequency: "TDS",
      timing: "After Meal",
      duration: "5 Days",
      instructions: "Shake well before use",
      alternatives: {
        dosage: ["2.5 ml", "10 ml"],
        frequency: ["BD", "OD"],
        duration: ["3 Days", "7 Days"],
      },
    },
  ],
  [
    /\b(eye|ear|nasal)\b|\bdrops?\b/i,
    {
      dosage: "1 drop",
      frequency: "QID",
      timing: "",
      duration: "5 Days",
      instructions: "",
      alternatives: {
        dosage: ["2 drops"],
        frequency: ["TDS", "BD"],
        duration: ["7 Days"],
      },
    },
  ],
  [
    /\b(sachet|granules?|powder)s?\b/i,
    {
      dosage: "1 sachet",
      frequency: "OD",
      timing: "After Meal",
      duration: "5 Days",
      instructions: "Dissolve in a glass of water",
      alternatives: { frequency: ["BD"], duration: ["3 Days", "7 Days"] },
    },
  ],
  [
    /\b(cap|capsule|softgel)s?\b/i,
    {
      dosage: "1 capsule",
      frequency: "1-0-1",
      timing: "After Meal",
      duration: "5 Days",
      instructions: "",
      alternatives: {
        frequency: ["1-0-0", "1-1-1"],
        timing: ["Before Meal", "Empty Stomach"],
        duration: ["3 Days", "7 Days"],
      },
    },
  ],
  [
    /\b(tab|tablet)s?\b/i,
    {
      dosage: "1 tablet",
      frequency: "1-0-1",
      timing: "After Meal",
      duration: "5 Days",
      instructions: "",
      alternatives: {
        dosage: ["1/2 tablet", "2 tablets"],
        frequency: ["1-0-0", "1-1-1", "0-0-1"],
        timing: ["Before Meal", "Empty Stomach"],
        duration: ["3 Days", "7 Days"],
      },
    },
  ],
  // A plain "solution" is as often applied as drunk, so it comes last and as
  // a liquid; the name or the AI corrects it for a topical one.
  [/\bsolution\b/i, PLAIN_SOLUTION],
];

const UNGUESSED = /\b(inj|injection|vial|ampoule|insulin|iv|im)\b/i;

/** Pharmacy items that are not taken at all, so have no dosing to suggest. */
const NOT_DOSED = /\b(device|consumable|surgical|bandage|dressing)s?\b/i;

export function isUndosedForm(form: string | null | undefined): boolean {
  return NOT_DOSED.test(form ?? "");
}

/**
 * The usual regimen for the form a medicine comes in. Descriptions are read
 * in order and the first that names a form decides, so the pharmacy's stocked
 * form ("Lotion") wins over whatever the brand name suggests; null when none
 * names a form, or the form is one not to guess at.
 */
export function formDosingDefaults(
  ...descriptions: Array<string | null | undefined>
): DosingSuggestion | null {
  let regimen: FormRegimen | undefined;
  for (const text of descriptions) {
    if (!text?.trim()) continue;
    if (UNGUESSED.test(text) || isUndosedForm(text)) return null;
    const found = FORM_REGIMENS.find(([pattern]) => pattern.test(text))?.[1];
    // A later description is read only after a plain "Solution", which may be
    // drunk or applied (Minoxidil). Any other stated form decides on its own,
    // even one with no usual regimen here (a "Patch" is not a tablet because
    // its brand name says so).
    if (found && found !== PLAIN_SOLUTION) return withAllAlternatives(found);
    if (found) regimen = found;
    else if (!regimen) break;
  }
  return regimen ? withAllAlternatives(regimen) : null;
}

function withAllAlternatives(regimen: FormRegimen): DosingSuggestion {
  return {
    ...regimen,
    alternatives: {
      dosage: regimen.alternatives?.dosage ?? [],
      frequency: regimen.alternatives?.frequency ?? [],
      timing: regimen.alternatives?.timing ?? [],
      duration: regimen.alternatives?.duration ?? [],
    },
  };
}

/**
 * Fills a row from a suggestion where the doctor has not written anything:
 * a field is filled when it is empty or still holds what the last fill put
 * there. Returns the row's new values and what this fill wrote.
 */
export function applyDosingSuggestion<
  T extends Record<DosingField, string | undefined>,
>(
  row: T,
  suggestion: DosingSuggestion,
  previousFill: DosingFill = {},
): { row: T; fill: DosingFill } {
  const next = { ...row };
  const fill: DosingFill = {};
  for (const field of DOSING_FIELDS) {
    const current = (row[field] ?? "").trim();
    const untouched = !current || current === previousFill[field];
    const value = suggestion[field].trim();
    if (untouched && value) {
      next[field] = value as T[DosingField];
      fill[field] = value;
    } else if (untouched && current && field === "timing") {
      // An empty timing is an answer ("meals do not matter", as for a lotion),
      // so it clears the meal timing an earlier, coarser fill guessed.
      next[field] = "" as T[DosingField];
    } else if (untouched && current) {
      // The earlier fill stays and is still ours to replace later.
      fill[field] = current;
    }
  }
  return { row: next, fill };
}

/** One AI answer serves every add of the same medicine in the visit. */
export function dosingCacheKey(input: {
  medicine: string;
  form?: string | null;
  genericName?: string | null;
  strength?: string | null;
}): string {
  return [input.medicine, input.form, input.genericName, input.strength]
    .map((part) => (part ?? "").trim().toLowerCase())
    .join("|");
}
