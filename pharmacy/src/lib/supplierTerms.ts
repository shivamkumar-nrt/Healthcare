/**
 * A supplier's agreed buying terms, applied to an order being drafted.
 *
 * The rate a line starts with is filled in for the buyer: first from the item
 * master, then — once the supplier is known — from that supplier's contract
 * rate when one applies. A rate the buyer typed is theirs and is never
 * overwritten; the form remembers the last value it filled per line, and only
 * a line still holding that value is repriced.
 */

/** `GET pharmacy/rate-rules/purchase-terms`, one row per item. */
export interface SupplierPurchaseTerms {
  medicineId: string;
  /** Cost per purchase unit from the item master; absent without cost access. */
  listRate?: number;
  /** The agreed rate per purchase unit, or null when none applies. */
  contractRate?: number | null;
  contract: { id: string; name: string; validTo: string } | null;
  scheme: { id: string; name: string; buyQty: number; freeQty: number } | null;
}

export interface RatedLine {
  key: string;
  medicineId: string;
  unitPrice: string;
}

/** The rate the form would fill for an item with this supplier, if any. */
export function suggestedRate(terms: SupplierPurchaseTerms | undefined): string | null {
  if (!terms) return null;
  if (typeof terms.contractRate === 'number') return String(terms.contractRate);
  if (typeof terms.listRate === 'number') return String(terms.listRate);
  return null;
}

/**
 * Reprice the lines the form filled and the buyer has not touched.
 *
 * `autoRates` holds, per line key, the last rate the form put there. A line
 * whose rate still equals it — or is blank — takes the supplier's rate; any
 * other line was typed by the buyer and keeps its figure.
 */
export function applySupplierTerms<L extends RatedLine>(
  lines: readonly L[],
  terms: ReadonlyMap<string, SupplierPurchaseTerms>,
  autoRates: Readonly<Record<string, string>>,
): { lines: L[]; autoRates: Record<string, string>; changed: boolean } {
  const nextAuto: Record<string, string> = { ...autoRates };
  let changed = false;
  const next = lines.map((line) => {
    const suggestion = suggestedRate(terms.get(line.medicineId));
    if (suggestion === null) return line;
    const untouched = line.unitPrice === '' || line.unitPrice === autoRates[line.key];
    if (!untouched) return line;
    nextAuto[line.key] = suggestion;
    if (line.unitPrice === suggestion) return line;
    changed = true;
    return { ...line, unitPrice: suggestion };
  });
  return { lines: next, autoRates: nextAuto, changed };
}

/** A short note for under a line's rate: the contract it is on, or its scheme. */
export function termsHint(terms: SupplierPurchaseTerms | undefined, unitPrice: string): string | null {
  if (!terms) return null;
  const parts: string[] = [];
  if (typeof terms.contractRate === 'number' && terms.contract) {
    parts.push(
      Number(unitPrice) === terms.contractRate
        ? `Contract rate (${terms.contract.name})`
        : `Contract: ${terms.contractRate}`,
    );
  }
  if (terms.scheme) {
    parts.push(`Scheme ${terms.scheme.buyQty}+${terms.scheme.freeQty}`);
  }
  return parts.length ? parts.join(' · ') : null;
}
