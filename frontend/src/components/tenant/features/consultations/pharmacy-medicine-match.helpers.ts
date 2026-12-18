/**
 * Matching a prescription line to the pharmacy master.
 *
 * Saving a prescription is refused while any line does not match a medicine in
 * the master. The match was a comparison of the letters in order, so the same
 * medicine written in a different order did not count: the pad's own suggestion
 * for "Sotret 20mg Capsule" produced the line "Sotret Capsule 20mg", which it
 * then refused to save — "1 unresolved", with no way to see why.
 *
 * The exact comparisons still come first, unchanged. After them, a line matches
 * a master medicine when both name the same words once the dosage-form words
 * (Tab, Capsule, Gel, …) are set aside, in any order.
 */

export interface PharmacyMasterMedicine {
  name: string;
  strength?: string | null;
}

/** Words that say what form a medicine takes, not which medicine it is. */
const FORM_WORDS = new Set([
  "tab", "tabs", "tablet", "tablets",
  "cap", "caps", "capsule", "capsules",
  "syp", "syrup", "susp", "suspension", "sol", "solution",
  "inj", "injection", "drop", "drops",
  "oint", "ointment", "cream", "gel", "lotion",
  "inh", "inhaler", "patch", "powder", "supp", "suppository",
]);

const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The identifying words of a medicine string, form words removed. */
export function medicineWords(value: string): string[] {
  return (
    value
      .toLowerCase()
      // "20 mg" and "20mg" are the same strength.
      .replace(/(\d)\s+(mg|mcg|ml|g|iu|units?|%)(?![a-z])/g, "$1$2")
      .split(/[^a-z0-9.%]+/)
      .map((word) => word.replace(/^\.+|\.+$/g, ""))
      .filter((word) => word && !FORM_WORDS.has(word))
  );
}

const sameWords = (left: string[], right: string[]) => {
  const a = new Set(left);
  const b = new Set(right);
  return a.size > 0 && a.size === b.size && [...a].every((word) => b.has(word));
};

export function findPharmacyMedicine<T extends PharmacyMasterMedicine>(
  value: string,
  medicines: readonly T[],
): T | null {
  const normalized = compact(value);
  if (!normalized) return null;
  const full = (med: T) => `${med.name} ${med.strength ?? ""}`;

  const exact =
    medicines.find((med) => compact(full(med)) === normalized) ??
    medicines.find((med) => compact(med.name) === normalized) ??
    medicines.find((med) => compact(full(med)).includes(normalized));
  if (exact) return exact;

  const words = medicineWords(value);
  return (
    medicines.find((med) => sameWords(words, medicineWords(full(med)))) ??
    medicines.find((med) => sameWords(words, medicineWords(med.name))) ??
    null
  );
}

/**
 * The one master medicine a prescription line names, strength included — or
 * null when that is not certain.
 *
 * Used to rename a line to the master's own name, so it has to be exact: the
 * loose "contained in" rule above would take "Sotret" to whichever Sotret comes
 * first in the master (10mg) even when the line says 20mg. Only the full name and
 * strength count here, compared exactly or word-for-word, and a line that fits
 * more than one medicine is left as written.
 */
export function findExactPharmacyMedicine<T extends PharmacyMasterMedicine>(
  value: string,
  medicines: readonly T[],
): T | null {
  const normalized = compact(value);
  if (!normalized) return null;
  const words = medicineWords(value);
  const matches = medicines.filter((med) => {
    const full = `${med.name} ${med.strength ?? ""}`;
    return compact(full) === normalized || sameWords(words, medicineWords(full));
  });
  return matches.length === 1 ? matches[0] : null;
}

/**
 * The error shown when saving is refused, naming the lines rather than only
 * counting them, so the prescriber knows which one to change.
 */
export function describeUnmatchedMedicines(names: string[]): string {
  const listed = names.map((name) => `"${name.trim()}"`).join(", ");
  return names.length === 1
    ? `${listed} is not in the pharmacy master. Pick a listed medicine for it, or ask the pharmacy to add it, before saving.`
    : `${names.length} medicines are not in the pharmacy master: ${listed}. Pick listed medicines for them, or ask the pharmacy to add them, before saving.`;
}

export interface PrescriptionLineForLink {
  medication: string;
  dosage?: string | null;
  /** The medicine the line was linked to when it was picked from the list. */
  medicineId?: string | null;
}

/** The strength words ("20mg", "0.1%") of a medicine string. */
const strengthWords = (value: string) =>
  medicineWords(value).filter((word) => /^\d[\d.]*(mg|mcg|ml|g|iu|units?|%)$/.test(word));

/**
 * The pharmacy medicine id to save with a prescription line, or undefined.
 *
 * The pharmacy dispenses against this id, so a wrong one is worse than none:
 * with no id the server falls back to matching the name itself. Only the exact
 * rules count: name alone, then name plus the dosage column, then a line that
 * carries one master medicine's own name — what the pad renames a line to —
 * unless the dosage column names a different strength. A link recorded
 * when the prescriber picked the medicine stands while the line still names it
 * — or while the medicine is outside the loaded catalogue, where it cannot be
 * checked here and the server validates it instead.
 */
export function resolvePrescriptionMedicineId<
  T extends PharmacyMasterMedicine & { id: string },
>(line: PrescriptionLineForLink, medicines: readonly T[]): string | undefined {
  const medication = line.medication.trim();
  if (!medication) return undefined;

  const dosage = line.dosage?.trim() ?? "";
  const exact =
    findExactPharmacyMedicine(medication, medicines) ??
    (dosage ? findExactPharmacyMedicine(`${medication} ${dosage}`, medicines) : null);
  if (exact) return exact.id;

  const named = medicines.filter((med) => compact(med.name) === compact(medication));
  const dosageStrengths = strengthWords(dosage);
  if (
    named.length === 1 &&
    dosageStrengths.every((word) =>
      strengthWords(`${named[0].name} ${named[0].strength ?? ""}`).includes(word),
    )
  ) {
    return named[0].id;
  }

  if (line.medicineId) {
    const linked = medicines.find((med) => med.id === line.medicineId);
    if (!linked || findPharmacyMedicine(medication, [linked])) return line.medicineId;
  }
  return undefined;
}
