export interface StartConsultationNamedMedicalMasterSuggestion {
  name: string;
  description?: string | null;
}

const DEFAULT_NAMED_LIMIT = 8;
const SEARCH_NAMED_LIMIT = 12;

export function getNamedMedicalMasterSuggestions(
  items: StartConsultationNamedMedicalMasterSuggestion[],
  query: string,
  selectedNames: string[] = [],
): StartConsultationNamedMedicalMasterSuggestion[] {
  const normalizedQuery = query.trim().toLowerCase();
  const selected = new Set(
    selectedNames.map((value) => value.trim().toLowerCase()).filter(Boolean),
  );

  const available = items.filter(
    (item) => !selected.has(item.name.trim().toLowerCase()),
  );

  if (!normalizedQuery) {
    return available.slice(0, DEFAULT_NAMED_LIMIT);
  }

  return available
    .filter((item) => {
      const name = item.name.toLowerCase();
      const description = item.description?.toLowerCase() ?? "";
      return (
        name.includes(normalizedQuery) || description.includes(normalizedQuery)
      );
    })
    .slice(0, SEARCH_NAMED_LIMIT);
}

/**
 * Commits a picked suggestion into a comma-separated field.
 *
 * The trailing segment is what the caller typed to search with, so accepting a
 * suggestion replaces it rather than keeping it: picking "Pimples / acne on
 * face" after typing "acn" must not leave "acn" behind as a complaint of its
 * own. Only the last segment is dropped, so entries committed earlier stay.
 */
export function appendCommaSeparatedUniqueValue(
  currentValue: string,
  nextValue: string,
): string {
  const normalizedNextValue = nextValue.trim();
  if (!normalizedNextValue) {
    return currentValue;
  }

  const segments = currentValue.split(",");
  // A value ending in a separator has no partial segment to replace — the user
  // has already closed the previous entry and is starting a new one.
  const hasPartialSegment = (segments[segments.length - 1] ?? "").trim() !== "";
  const committedSegments = hasPartialSegment
    ? segments.slice(0, -1)
    : segments;

  const existingValues = committedSegments
    .map((value) => value.trim())
    .filter(Boolean);

  const hasValue = existingValues.some(
    (value) => value.toLowerCase() === normalizedNextValue.toLowerCase(),
  );

  if (hasValue) {
    return existingValues.join(", ");
  }

  return [...existingValues, normalizedNextValue].join(", ");
}
