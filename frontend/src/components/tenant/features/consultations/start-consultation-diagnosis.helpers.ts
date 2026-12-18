export interface StartConsultationDiagnosisSuggestion {
  code: string;
  description: string;
  /** Grading template the diagnosis loads; null when it has none. */
  category?: string | null;
  /** Routes straight to an urgent referral regardless of any grade clicked. */
  severeByDefinition?: boolean;
}

const DEFAULT_DIAGNOSIS_LIMIT = 8;
const SEARCH_DIAGNOSIS_LIMIT = 12;

/**
 * Identity of a diagnosis row.
 *
 * An ICD-10 code is not unique in the masters: the dermatology set alone ships
 * three separate L70.0 entries (comedonal, papulopustular, nodulocystic) and
 * two L70.8. Keying on the code alone collapsed them into one, so adding any of
 * them hid the rest from the picker for the rest of the consultation and made
 * them impossible to record together. The description is what distinguishes
 * them, so identity is the pair.
 */
export function diagnosisKey(item: {
  code: string;
  description: string;
}): string {
  return `${item.code.trim().toLowerCase()}|${item.description
    .trim()
    .toLowerCase()}`;
}

export function getDiagnosisSuggestions(
  codes: StartConsultationDiagnosisSuggestion[],
  query: string,
  selectedDiagnoses: Array<{ code: string; description: string }> = [],
): StartConsultationDiagnosisSuggestion[] {
  const normalizedQuery = query.trim().toLowerCase();
  const selected = new Set(
    selectedDiagnoses
      .filter((item) => item.code.trim() || item.description.trim())
      .map(diagnosisKey),
  );

  const available = codes.filter((item) => !selected.has(diagnosisKey(item)));

  if (!normalizedQuery) {
    return available.slice(0, DEFAULT_DIAGNOSIS_LIMIT);
  }

  return available
    .filter((item) => {
      const code = item.code.toLowerCase();
      const description = item.description.toLowerCase();
      return (
        code.includes(normalizedQuery) || description.includes(normalizedQuery)
      );
    })
    .slice(0, SEARCH_DIAGNOSIS_LIMIT);
}
