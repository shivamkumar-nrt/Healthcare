/**
 * What a prescription tells the counter before a medicine is handed over:
 * the patient's allergies and pregnancy status, the refills a line still has,
 * and which prescribed medicine a swapped-in substitute stands for.
 *
 * Pure, so the queue card, the counter and the customer screens all say it the
 * same way. Every input tolerates a missing field: servers before the 25 Sep
 * prescription-linkage change leave these out of their rows.
 */

/** The patient's recorded allergies, as one line, or null when there are none. */
export function allergyLine(allergies: ReadonlyArray<string> | null | undefined): string | null {
  const listed = (allergies ?? []).map((entry) => entry.trim()).filter(Boolean);
  return listed.length > 0 ? `Allergies: ${listed.join(', ')}` : null;
}

/** Pregnancy status, only when the server sent one. */
export function pregnancyLine(status: string | null | undefined): string | null {
  const value = status?.trim();
  return value ? `Pregnancy: ${value}` : null;
}

/** The allergy entries one medicine may trigger, as a chip label. */
export function allergyFlagLine(flags: ReadonlyArray<string> | null | undefined): string | null {
  const listed = (flags ?? []).map((entry) => entry.trim()).filter(Boolean);
  return listed.length > 0 ? `Allergy: ${listed.join(', ')}` : null;
}

/**
 * The refills a prescribed line has left, e.g. "Refills left: 1 (till 2026-12-31)".
 * Null when the prescriber authorised none.
 */
export function refillLine(item: {
  refillsAuthorised?: number | null;
  refillsRemaining?: number | null;
  refillValidUntil?: string | null;
}): string | null {
  const authorised = Number(item.refillsAuthorised ?? 0);
  if (!(authorised > 0)) return null;
  const remaining = Math.max(0, Number(item.refillsRemaining ?? 0) || 0);
  const until = item.refillValidUntil ? ` (till ${item.refillValidUntil})` : '';
  return `Refills left: ${remaining}${until}`;
}

/** The allergy flags of a prescription's lines, by the stocked medicine they matched. */
export function allergyFlagsByMedicine(
  items: ReadonlyArray<{ matchedMedicineId: string | null; allergyFlags?: string[] | null }>,
): Record<string, string[]> {
  const byMedicine: Record<string, string[]> = {};
  for (const item of items) {
    if (!item.matchedMedicineId || !item.allergyFlags?.length) continue;
    const known = byMedicine[item.matchedMedicineId] ?? [];
    byMedicine[item.matchedMedicineId] = [...new Set([...known, ...item.allergyFlags])];
  }
  return byMedicine;
}

/**
 * The flags a cart line should carry: those of the medicine on the line and,
 * for a substitute, those of the prescribed medicine it stands in for.
 */
export function flagsForLine(
  byMedicine: Readonly<Record<string, string[]>>,
  medicineId: string,
  substitutedForMedicineId?: string | null,
): string[] {
  const own = byMedicine[medicineId] ?? [];
  const prescribed = substitutedForMedicineId ? (byMedicine[substitutedForMedicineId] ?? []) : [];
  return [...new Set([...own, ...prescribed])];
}

/**
 * Records a swap on a cart line, keyed by the line's cart key.
 *
 * The line remembers the medicine that was *prescribed*, so a second swap
 * (A → B → C) still names A, and swapping back to A clears the record.
 */
export function recordSubstitution(
  current: Readonly<Record<string, string>>,
  lineKey: string,
  fromMedicineId: string,
  toMedicineId: string,
): Record<string, string> {
  const prescribed = current[lineKey] ?? fromMedicineId;
  const next = { ...current };
  if (prescribed === toMedicineId) delete next[lineKey];
  else next[lineKey] = prescribed;
  return next;
}

/**
 * A customer's clinical alerts as one line ("Allergies: A, B · Pregnancy: X"),
 * or null when there is nothing to warn about.
 */
export function clinicalAlertLine(
  alerts: { allergies?: ReadonlyArray<string> | null; pregnancyStatus?: string | null } | null | undefined,
): string | null {
  if (!alerts) return null;
  const parts = [allergyLine(alerts.allergies), pregnancyLine(alerts.pregnancyStatus)].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * A stocked line whose quantity nobody could read: the dose, frequency and
 * duration did not add up and the AI gave no answer. The server then falls
 * back to one unit, which must not pass for the amount to hand over. Servers
 * before 2 Nov send no source and are taken at their word.
 */
export function qtyNotSet(item: {
  matchedMedicineId: string | null;
  prescribedQtySource?: string | null;
}): boolean {
  return Boolean(item.matchedMedicineId) && item.prescribedQtySource === null;
}

/**
 * Why an item may not go on a bill started from a prescription, or null when
 * it may. Over-the-counter extras share the bill; a prescription-only
 * medicine the prescription does not still owe needs its own prescription.
 * `owedMedicineIds` null means the counter does not know the prescription's
 * lines (opened from a link), and the server decides at checkout.
 */
export function offPrescriptionRefusal(
  item: { medicineId: string; medicineName: string; rxOnly?: boolean },
  owedMedicineIds: ReadonlyArray<string> | null | undefined,
): string | null {
  if (!owedMedicineIds || !item.rxOnly || owedMedicineIds.includes(item.medicineId)) return null;
  return `${item.medicineName} is not left to give on this prescription. A prescription-only medicine cannot be added to it.`;
}
