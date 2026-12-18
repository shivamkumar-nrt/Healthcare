/**
 * Stock by rack - the pure half of Inventory > Rack / Location.
 *
 * Typed to what `GET /pharmacy/storage-locations/stock` sends
 * (backend/src/modules-tenant/pharmacy/pharmacy.storage-stock.ts). Every
 * `stockValue` is optional because the API deletes it, rather than zeroing
 * it, for a caller without the costs permission.
 */

import { toCsv } from './inventoryStock';

export type RackNodeType = 'Room' | 'Rack' | 'Shelf' | 'Bin';

export interface RackStockNode {
  id: string;
  parentId: string | null;
  branchId: string;
  nodeType: RackNodeType;
  code: string;
  fullCode: string;
  name: string;
  isActive: boolean;
  /** Distinct items on this node or anywhere beneath it. */
  itemCount: number;
  stockQty: number;
  stockValue?: number;
}

export interface RackStockItem {
  medicineId: string;
  name: string;
  code: string | null;
  strength: string | null;
  storageLocationId: string | null;
  storageFullCode: string | null;
  storageName: string | null;
  /** `rackText` = placed by matching the old free-text rack, not assigned. */
  placedBy: 'shelf' | 'rackText' | null;
  rackLocation: string | null;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  stockValue?: number;
  batches: number;
  /**
   * Shelves the item stands on in the branch. Above 1, `stockQty` is the
   * branch's whole stock of it, shown on each of those shelves (stock is not
   * counted per shelf); racks and rooms above count it once.
   */
  shelfCount?: number;
  splitAcrossShelves?: boolean;
  isPrimaryShelf?: boolean;
}

export interface RackStockReport {
  nodes: RackStockNode[];
  items?: RackStockItem[];
  unplaced: { itemCount: number; stockQty: number; stockValue?: number; items?: RackStockItem[] };
  totals: { itemCount: number; stockQty: number; stockValue?: number };
}

export interface RackStockRow {
  node: RackStockNode;
  depth: number;
}

/**
 * The nodes as an indented tree, in the order the API sent them within each
 * parent (walking order). A node whose parent is not in the list - a retired
 * room the API left out because nothing stands in it - is shown at the top
 * rather than lost.
 */
export function rackStockRows(nodes: readonly RackStockNode[]): RackStockRow[] {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string | null, RackStockNode[]>();
  for (const node of nodes) {
    const key = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    const bucket = children.get(key);
    if (bucket) bucket.push(node);
    else children.set(key, [node]);
  }

  const rows: RackStockRow[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const node of children.get(parentId) ?? []) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      rows.push({ node, depth });
      walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/**
 * Rows matching a search, with their ancestors kept so a match is still shown
 * inside its rack and room.
 */
export function filterRackRows(rows: readonly RackStockRow[], search: string): RackStockRow[] {
  const term = search.trim().toLowerCase();
  if (!term) return [...rows];
  const byId = new Map(rows.map((row) => [row.node.id, row.node]));
  const keep = new Set<string>();
  for (const { node } of rows) {
    if (!node.fullCode.toLowerCase().includes(term) && !node.name.toLowerCase().includes(term)) continue;
    let cursor: RackStockNode | undefined = node;
    while (cursor && !keep.has(cursor.id)) {
      keep.add(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
  }
  return rows.filter((row) => keep.has(row.node.id));
}

/** Locations as CSV; the value column is left out entirely without costs. */
export function rackNodesCsv(rows: readonly RackStockRow[], options: { includeCosts: boolean }): string {
  const header = ['Code', 'Name', 'Type', 'Status', 'Items', 'Units'];
  if (options.includeCosts) header.push('Value at cost');
  return toCsv(
    header,
    rows.map(({ node }) => {
      const line: unknown[] = [
        node.fullCode,
        node.name,
        node.nodeType,
        node.isActive ? 'Active' : 'Retired',
        node.itemCount,
        node.stockQty,
      ];
      if (options.includeCosts) line.push(node.stockValue ?? '');
      return line;
    }),
  );
}

/** Items on a location (or unplaced) as CSV; same rule for the value. */
export function rackItemsCsv(items: readonly RackStockItem[], options: { includeCosts: boolean }): string {
  const header = ['Item', 'Code', 'Strength', 'Location', 'Placed by', 'Typed rack', 'Batches', 'Units'];
  if (options.includeCosts) header.push('Value at cost');
  return toCsv(
    header,
    items.map((item) => {
      const line: unknown[] = [
        item.name,
        item.code ?? '',
        item.strength ?? '',
        item.storageFullCode ?? 'Unplaced',
        placedByLabel(item.placedBy),
        item.rackLocation ?? '',
        item.batches,
        item.stockQty,
      ];
      if (options.includeCosts) line.push(item.stockValue ?? '');
      return line;
    }),
  );
}

export function placedByLabel(placedBy: RackStockItem['placedBy']): string {
  if (placedBy === 'shelf') return 'Assigned';
  if (placedBy === 'rackText') return 'Typed rack';
  return '';
}

/** A file name safe on every OS: `rack-stock-DW1-R3.csv`. */
export function rackCsvFileName(scope: string | null): string {
  const slug = (scope ?? 'all').replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '') || 'all';
  return `rack-stock-${slug}.csv`;
}
