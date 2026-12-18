import type {
  PrescriptionDispenseStatus,
  PrescriptionFulfilment,
} from "@/services/appointments.service";

/**
 * How the doctor reads what the pharmacy did with a prescription.
 *
 * The fulfilment payload counts per line and lists the sales separately; the
 * doctor needs one sentence per medicine — how much went out, whether we stock
 * it at all, and what was handed over instead when the pharmacist substituted.
 */

export interface FulfilmentLineSummary {
  id: string;
  medication: string;
  /** "Dispensed 10 of 30", or "Not stocked at our pharmacy". */
  progress: string;
  notStocked: boolean;
  /** "2 of 3 refills left", or null when no refills were authorised. */
  refills: string | null;
  substitutions: string[];
}

export interface FulfilmentSummary {
  lines: FulfilmentLineSummary[];
  /** Substitutions that could not be tied to a line, still worth showing. */
  otherSubstitutions: string[];
}

const normalizeName = (value: string | null | undefined) =>
  (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function describeSubstitution(item: {
  medicineName: string;
  substitutedForName: string | null;
}): string | null {
  const original = item.substitutedForName?.trim();
  if (!original) return null;
  return `Given as ${item.medicineName.trim()} for ${original}`;
}

export function summarisePrescriptionFulfilment(
  fulfilment: Pick<PrescriptionFulfilment, "lines" | "sales">,
): FulfilmentSummary {
  const substitutions = fulfilment.sales.flatMap((sale) =>
    sale.items
      .map((item) => ({
        key: normalizeName(item.substitutedForName),
        text: describeSubstitution(item),
      }))
      .filter((entry): entry is { key: string; text: string } =>
        Boolean(entry.key && entry.text),
      ),
  );
  const used = new Set<number>();

  const lines = fulfilment.lines.map((line) => {
    const names = new Set(
      [normalizeName(line.matchedMedicineName), normalizeName(line.medication)].filter(Boolean),
    );
    const lineSubstitutions: string[] = [];
    substitutions.forEach((entry, index) => {
      if (!used.has(index) && names.has(entry.key)) {
        used.add(index);
        if (!lineSubstitutions.includes(entry.text)) lineSubstitutions.push(entry.text);
      }
    });

    const notStocked = line.matchedMedicineId === null;
    const returned = line.returnedQty > 0 ? ` · ${line.returnedQty} returned` : "";
    return {
      id: line.id,
      medication: line.medication,
      progress: notStocked
        ? "Not stocked at our pharmacy"
        : `Dispensed ${line.dispensedQty} of ${line.prescribedQty}${returned}`,
      notStocked,
      refills:
        line.refillsAuthorised > 0
          ? `${line.refillsRemaining} of ${line.refillsAuthorised} refill${line.refillsAuthorised === 1 ? "" : "s"} left`
          : null,
      substitutions: lineSubstitutions,
    };
  });

  const otherSubstitutions = [
    ...new Set(substitutions.filter((_, index) => !used.has(index)).map((entry) => entry.text)),
  ];
  return { lines, otherSubstitutions };
}

/** Badge colours, in the outline-badge style the prescription screens already use. */
export function dispenseStatusBadgeClass(status: PrescriptionDispenseStatus): string {
  switch (status) {
    case "Dispensed":
      return "bg-green-50 dark:bg-green-900/10 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800";
    case "Partially Dispensed":
      return "bg-amber-50 dark:bg-amber-900/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800";
    default:
      return "bg-gray-50 dark:bg-zinc-900 text-gray-500 border-gray-200 dark:border-zinc-700";
  }
}
