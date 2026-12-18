const SYMPTOMS_MARKER = "[START_CONSULTATION_SYMPTOMS]";
const ALLERGIES_MARKER = "[START_CONSULTATION_ALLERGIES]";
const FOLLOW_UP_NOTES_MARKER = "[START_CONSULTATION_FOLLOW_UP_NOTES]";
// The Examination tab, saved with the notes since 06-10-2026.
const EXAMINATION_MARKER = "[START_CONSULTATION_EXAMINATION]";
const EMR_NOTE_MARKERS = [
  SYMPTOMS_MARKER,
  ALLERGIES_MARKER,
  FOLLOW_UP_NOTES_MARKER,
  EXAMINATION_MARKER,
] as const;

export function parseEmrHumanNotes(value: string | null | undefined) {
  const normalizedValue = value?.trim() ?? "";

  if (!normalizedValue) {
    return {
      clinicalNotes: "",
      symptoms: [] as string[],
      allergies: [] as string[],
      followUpNotes: "",
      examination: "",
    };
  }

  const markerPositions = EMR_NOTE_MARKERS.map((marker) => ({
    marker,
    index: normalizedValue.indexOf(marker),
  }))
    .filter((item) => item.index >= 0)
    .sort((left, right) => left.index - right.index);

  if (markerPositions.length === 0) {
    return {
      clinicalNotes: normalizedValue,
      symptoms: [],
      allergies: [],
      followUpNotes: "",
      examination: "",
    };
  }

  const sections = new Map<string, string>();
  const clinicalNotes = normalizedValue
    .slice(0, markerPositions[0]?.index ?? 0)
    .trim();

  markerPositions.forEach((item, index) => {
    const start = item.index + item.marker.length;
    const end = markerPositions[index + 1]?.index ?? normalizedValue.length;
    sections.set(item.marker, normalizedValue.slice(start, end).trim());
  });

  const splitSection = (section: string) =>
    section
      .split("\n")
      .map((entry) => entry.trim())
      .filter(Boolean);

  return {
    clinicalNotes,
    symptoms: splitSection(sections.get(SYMPTOMS_MARKER) ?? ""),
    allergies: splitSection(sections.get(ALLERGIES_MARKER) ?? ""),
    followUpNotes: sections.get(FOLLOW_UP_NOTES_MARKER) ?? "",
    examination: sections.get(EXAMINATION_MARKER) ?? "",
  };
}

export function toHumanReadableEmrText(
  value: string | null | undefined,
): string {
  const parsed = parseEmrHumanNotes(value);
  const parts = [
    parsed.clinicalNotes,
    parsed.symptoms.length > 0 ? `Symptoms: ${parsed.symptoms.join(", ")}` : "",
    parsed.allergies.length > 0
      ? `Allergies: ${parsed.allergies.join(", ")}`
      : "",
    parsed.followUpNotes ? `Follow-up: ${parsed.followUpNotes}` : "",
    parsed.examination ? `Examination: ${parsed.examination}` : "",
  ].filter(Boolean);

  return parts.join("\n");
}
