import type { StorageNode, StorageNodeType } from './pharmacyApi';

/**
 * What the warehouse, rack and expense-head screens decide without React.
 *
 * The storage rules mirror `backend/.../pharmacy.storage.ts`: the server
 * refuses a shelf inside a bin, and the form should never offer one.
 */

const DEPTH: Record<StorageNodeType, number> = { Room: 0, Rack: 1, Shelf: 2, Bin: 3 };

/**
 * Whether a node of `child` type may sit under a node of `parent` type.
 *
 * Only a room stands alone. Anything else must be deeper than its parent, but
 * not necessarily one step deeper: a clinic with no racks hangs a shelf
 * straight off a room.
 */
export function canNestStorage(
  child: StorageNodeType,
  parent: StorageNodeType | null,
): boolean {
  if (parent === null) return child === 'Room';
  return DEPTH[child] > DEPTH[parent];
}

/** The nodes a new or moved node of this type may be placed under. */
export function storageParentChoices(
  nodes: readonly StorageNode[],
  child: StorageNodeType,
  branchId: string,
  selfId?: string,
): StorageNode[] {
  // A node cannot move under itself or anything beneath it.
  const excluded = new Set<string>();
  if (selfId) {
    excluded.add(selfId);
    let grew = true;
    while (grew) {
      grew = false;
      for (const node of nodes) {
        if (node.parentId && excluded.has(node.parentId) && !excluded.has(node.id)) {
          excluded.add(node.id);
          grew = true;
        }
      }
    }
  }
  return nodes.filter(
    (node) =>
      node.branchId === branchId &&
      node.isActive &&
      !excluded.has(node.id) &&
      canNestStorage(child, node.nodeType),
  );
}

export interface StorageRow {
  node: StorageNode;
  /** 0 for a top-level node; used to indent the table. */
  depth: number;
}

/**
 * The tree as table rows, each child directly under its parent.
 *
 * The server already sorts by the printed code, the order the picking sheet
 * walks. This keeps that order among siblings and only moves children up to
 * sit under their parent. A node whose parent is missing (retired and hidden)
 * is shown at the top level rather than dropped.
 */
