import type { ProcedureRecord } from "@/services/procedure-record.service";

/**
 * The aesthetic consultation that precedes a sitting — the constants it is
 * asked with and the small amount of reasoning done on the answers.
 *
 * Kept out of the component so the screening rule ("any Yes is a caution that
 * must reach the plan") is testable on its own. It is the one piece of this
 * screen a mistake in is clinically material rather than cosmetic.
 */

/** Where on the face or body the patient raised a concern. */
export const CONCERN_ZONES = [
  "Forehead",
  "Glabella",
  "Under-eye",
  "Cheeks / Midface",
  "Nose",
  "Perioral",
  "Jawline",
  "Neck",
  "Hands",
  "Body — other",
] as const;

/** Fitzpatrick skin phototype. Mirrors FITZPATRICK_TYPES on the entity. */
export const FITZPATRICK_TYPES = ["I", "II", "III", "IV", "V", "VI"] as const;

/** Glogau photoageing group. Mirrors GLOGAU_TYPES on the entity. */
export const GLOGAU_TYPES = ["I", "II", "III", "IV"] as const;

export const FITZPATRICK_HINTS: Record<string, string> = {
  I: "Always burns, never tans",
  II: "Usually burns, tans minimally",
  III: "Sometimes burns, tans uniformly",
  IV: "Rarely burns, tans easily",
  V: "Very rarely burns, tans very easily",
  VI: "Never burns, deeply pigmented",
};

export const GLOGAU_HINTS: Record<string, string> = {
  I: "No wrinkles — early photoageing",
  II: "Wrinkles in motion — early to moderate",
  III: "Wrinkles at rest — advanced",
  IV: "Only wrinkles — severe",
};

/**
 * Medical screening. Every one of these changes what may safely be planned, so
 * a Yes is carried forward as a caution rather than only noted here.
 *
 * The `caution` is the sentence that reaches the plan — written for whoever
 * reads the estimate later, who will not have this screen in front of them.
 */
export interface ScreeningQuestion {
  question: string;
  caution: string;
}

export const SCREENING_QUESTIONS: ScreeningQuestion[] = [
  {
    question: "Pregnancy / lactation / planning pregnancy",
    caution:
      "Pregnant, lactating or planning pregnancy — defer elective injectables and systemic-risk procedures",
  },
  {
    question: "Isotretinoin in last 6 months",
    caution:
      "Isotretinoin within 6 months — defer resurfacing, dermabrasion and ablative lasers",
  },
  {
    question: "Anticoagulants / bleeding tendency",
    caution:
      "On anticoagulants or bleeding tendency — bruising and haematoma risk raised for injectables and needling",
  },
  {
    question: "Keloid or hypertrophic scarring tendency",
    caution:
      "Keloid / hypertrophic scarring tendency — caution with any procedure breaching the dermis",
  },
  {
    question: "Herpes labialis history (resurfacing / needling)",
    caution:
      "Herpes labialis history — antiviral prophylaxis before perioral resurfacing or needling",
  },
  {
    question: "Autoimmune / connective tissue disease",
    caution:
      "Autoimmune / connective tissue disease — healing impaired; confirm fitness before dermal procedures",
  },
  {
    question: "Unrealistic expectations flag",
    caution:
      "Expectations flagged at consultation — re-counsel and document before committing to a package",
  },
];

/**
 * The questions answered Yes, as the cautions they raise.
 *
 * An absent key is unanswered, not a No — a screening nobody has taken must not
 * read as a screening that came back clear.
 */
export function positiveScreeningCautions(
  flags: Record<string, boolean> | null | undefined,
): string[] {
  if (!flags) {
    return [];
  }
  return SCREENING_QUESTIONS.filter((item) => flags[item.question] === true).map(
    (item) => item.caution,
  );
}

/** How many of the questions have an answer either way. */
export function screeningAnsweredCount(
  flags: Record<string, boolean> | null | undefined,
): number {
  if (!flags) {
    return 0;
  }
  return SCREENING_QUESTIONS.filter(
    (item) => typeof flags[item.question] === "boolean",
  ).length;
}

