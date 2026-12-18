import type {
  GradingFieldKind,
  GradingScore,
} from "@/services/diagnosis-grading.service";

/**
 * Mirrors the backend's report generator so the doctor sees the sentence update
 * as they click, without a round trip per grade.
 *
 * The backend stays authoritative — what it returns on save is what gets stored
 * and printed. Both implementations are pinned to the same worked examples from
 * `docs/Twacha_Diagnosis_Grading_Schema.xlsx`, so a drift between them fails a
 * test on one side or the other rather than showing the doctor one sentence and
 * saving a different one.
 */

export const LESION_BANDS = [
  { min: 0, max: 0, phrase: "none" },
  { min: 1, max: 3, phrase: "mild" },
  { min: 4, max: 6, phrase: "moderate" },
  { min: 7, max: 10, phrase: "severe" },
];

export const INVOLVEMENT_BANDS = [
  { min: 0, max: 0, phrase: "none" },
  { min: 1, max: 1, phrase: "trace" },
  { min: 2, max: 2, phrase: "mild" },
  { min: 3, max: 3, phrase: "moderate" },
  { min: 4, max: 4, phrase: "marked" },
  { min: 5, max: 5, phrase: "severe" },
];

export const SCALE_MAX: Record<GradingFieldKind, number> = {
  lesion: 10,
  location: 5,
  associated: 5,
};

export const URGENT_REFERRAL_STATEMENT =
  "Severe by definition - urgent specialist referral advised without waiting for the scheduled follow-up.";

const EPONYMS = [
  "auspitz",
  "koebner",
  "nikolsky",
  "darier",
  "wickham",
  "gottron",
  "raynaud",
];

export function bandsFor(kind: GradingFieldKind) {
  return kind === "lesion" ? LESION_BANDS : INVOLVEMENT_BANDS;
}

export function bandPhrase(kind: GradingFieldKind, value: number): string {
  const clamped = Math.max(0, Math.min(SCALE_MAX[kind], Math.round(value)));
  const band = bandsFor(kind).find(
    (entry) => clamped >= entry.min && clamped <= entry.max,
  );
  return band ? band.phrase : "none";
}

/**
 * Lesion and associated names print on the part before the slash; locations
 * keep theirs, because `Extensor elbows/knees` is one site rather than two
 * names for the same thing. Eponyms keep their capital.
 */
function displayName(kind: GradingFieldKind, field: string): string {
  const trimmed =
    kind === "location" ? field.trim() : field.split("/")[0].trim();
  const firstWord = trimmed.split(/\s+/)[0]?.toLowerCase() ?? "";
  if (EPONYMS.some((name) => firstWord.startsWith(name))) {
    return trimmed;
  }
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

function joinPhrases(parts: string[]): string {
  if (parts.length <= 1) {
    return parts[0] ?? "";
  }
  if (parts.length === 2) {
    return `${parts[0]} and ${parts[1]}`;
  }
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

function activeScores(
  scores: GradingScore[],
  kind: GradingFieldKind,
): GradingScore[] {
  return scores
    .filter((entry) => entry.kind === kind && Number(entry.value) > 0)
    .sort((a, b) => Number(b.value) - Number(a.value));
}

export function buildGradedDiagnosisSentence(input: {
  description: string;
  severeByDefinition?: boolean;
  scores: GradingScore[];
}): string {
  const description = input.description.trim();
  if (!description) {
    return "";
  }
  if (input.severeByDefinition) {
    return `${description} - ${URGENT_REFERRAL_STATEMENT}`;
  }

  const lesion = activeScores(input.scores, "lesion").map(
    (entry) =>
      `${bandPhrase("lesion", entry.value)} ${displayName("lesion", entry.field)}`,
  );
  const location = activeScores(input.scores, "location").map(
    (entry) =>
      `${displayName("location", entry.field)} (${bandPhrase("location", entry.value)})`,
  );
  const associated = activeScores(input.scores, "associated").map(
    (entry) =>
      `${bandPhrase("associated", entry.value)} ${displayName("associated", entry.field)}`,
  );

  const clauses: string[] = [];
  if (lesion.length) {
    clauses.push(`with ${joinPhrases(lesion)}`);
  }
  if (location.length) {
    clauses.push(`predominantly involving the ${joinPhrases(location)}`);
  }
  if (associated.length) {
    clauses.push(`with ${joinPhrases(associated)}`);
  }

  if (clauses.length === 0) {
    return `${description} - no active findings recorded on examination.`;
  }
  return `${description} ${clauses.join(", ")}.`;
}

export function buildGradedExaminationNote(
  diagnoses: Array<{
    description: string;
    severeByDefinition?: boolean;
    scores: GradingScore[];
  }>,
): string {
  return diagnoses
    .map(buildGradedDiagnosisSentence)
    .filter(Boolean)
    .join(" ");
}

/** Reads a field's current value out of the score list; unclicked reads as 0. */
export function scoreFor(
  scores: GradingScore[],
  kind: GradingFieldKind,
  field: string,
): number {
  return (
    scores.find((entry) => entry.kind === kind && entry.field === field)
      ?.value ?? 0
  );
}

/** Sets one field's value, dropping it from the list when set back to zero. */
export function setScore(
  scores: GradingScore[],
  kind: GradingFieldKind,
  field: string,
  value: number,
): GradingScore[] {
  const without = scores.filter(
    (entry) => !(entry.kind === kind && entry.field === field),
  );
  return value > 0 ? [...without, { kind, field, value }] : without;
}
