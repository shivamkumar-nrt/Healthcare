/**
 * The counter's catalogue, loaded once and searched in the browser.
 *
 * The POS loads every sellable product (`GET pharmacy/pos/catalogue`) when it
 * opens, so the F2 list filters on each key with no round trip. Matching and
 * order follow the server's search (`medicineSearchRank`): the same fields
 * match, and a name starting with the text comes first.
 */

/** One product as the counter list and its batch window read it. */
export interface PosProduct {
  id: string;
  code: string;
  name: string;
  strength?: string | null;
  genericName?: string | null;
  composition?: string | null;
  manufacturer?: string | null;
  barcode?: string | null;
  batchNo?: string | null;
  packSize?: string | null;
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  hsnCode?: string | null;
  rackLocation?: string | null;
  expiryDate?: string | null;
  mrp: number;
  sellingPrice: number;
  purchasePrice?: number | null;
  gstPercent: number;
  taxType?: string | null;
  schedule?: string | null;
  prescriptionRequired?: boolean;
  stockQty: number;
}

export interface PosCatalogue {
  generatedAt: string;
  items: PosProduct[];
}

interface Indexed {
  product: PosProduct;
  name: string;
  code: string;
  barcode: string;
  salt: string[];
  /** Everything a search may match anywhere in. */
  haystack: string;
}

const lower = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

/** Lower-cased once per load, so each keystroke only compares strings. */
export function indexCatalogue(items: PosProduct[]): Indexed[] {
  return items.map((product) => {
    const name = lower(product.name);
    const salt = [lower(product.genericName), lower(product.composition)];
    return {
      product,
      name,
      code: lower(product.code),
      barcode: lower(product.barcode),
      salt,
      haystack: [name, lower(product.code), ...salt, lower(product.manufacturer), lower(product.batchNo), lower(product.barcode)].join('\u0000'),
    };
  });
}

/**
 * 0 the name starts with the text, 1 the code or barcode is the text, 2 a
 * later word of the name starts with it, 3 the salt starts with it, 4 it
 * appears anywhere else; null when it does not match at all.
 */
function rankOf(entry: Indexed, term: string): number | null {
  if (entry.name.startsWith(term)) return 0;
  if (entry.code === term || (entry.barcode && entry.barcode === term)) return 1;
  if (entry.name.includes(` ${term}`)) return 2;
  if (entry.salt.some((salt) => salt.startsWith(term))) return 3;
  if (entry.haystack.includes(term)) return 4;
  return null;
}

const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Every product matching `query`, best match first, A to Z within each rank. */
export function searchCatalogue(index: Indexed[], query: string): PosProduct[] {
  const term = lower(query);
  if (!term) {
    return index.map((entry) => entry.product).sort((a, b) => byName.compare(a.name, b.name));
  }
  const matches: Array<{ rank: number; product: PosProduct }> = [];
  for (const entry of index) {
    const rank = rankOf(entry, term);
    if (rank !== null) matches.push({ rank, product: entry.product });
  }
  matches.sort((a, b) => a.rank - b.rank || byName.compare(a.product.name, b.product.name));
  return matches.map((match) => match.product);
}
