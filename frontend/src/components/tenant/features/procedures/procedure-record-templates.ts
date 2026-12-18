/**
 * The ◆ section of the procedure record: what is unique to each procedure
 * category, and nothing else. Area, session number, anaesthesia, pain score,
 * consumable batch/expiry and the common immediate response are recorded once
 * in the numbered sections and must not be asked for again here.
 *
 * Every answer is stored as a string under `procedureDetails.categorySpecific`
 * so older records, the "last session" strip and "Repeat this session" keep
 * reading one flat map. A multi-select is the chosen options joined by ", ";
 * no option label contains that separator.
 */

export type TemplateFieldKind =
  /** Free text, optionally with a unit/example placeholder. */
  | "text"
  | "number"
  /** Chips, one answer. */
  | "single"
  /** Chips, any number of answers. */
  | "multi"
  /** Segmented buttons, one answer (Yes / No / Not required and similar). */
  | "segment";

export interface TemplateField {
  key: string;
  label: string;
  kind: TemplateFieldKind;
  options?: string[];
  placeholder?: string;
}

export interface TemplateGroup {
  title: string;
  fields: TemplateField[];
  /** Shown under the group — e.g. where a deliberately omitted field lives. */
  note?: string;
}

export interface ProcedureTemplate {
  id: string;
  groups: TemplateGroup[];
}

const YES_NO = ["Yes", "No"];
const YES_NO_NA = ["Yes", "No", "Not required"];

export const MULTI_SEPARATOR = ", ";

export function splitMulti(value: string | undefined): string[] {
  return value ? value.split(MULTI_SEPARATOR).filter(Boolean) : [];
}

export function toggleMulti(value: string | undefined, option: string): string {
  const current = splitMulti(value);
  const next = current.includes(option)
    ? current.filter((item) => item !== option)
    : [...current, option];
  return next.join(MULTI_SEPARATOR);
}

const PEEL: ProcedureTemplate = {
  id: "A",
  groups: [
    {
      title: "Peel details",
      fields: [
        {
          key: "peelType",
          label: "Peel type",
          kind: "single",
          options: [
            "Salicylic",
            "Glycolic",
            "Lactic",
            "Mandelic",
            "TCA",
            "Combination peel",
            "Anti-pigmentation peel",
            "Acne peel",
            "Other",
          ],
        },
        {
          key: "strength",
          label: "Strength / concentration",
          kind: "text",
          placeholder: "e.g. 20%",
        },
        { key: "coats", label: "Number of coats", kind: "number" },
        {
          key: "contactTime",
          label: "Contact time",
          kind: "text",
          placeholder: "e.g. 3 min",
        },
        {
          key: "neutralization",
          label: "Neutralization done",
          kind: "segment",
          options: YES_NO_NA,
        },
      ],
    },
    {
      title: "Peel end point",
      fields: [
        {
          key: "peelEndPoint",
          label: "Peel end point",
          kind: "multi",
          options: [
            "Level 1 frost",
            "Level 2 frost",
            "Erythema only",
            "Tingling",
            "Other",
          ],
        },
      ],
    },
  ],
};

const LHR: ProcedureTemplate = {
  id: "B",
  groups: [
    {
      title: "Prep",
      fields: [
        {
          key: "hairType",
          label: "Hair type",
          kind: "single",
          options: ["Fine", "Medium", "Thick"],
        },
        {
          key: "shavingDone",
          label: "Shaving done",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "eyeProtection",
          label: "Eye protection used",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "coolingUsed",
          label: "Cooling used",
          kind: "segment",
          options: YES_NO,
        },
      ],
    },
    {
      title: "Machine parameters",
      fields: [
        { key: "device", label: "Device", kind: "text" },
        {
          key: "wavelength",
          label: "Wavelength",
          kind: "text",
          placeholder: "nm",
        },
        {
          key: "fluence",
          label: "Fluence",
          kind: "text",
          placeholder: "J/cm²",
        },
        {
          key: "pulseDuration",
          label: "Pulse duration",
          kind: "text",
          placeholder: "ms",
        },
        {
          key: "frequency",
          label: "Frequency",
          kind: "text",
          placeholder: "Hz",
        },
        { key: "mode", label: "Mode", kind: "text" },
        { key: "shots", label: "Number of shots", kind: "number" },
        {
          key: "technique",
          label: "Technique",
          kind: "segment",
          options: ["Stamping", "Running", "Combination"],
        },
      ],
    },
    {
      title: "LHR end point",
      fields: [
        {
          key: "perifollicularEdema",
          label: "Perifollicular edema",
          kind: "segment",
          options: YES_NO,
        },
      ],
    },
  ],
};