/** True once every question has been put to the patient. */
export function isScreeningComplete(
  flags: Record<string, boolean> | null | undefined,
): boolean {
  return screeningAnsweredCount(flags) === SCREENING_QUESTIONS.length;
}

// ── Previous sessions ──

export type SessionBadge = "ongoing" | "completed" | "draft";

export interface PreviousSession {
  id: string;
  date: string;
  /** Where the sitting was performed, when the record says. */
  branchName?: string | null;
  title: string;
  detail: string;
  badge: SessionBadge;
}

const BADGE_LABELS: Record<SessionBadge, string> = {
  ongoing: "Package ongoing",
  completed: "Completed",
  draft: "Draft — unsigned",
};

export function sessionBadgeLabel(badge: SessionBadge): string {
  return BADGE_LABELS[badge];
}

function detailText(
  details: Record<string, unknown>,
  key: string,
): string | null {
  const value = details[key];
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return String(value);
}

/** The same read, for the places that want a string rather than a maybe. */
function detailString(
  details: Record<string, unknown>,
  key: string,
  fallback = "",
): string {
  return detailText(details, key) ?? fallback;
}

/**
 * A past record as one line the clinician can scan: what was done, on what
 * settings, and whether anything went wrong. The device parameters are pulled
 * out of `categorySpecific` because they are the reason anybody opens an old
 * session — last time's fluence is what this time's is chosen against.
 */