export function storageRows(nodes: readonly StorageNode[]): StorageRow[] {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string | null, StorageNode[]>();
  for (const node of nodes) {
    const key = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    const bucket = children.get(key);
    if (bucket) bucket.push(node);
    else children.set(key, [node]);
  }

  const rows: StorageRow[] = [];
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

/** What goes inside a node of this type — a rack in a room — or null for a bin. */
export function nextStorageType(parent: StorageNodeType | null): StorageNodeType | null {
  if (parent === null) return 'Room';
  const order: StorageNodeType[] = ['Room', 'Rack', 'Shelf', 'Bin'];
  return order[order.indexOf(parent) + 1] ?? null;
}

/** The letters a suggested code starts with: RM1, R1, S1, B1. */
const CODE_PREFIX: Record<StorageNodeType, string> = { Room: 'RM', Rack: 'R', Shelf: 'S', Bin: 'B' };

/**
 * The next free code beside its siblings: R3 when R1 and R2 exist. Retired
 * siblings count too, since the server keeps their codes reserved.
 */
export function suggestStorageCode(
  nodes: readonly StorageNode[],
  branchId: string,
  parentId: string | null,
  type: StorageNodeType,
): string {
  const prefix = CODE_PREFIX[type];
  const pattern = new RegExp(`^${prefix}(\\d+)$`, 'i');
  let highest = 0;
  for (const node of nodes) {
    if (node.branchId !== branchId || (node.parentId ?? null) !== parentId) continue;
    const match = pattern.exec(node.code.trim());
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${prefix}${highest + 1}`;
}

export interface VisibleStorageRow extends StorageRow {
  hasChildren: boolean;
  isOpen: boolean;
}

/**
 * The tree rows to draw. Children of a collapsed node are hidden; while a
 * search is typed every match shows with the path above it, whatever is
 * collapsed, so a match is never hidden inside a closed room.
 */
export function visibleStorageRows(
  rows: readonly StorageRow[],
  collapsed: ReadonlySet<string>,
  search: string,
): VisibleStorageRow[] {
  const byId = new Map(rows.map((row) => [row.node.id, row.node]));
  const parents = new Set(rows.map((row) => row.node.parentId).filter(Boolean) as string[]);
  const ancestorsOf = (node: StorageNode): string[] => {
    const chain: string[] = [];
    let cursor = node.parentId ? byId.get(node.parentId) : undefined;
    while (cursor && !chain.includes(cursor.id)) {
      chain.push(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return chain;
  };

  const term = search.trim().toLowerCase();
  let keep: (row: StorageRow) => boolean;
  if (term) {
    const shown = new Set<string>();
    for (const { node } of rows) {
      if (node.fullCode.toLowerCase().includes(term) || node.name.toLowerCase().includes(term)) {
        shown.add(node.id);
        for (const id of ancestorsOf(node)) shown.add(id);
      }
    }
    keep = (row) => shown.has(row.node.id);
  } else {
    keep = (row) => !ancestorsOf(row.node).some((id) => collapsed.has(id));
  }

  return rows.filter(keep).map((row) => ({
    ...row,
    hasChildren: parents.has(row.node.id),
    isOpen: term ? true : !collapsed.has(row.node.id),
  }));
}

/** A node's own code: letters, digits and a dot, as the API accepts. */
export function storageCodeProblem(code: string): string | null {
  const trimmed = code.trim();
  if (!trimmed) return 'A code is required, e.g. R3.';
  if (trimmed.length > 20) return 'Keep the code to 20 characters.';
  if (!/^[A-Za-z0-9.]+$/.test(trimmed)) {
    return 'Use letters, digits or a dot. The hyphen separates levels on the label.';
  }
  return null;
}

/** A cold-storage band: both ends or neither, low below high, within -40..60 °C. */
export function temperatureBandProblem(min: string, max: string): string | null {
  const hasMin = min.trim() !== '';
  const hasMax = max.trim() !== '';
  if (!hasMin && !hasMax) return null;
  if (!hasMin || !hasMax) return 'Give both the lowest and highest temperature, or neither.';
  const low = Number(min);
  const high = Number(max);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return 'Temperatures must be numbers.';
  if (low < -40 || high > 60) return 'Temperatures must be between -40 and 60 °C.';
  if (low >= high) return 'The lowest temperature must be below the highest.';
  return null;
}

// ---------------------------------------------------------------------------
// Expense heads
// ---------------------------------------------------------------------------

/**
 * The two ledger groups an expense can be booked to.
 *
 * An expense master is a ledger under one of these, which is what the voucher
 * screen already debits. A separate list would have been a second name for
 * the same account, and the two would drift apart.
 */
export const EXPENSE_GROUPS = ['Indirect Expenses', 'Direct Expenses'] as const;
export type ExpenseGroup = (typeof EXPENSE_GROUPS)[number];

export const EXPENSE_GROUP_HINT: Record<ExpenseGroup, string> = {
  'Indirect Expenses': 'Running costs: rent, salaries, electricity, internet, repairs.',
  'Direct Expenses': 'Costs of getting stock in: freight, loading, cold-chain transport.',
};

/** The two groups in plain words, for people who do not keep the books. */
export const EXPENSE_KIND: Record<ExpenseGroup, { title: string; hint: string }> = {
  'Indirect Expenses': { title: 'Running costs', hint: 'Rent, salaries, electricity, internet, repairs' },
  'Direct Expenses': { title: 'Stock buying costs', hint: 'Freight, loading, cold-chain transport' },
};

/** The heads most pharmacies book to, offered in one click on a fresh list. */
export const COMMON_EXPENSE_HEADS: ReadonlyArray<{ name: string; group: ExpenseGroup; preselected: boolean }> = [
  { name: 'Rent', group: 'Indirect Expenses', preselected: true },
  { name: 'Salaries & Wages', group: 'Indirect Expenses', preselected: true },
  { name: 'Electricity', group: 'Indirect Expenses', preselected: true },
  { name: 'Internet & Phone', group: 'Indirect Expenses', preselected: true },
  { name: 'Repairs & Maintenance', group: 'Indirect Expenses', preselected: true },
  { name: 'Stationery & Printing', group: 'Indirect Expenses', preselected: true },
  { name: 'Cleaning & Housekeeping', group: 'Indirect Expenses', preselected: false },
  { name: 'Staff Welfare', group: 'Indirect Expenses', preselected: false },
  { name: 'Conveyance & Travel', group: 'Indirect Expenses', preselected: false },
  { name: 'Bank Charges', group: 'Indirect Expenses', preselected: false },
  { name: 'Advertising', group: 'Indirect Expenses', preselected: false },
  { name: 'Professional Fees', group: 'Indirect Expenses', preselected: false },
  { name: 'Loading & Unloading', group: 'Direct Expenses', preselected: false },
  { name: 'Cold-chain Transport', group: 'Direct Expenses', preselected: false },
];

/** The common heads this list does not have yet, compared on name only. */
export function missingExpenseHeads(rows: ReadonlyArray<{ name: string }>) {
  const have = new Set(rows.map((row) => row.name.trim().toLowerCase()));
  return COMMON_EXPENSE_HEADS.filter((head) => !have.has(head.name.toLowerCase()));
}

/**
 * Split for the screen: the clinic's own heads by group, and the built-in
 * ones the system posts to (round-off, discounts, write-offs) kept apart.
 */
export function splitExpenseHeads<T extends { group: string; isSystem: boolean }>(rows: readonly T[]) {
  return {
    own: EXPENSE_GROUPS.map((group) => ({
      group,
      rows: rows.filter((row) => row.group === group && !row.isSystem),
    })),
    builtIn: rows.filter((row) => row.isSystem),
  };
}

/** "₹25,000 / month" style budget text, or null when there is none. */
export function budgetText(amount: number | null, period: string | null, format: (n: number) => string) {
  if (!amount) return null;
  const per = period === 'Quarterly' ? 'quarter' : period === 'Yearly' ? 'year' : 'month';
  return `${format(Number(amount))} / ${per}`;
}

export const BUDGET_PERIODS = ['Monthly', 'Quarterly', 'Yearly'] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

/** A budget is optional, but an amount needs a period and must be above zero. */
export function budgetProblem(amount: string, period: string): string | null {
  if (amount.trim() === '') return null;
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 'A budget must be an amount above zero.';
  if (Math.round(value * 100) !== value * 100) return 'Use at most two decimal places.';
  if (!(BUDGET_PERIODS as readonly string[]).includes(period)) {
    return 'Say whether the budget is monthly, quarterly or yearly.';
  }
  return null;
}