const MNRF: ProcedureTemplate = {
  id: "C",
  groups: [
    {
      title: "Indication",
      fields: [
        {
          key: "indication",
          label: "Indication",
          kind: "multi",
          options: [
            "Acne scars",
            "Open pores",
            "Skin tightening",
            "Stretch marks",
            "Hair / scalp",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Treatment",
      fields: [
        {
          key: "numbingDuration",
          label: "Numbing duration",
          kind: "text",
          placeholder: "e.g. 45 min",
        },
        {
          key: "needleDepth",
          label: "Needle depth",
          kind: "text",
          placeholder: "mm",
        },
        { key: "energyLevel", label: "Energy level", kind: "text" },
        { key: "passes", label: "Number of passes", kind: "number" },
        {
          key: "addOn",
          label: "Add-on used",
          kind: "multi",
          options: ["PRP / GFC", "Exosomes", "PDRN", "Skin booster", "Other"],
        },
      ],
    },
  ],
};

const PIGMENT_LASER: ProcedureTemplate = {
  id: "D",
  groups: [
    {
      title: "Indication",
      fields: [
        {
          key: "indication",
          label: "Indication",
          kind: "multi",
          options: [
            "Melasma",
            "Freckles",
            "Lentigines",
            "Tattoo",
            "Carbon peel",
            "Pigmentation",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Parameters",
      fields: [
        {
          key: "eyeProtection",
          label: "Eye protection used",
          kind: "segment",
          options: YES_NO,
        },
        { key: "laserType", label: "Laser / light type", kind: "text" },
        {
          key: "wavelength",
          label: "Wavelength / filter",
          kind: "text",
          placeholder: "nm",
        },
        {
          key: "spotSize",
          label: "Spot size",
          kind: "text",
          placeholder: "mm",
        },
        {
          key: "fluence",
          label: "Fluence",
          kind: "text",
          placeholder: "J/cm²",
        },
        {
          key: "frequency",
          label: "Frequency",
          kind: "text",
          placeholder: "Hz",
        },
        { key: "shots", label: "Number of shots", kind: "number" },
        { key: "passes", label: "Number of passes", kind: "number" },
      ],
    },
    {
      title: "Laser end point",
      fields: [
        {
          key: "laserEndPoint",
          label: "Laser end point",
          kind: "multi",
          options: [
            "Whitening",
            "Darkening of pigment",
            "Tattoo frosting",
            "Other",
          ],
        },
      ],
    },
  ],
};

const SKIN_BOOSTER: ProcedureTemplate = {
  id: "E",
  groups: [
    {
      title: "Indication",
      fields: [
        {
          key: "indication",
          label: "Indication",
          kind: "multi",
          options: [
            "Hydration",
            "Glow",
            "Fine lines",
            "Acne scars",
            "Pigmentation support",
            "Under-eye",
            "Hair / scalp",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Product & technique",
      fields: [
        { key: "productUsed", label: "Product used", kind: "text" },
        {
          key: "quantityUsed",
          label: "Quantity used",
          kind: "text",
          placeholder: "e.g. 2.5 ml",
        },
        {
          key: "needleSize",
          label: "Needle / cannula size",
          kind: "text",
          placeholder: "e.g. 30G",
        },
        {
          key: "injectionTechnique",
          label: "Injection technique",
          kind: "segment",
          options: [
            "Micro-papules",
            "Linear threading",
            "BAP points",
            "Meso gun",
            "Manual",
          ],
        },
      ],
    },
    {
      title: "Product handling",
      note: "Batch no. & expiry are recorded in section 7 (consumables) — not repeated here.",
      fields: [
        {
          key: "vialOpenedInFront",
          label: "Vial opened in front of patient",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "remainingProduct",
          label: "Remaining product",
          kind: "segment",
          options: ["Used", "Discarded", "Stored as per policy"],
        },
      ],
    },
    {
      title: "Injectable end point",
      fields: [
        {
          key: "papulesVisible",
          label: "Papules / blebs visible",
          kind: "segment",
          options: YES_NO,
        },
      ],
    },
  ],
};

const PRP: ProcedureTemplate = {
  id: "F",
  groups: [
    {
      title: "Indication",
      fields: [
        {
          key: "indication",
          label: "Indication",
          kind: "multi",
          options: [
            "Androgenetic alopecia",
            "Telogen effluvium",
            "Hair thinning",
            "Post-hair transplant support",
            "Other",
          ],
        },
        {
          key: "scalpZone",
          label: "Scalp zone",
          kind: "multi",
          options: ["Frontal", "Mid-scalp", "Crown", "Diffuse"],
        },
      ],
    },
    {
      title: "Preparation & delivery",
      fields: [
        {
          key: "bloodDrawn",
          label: "Blood drawn",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "bloodQuantity",
          label: "Quantity of blood",
          kind: "text",
          placeholder: "e.g. 20 ml",
        },
        { key: "kitUsed", label: "Kit used", kind: "text" },
        {
          key: "finalQuantity",
          label: "Final product quantity",
          kind: "text",
          placeholder: "e.g. 5 ml",
        },
        {
          key: "injectionTechnique",
          label: "Injection technique",
          kind: "text",
        },
      ],
    },
  ],
};

const RF_CAUTERY: ProcedureTemplate = {
  id: "G",
  groups: [
    {
      title: "Lesion type",
      fields: [
        {
          key: "lesionType",
          label: "Lesion type",
          kind: "single",
          options: [
            "Wart",
            "Skin tag",
            "DPN",
            "Seborrheic keratosis",
            "Mole",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Lesion details",
      fields: [
        { key: "lesions", label: "Number of lesions", kind: "number" },
        { key: "site", label: "Site", kind: "text" },
        {
          key: "size",
          label: "Size",
          kind: "text",
          placeholder: "e.g. 2–4 mm",
        },
        { key: "rfSettings", label: "RF settings", kind: "text" },
        {
          key: "dressingDone",
          label: "Dressing done",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "histopathology",
          label: "Specimen sent for histopathology",
          kind: "segment",
          options: YES_NO_NA,
        },
      ],
    },
  ],
};

const INTRALESIONAL: ProcedureTemplate = {
  id: "H",
  groups: [
    {
      title: "Indication",
      fields: [
        {
          key: "indication",
          label: "Indication",
          kind: "single",
          options: [
            "Alopecia areata",
            "Keloid",
            "Hypertrophic scar",
            "Acne cyst",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Injection details",
      fields: [
        { key: "site", label: "Site", kind: "text" },
        { key: "medicineUsed", label: "Medicine used", kind: "text" },
        {
          key: "concentration",
          label: "Concentration",
          kind: "text",
          placeholder: "e.g. 5 mg/ml",
        },
        {
          key: "quantityInjected",
          label: "Quantity injected",
          kind: "text",
          placeholder: "ml",
        },
        {
          key: "needleSize",
          label: "Needle size",
          kind: "text",
          placeholder: "e.g. 30G",
        },
        { key: "points", label: "Number of points", kind: "number" },
      ],
    },
  ],
};

const MEDIFACIAL: ProcedureTemplate = {
  id: "I",
  groups: [
    {
      title: "Type",
      fields: [
        {
          key: "facialType",
          label: "Type",
          kind: "single",
          options: [
            "Acne cleanup",
            "HydraFacial",
            "Oxy facial",
            "Brightening facial",
            "Anti-ageing facial",
            "Sensitive skin facial",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Skin condition",
      fields: [
        {
          key: "skinCondition",
          label: "Skin condition",
          kind: "multi",
          options: [
            "Oily",
            "Dry",
            "Sensitive",
            "Acne-prone",
            "Pigmented",
            "Dehydrated",
          ],
        },
      ],
    },
    {
      title: "Steps done",
      fields: [
        {
          key: "steps",
          label: "Steps done",
          kind: "multi",
          options: [
            "Cleansing",
            "Exfoliation",
            "Extraction",
            "Peel",
            "Serum infusion",
            "LED",
            "Mask",
            "Sunscreen",
          ],
        },
      ],
    },
    {
      title: "Facial end point",
      fields: [
        {
          key: "extractionMarks",
          label: "Extraction marks",
          kind: "segment",
          options: YES_NO,
        },
      ],
    },
  ],
};

const NAIL: ProcedureTemplate = {
  id: "J",
  groups: [
    {
      title: "Procedure type",
      fields: [
        {
          key: "nailProcedureType",
          label: "Procedure type",
          kind: "single",
          options: [
            "Partial nail avulsion",
            "Total nail avulsion",
            "Chemical matricectomy",
            "Nail biopsy",
            "Paronychia drainage",
            "Wart / lesion excision",
            "Other",
          ],
        },
      ],
    },
    {
      title: "Details",
      fields: [
        {
          key: "digits",
          label: "Digit(s) treated",
          kind: "text",
          placeholder: "e.g. R great toe, lateral fold",
        },
        {
          key: "blockUsed",
          label: "Block used",
          kind: "segment",
          options: ["Digital block", "Topical only", "None"],
        },
        {
          key: "matricectomyAgent",
          label: "Matricectomy agent",
          kind: "text",
          placeholder: "e.g. Phenol 88%",
        },
        {
          key: "tourniquet",
          label: "Tourniquet used and removed",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "dressingDone",
          label: "Dressing done",
          kind: "segment",
          options: YES_NO,
        },
        {
          key: "histopathology",
          label: "Specimen sent for histopathology / culture",
          kind: "segment",
          options: YES_NO_NA,
        },
      ],
    },
  ],
};

/** Category → template. "Other" has none: the common sections cover it. */
export const PROCEDURE_TEMPLATES: Record<string, ProcedureTemplate> = {
  "MediFacial / Cleanup": MEDIFACIAL,
  "Chemical Peel": PEEL,
  "Laser Hair Reduction": LHR,
  "Q-Switched / Pico Laser": PIGMENT_LASER,
  // IPL shares the pigmentation-laser template; split when IPL needs its own fields.
  IPL: PIGMENT_LASER,
  "MNRF / Microneedling": MNRF,
  "Skin Booster / Mesotherapy": SKIN_BOOSTER,
  "PRP / GFC / Hair Treatment": PRP,
  "RF Cautery / Wart / Skin Tag Removal": RF_CAUTERY,
  "Intralesional Injection": INTRALESIONAL,
  "Nail Procedure": NAIL,
};

export const CATEGORY_NOTES: Record<string, string> = {
  IPL: "IPL shares the pigmentation-laser template. It will be split if IPL needs fields of its own.",
};

/**
 * Injectables always go to the doctor: "review not required" is not offered.
 * Kept in step with the API's own list, which enforces the same rule.
 */
export const INJECTABLE_CATEGORIES = [
  "Skin Booster / Mesotherapy",
  "PRP / GFC / Hair Treatment",
  "Intralesional Injection",
];

export const COMPLICATION_ITEM = "Any complication";

/** Why the doctor may not mark review "not required", or null when they may. */
export function doctorReviewMandatoryReason(
  category: string,
  response: Record<string, boolean>,
): string | null {
  if (response[COMPLICATION_ITEM] === true) {
    return "A complication is recorded — doctor review is mandatory.";
  }
  if (INJECTABLE_CATEGORIES.includes(category)) {
    return "Injectable procedure — doctor review is required.";
  }
  return null;
}

/**
 * Note chips renamed to the wording on the record sheet. Records saved under
 * the old labels are read back under the new ones so the chip still shows on.
 */
export const LEGACY_FLAG_LABELS: Record<string, string> = {
  "Patient counselled": "Patient counselled about expected response",
  "Patient tolerated well": "Patient tolerated procedure well",
  "Sunscreen & moisturizer advised": "Sunscreen and moisturizer advised",
};

export function normaliseFlagLabels(labels: string[]): string[] {
  return [
    ...new Set(labels.map((label) => LEGACY_FLAG_LABELS[label] ?? label)),
  ];
}