export function toPreviousSession(record: ProcedureRecord): PreviousSession {
  const details = record.procedureDetails as Record<string, unknown>;
  const categorySpecific =
    (details.categorySpecific as Record<string, string> | undefined) ?? {};

  const title = [
    detailText(details, "procedureName") ?? record.procedureCategory,
    detailText(details, "sessionNumber")
      ? `Session ${detailText(details, "sessionNumber")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const parameters = Object.entries(categorySpecific)
    .filter(([, value]) => value !== "" && value !== null)
    .map(([, value]) => String(value));

  const adverse = Object.entries(record.immediateResponse)
    .filter(([key, value]) => key !== "details" && value === true)
    .map(([key]) => key);

  const detail = [
    detailText(details, "productDevice"),
    ...parameters,
    record.areaTreated.length ? record.areaTreated.join(", ") : null,
    adverse.length ? adverse.join(", ") : "No adverse events",
    detailText(details, "followUpDate")
      ? `Next due ${detailText(details, "followUpDate")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    id: record.id,
    date: record.recordDate,
    branchName: record.branchName ?? null,
    title,
    detail,
    // A draft is not a completed sitting and must not read as one; the package
    // badge is reserved for records that name the sitting they belong to.
    badge:
      record.status !== "locked"
        ? "draft"
        : detailText(details, "sessionNumber")
          ? "ongoing"
          : "completed",
  };
}

/** Newest first — a clinician reads the last sitting, not the first. */
export function sortSessionsNewestFirst(
  sessions: PreviousSession[],
): PreviousSession[] {
  return [...sessions].sort((a, b) => b.date.localeCompare(a.date));
}

// ── Carrying a sitting forward ──

/**
 * A package is six near-identical sittings. Retyping forty fields for each one
 * is where documentation quality actually dies: the therapist who has eight of
 * these in a day starts leaving sections blank, and the record stops being
 * worth reading.
 *
 * So the technique carries forward and the events never do. The distinction is
 * the whole safety argument:
 *
 *  - **Technique** is what was planned and set — the device, the parameters,
 *    the areas, the anaesthesia. Carrying it forward proposes today's starting
 *    point, which is exactly how a titration ladder is chosen anyway.
 *  - **Events** are what happened — consent taken, photos taken, how the skin
 *    reacted, the pain score, which batch was opened. Copying any of those
 *    forward writes an assertion nobody made today. A pre-filled "Consent
 *    taken" is a consent that was never taken; a copied "no adverse events" is
 *    a clinical falsification.
 *
 * Consumables and equipment are deliberately not carried either, even though
 * they would usually repeat: both move stock and asset state, and a line nobody
 * looked at would deduct a batch that was never opened.
 */
export interface CarriedTechnique {
  procedureCategory: string;
  procedureName: string;
  diagnosis: string[];
  areaTreated: string[];
  productDevice: string;
  machineSettings: string;
  areaCovered: string;
  duration: string;
  anaesthesia: string;
  categorySpecific: Record<string, string>;
  sessionNumber: string;
}

/**
 * "3 of 6" becomes "4 of 6"; a bare "3" becomes "4". Anything that is not a
 * counted sitting — "top-up", "" — carries nothing forward, because a guessed
 * session number on a package is worse than an empty one somebody fills in.
 */
export function nextSessionNumber(previous: string): string {
  const trimmed = previous.trim();
  if (!trimmed) {
    return "";
  }
  const ofMatch = trimmed.match(/^(\d+)\s*(of|\/)\s*(\d+)$/i);
  if (ofMatch) {
    const next = Number(ofMatch[1]) + 1;
    const total = Number(ofMatch[3]);
    // The last sitting of a package does not have a seventh; leave it blank
    // rather than proposing one that cannot exist.
    return next > total ? "" : `${next} of ${total}`;
  }
  return /^\d+$/.test(trimmed) ? String(Number(trimmed) + 1) : "";
}

export function carryTechniqueForward(record: ProcedureRecord): CarriedTechnique {
  const details = record.procedureDetails as Record<string, unknown>;
  return {
    procedureCategory: record.procedureCategory,
    procedureName: detailString(details, "procedureName", record.procedureCategory),
    diagnosis: [...record.diagnosis],
    areaTreated: [...record.areaTreated],
    productDevice: detailString(details, "productDevice"),
    machineSettings: detailString(details, "machineSettings"),
    areaCovered: detailString(details, "areaCovered"),
    duration: detailString(details, "duration"),
    anaesthesia: detailString(details, "anaesthesia", "None"),
    categorySpecific: {
      ...((details.categorySpecific as Record<string, string> | undefined) ?? {}),
    },
    sessionNumber: nextSessionNumber(detailString(details, "sessionNumber")),
  };
}

/** The parameters last time, for showing beside the ones being set today. */
export interface LastSessionReference {
  id: string;
  date: string;
  procedureName: string;
  device: string;
  parameters: Array<{ key: string; value: string }>;
  /** Named adverse events, or an empty list when the sitting was uneventful. */
  adverseEvents: string[];
  /** False when nothing was answered — which is not the same as uneventful. */
  responseRecorded: boolean;
}

/**
 * The most recent *locked* sitting of the same category.
 *
 * Locked only: a draft is somebody's half-finished typing, and titrating today
 * off an unverified number is how a wrong parameter propagates down a package.
 * Same category only: last week's peel says nothing about today's laser
 * fluence, and an unrelated number shown next to a fluence field will be read
 * as one.
 */
export function findLastSession(
  records: ProcedureRecord[],
  category: string,
  excludeId?: string | null,
): LastSessionReference | null {
  const previous = records
    .filter(
      (record) =>
        record.id !== excludeId &&
        record.status === "locked" &&
        record.procedureCategory === category,
    )
    .sort((a, b) => b.recordDate.localeCompare(a.recordDate))[0];

  if (!previous) {
    return null;
  }

  const details = previous.procedureDetails as Record<string, unknown>;
  const categorySpecific =
    (details.categorySpecific as Record<string, string> | undefined) ?? {};

  const answers = Object.entries(previous.immediateResponse).filter(
    ([key, value]) => key !== "details" && typeof value === "boolean",
  );

  return {
    id: previous.id,
    date: previous.recordDate,
    procedureName: detailString(details, "procedureName", previous.procedureCategory),
    device: detailString(details, "productDevice"),
    parameters: Object.entries(categorySpecific)
      .filter(([, value]) => value !== "" && value != null)
      .map(([key, value]) => ({ key, value: String(value) })),
    adverseEvents: answers
      .filter(([, value]) => value === true)
      .map(([key]) => key),
    responseRecorded: answers.length > 0,
  };
}
