/**
 * How a pharmacy, a godown or a hub is named in a dropdown, so every picker
 * says which kind of place each option is and, for a pharmacy that is
 * supplied, where its stock comes from.
 */

import type { StockSupplyMode } from './stockSupplyMode';

export const PHARMACIES_GROUP = 'Pharmacies';
export const GODOWNS_GROUP = 'Godowns';
export const HUB_TAG = 'Hub (master pharmacy)';

interface PharmacyLike {
  name: string;
  stockMode?: 'independent' | 'hub' | 'fed' | null;
}

/** "OPD Pharmacy — Hub (master pharmacy)" in hub mode; otherwise the name. */
export function pharmacyOptionLabel(pharmacy: PharmacyLike, mode: StockSupplyMode | null | undefined): string {
  return mode === 'hub' && pharmacy.stockMode === 'hub' ? `${pharmacy.name} — ${HUB_TAG}` : pharmacy.name;
}

/** The place a pharmacy gets its stock from, as said in a picker: "Central Store (godown)". */
export function supplierLabel(
  pharmacy: { warehouseId?: string | null; parentPharmacyId?: string | null },
  names: { godowns: ReadonlyMap<string, string>; pharmacies: ReadonlyMap<string, string> },
): string | null {
  if (pharmacy.warehouseId) return `${names.godowns.get(pharmacy.warehouseId) ?? 'its godown'} (godown)`;
  if (pharmacy.parentPharmacyId) return `${names.pharmacies.get(pharmacy.parentPharmacyId) ?? 'the hub'} (hub)`;
  return null;
}

/**
 * Pharmacies grouped by the godown or hub that supplies them, for an
 * `<optgroup>` per supplier, in the order the suppliers first appear.
 */
export function groupBySupplier<T extends { warehouseId?: string | null; parentPharmacyId?: string | null }>(
  pharmacies: readonly T[],
  names: { godowns: ReadonlyMap<string, string>; pharmacies: ReadonlyMap<string, string> },
): Array<{ label: string; pharmacies: T[] }> {
  const groups = new Map<string, T[]>();
  for (const pharmacy of pharmacies) {
    const supplier = supplierLabel(pharmacy, names);
    const label = supplier ? `Supplied by ${supplier}` : 'Not supplied by a godown or hub';
    groups.set(label, [...(groups.get(label) ?? []), pharmacy]);
  }
  return [...groups.entries()].map(([label, rows]) => ({ label, pharmacies: rows }));
}
